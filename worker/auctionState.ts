// Lucky numbers, franchise allocation, the live auction and Playing XI: pure functions over StoredRoom.
// No Cloudflare APIs and no clock or randomness of their own (callers pass `now` and a RandomInt), so every rule
// is unit-testable. The room Durable Object (worker/room.ts) persists what these return and broadcasts it.
//
// Money is integer lakh throughout. Every amount, owner and outcome is decided here, never by a client:
// a bid carries only the player id and the amount the bidder saw, and both must match the server's state.

import { allocateFranchises, allocationProblems } from '../shared/allocation';
import { auctionOrder, catalogPlayer, openingFranchiseStates, type FranchiseCode, type RandomInt } from '../shared/catalog';
import { fnv1a32 } from '../shared/datasetVersion';
import { AuctionError, ErrorCode, fail, ok, type Result } from '../shared/errors';
import { validateTransition } from '../shared/lifecycle';
import { PLAYING_XI_SIZE, type FinalResult, type HistoryLot, type ResolveReason, type XiRole } from '../shared/protocol';
import {
  applyPurchase, BID_TIMER_SECONDS, checkTeamCanBuy, PARTICIPANTS_PER_ROOM, RESULT_PAUSE_SECONDS, RESUME_GRACE_SECONDS, validateBid,
} from '../shared/rules';
import {
  actorFor, franchiseOf, ownerSeatOf,
  type AuctionTiming, type StoredLot, type StoredResult, type StoredRoom, type StoredTeam,
} from './roomState';

export const DEFAULT_TIMING: AuctionTiming = {
  lotMs: BID_TIMER_SECONDS * 1000,
  pauseMs: RESULT_PAUSE_SECONDS * 1000,
  resumeGraceMs: RESUME_GRACE_SECONDS * 1000,
};

/** A state change: the new room, lots that closed (to archive in the history) and the final result if the auction ended. */
export interface Change {
  room: StoredRoom;
  archived: StoredLot[];
  final: FinalResult | null;
}

interface Effects { archived: StoredLot[]; final: FinalResult | null }

const touch = (room: StoredRoom, now: number): StoredRoom => ({ ...room, revision: room.revision + 1, lastActivityAt: now });
const done = (room: StoredRoom, now: number, fx: Effects = { archived: [], final: null }): Result<Change> =>
  ok({ room: touch(room, now), archived: fx.archived, final: fx.final });

// ====================================================================== Stage 4: lucky numbers and allocation

/**
 * A participant takes one lucky number. Each number can be taken once, each participant takes exactly one, and
 * a taken number is never released. The tenth pick allocates the franchises (system transition).
 */
export function selectNumber(room: StoredRoom, seat: number, luckyNumber: number, now: number, randomInt: RandomInt): Result<Change> {
  if (room.stage !== 'selecting') {
    return fail(ErrorCode.WRONG_STAGE, room.stage === 'waiting' ? 'Number selection has not started yet' : 'Number selection is over');
  }
  if (!room.participants.some((p) => p.seat === seat)) return fail(ErrorCode.INVALID_SESSION, 'Unknown seat');
  if (!Number.isInteger(luckyNumber) || luckyNumber < 1 || luckyNumber > PARTICIPANTS_PER_ROOM) {
    return fail(ErrorCode.INVALID_MESSAGE, `Pick a number from 1 to ${PARTICIPANTS_PER_ROOM}`);
  }
  const mine = room.selections.find((x) => x.seat === seat);
  if (mine) return fail(ErrorCode.ALREADY_SELECTED, `You already picked number ${mine.number}`);
  if (room.selections.some((x) => x.number === luckyNumber)) return fail(ErrorCode.NUMBER_TAKEN, `Number ${luckyNumber} is already taken`);

  let next: StoredRoom = { ...room, selections: [...room.selections, { seat, number: luckyNumber, at: now }] };
  if (next.selections.length === PARTICIPANTS_PER_ROOM) {
    const t = validateTransition('selecting', 'allocated', {
      actor: 'system', participantCount: next.participants.length, numbersSelected: next.selections.length, allPlayersResolved: false,
    });
    if (!t.ok) return t;
    const allocation = allocateFranchises(randomInt);
    const problems = allocationProblems(allocation);
    if (problems.length) throw new AuctionError(ErrorCode.INVALID_TRANSITION, `Invalid allocation: ${problems.join('; ')}`);
    next = { ...next, stage: 'allocated', allocation, allocatedAt: now };
  }
  return done(next, now);
}

// ====================================================================== Stage 5: the auction

/** Current host (original, or temporary while the original is away) starts the auction after allocation. */
export function startAuction(
  room: StoredRoom, seat: number, connected: ReadonlySet<number>, now: number, randomInt: RandomInt, timing: AuctionTiming = DEFAULT_TIMING,
): Result<Change> {
  const t = validateTransition(room.stage, 'auction', {
    actor: actorFor(room, seat, connected), participantCount: room.participants.length, numbersSelected: room.selections.length, allPlayersResolved: false,
  });
  if (!t.ok) return t;
  if (!room.allocation || room.auction) return fail(ErrorCode.INVALID_TRANSITION, 'Franchises have not been allocated');
  const teams: StoredTeam[] = openingFranchiseStates.map((f) => ({
    code: f.code, purseLakh: f.purseLakh, squadCount: f.squadCount, overseasCount: f.overseasCount, purchases: [], playingXI: [],
  }));
  const fx: Effects = { archived: [], final: null };
  const started: StoredRoom = {
    ...room,
    stage: 'auction',
    auction: { order: auctionOrder(randomInt), startedAt: now, timing, lot: null, results: [], teams, bidSeq: 0 },
  };
  return done(openFrom(started, 0, now, connected.size > 0, fx), now, fx);
}

/**
 * One bid from a seat. The franchise is the seat's own (from the allocation); the amount must equal the server's
 * next bid exactly, so a stale or doubled click is rejected instead of over-paying. A rejected bid changes nothing,
 * including the clock.
 */
export function placeBid(room: StoredRoom, seat: number, playerId: string, amountLakh: number, now: number): Result<Change> {
  const a = room.auction;
  if (room.stage !== 'auction' || !a) return fail(ErrorCode.WRONG_STAGE, 'The auction is not running');
  const franchise = franchiseOf(room, seat);
  if (!franchise) return fail(ErrorCode.NOT_YOUR_FRANCHISE, 'You do not have a franchise in this room');
  if (a.held) return fail(ErrorCode.AUCTION_ON_HOLD, 'The host has put the auction on hold');
  const lot = a.lot;
  if (!lot) return fail(ErrorCode.NO_ACTIVE_LOT, 'No player is up for auction');
  if (lot.playerId !== playerId) return fail(ErrorCode.STALE_ACTION, 'That player is no longer on the block');
  if (lot.status !== 'open') return fail(ErrorCode.BIDDING_CLOSED, `Bidding on this player has closed (${lot.status})`);
  if (lot.pausedRemainingMs !== null || lot.endsAt === null) return fail(ErrorCode.BIDDING_CLOSED, 'The clock is paused');
  if (now >= lot.endsAt) return fail(ErrorCode.BIDDING_CLOSED, 'Time is up for this player');

  const player = catalogPlayer(lot.playerId);
  if (!player) throw new AuctionError(ErrorCode.NO_ACTIVE_LOT, `Lot player ${lot.playerId} is not in the catalogue`);
  const team = teamOf(room, franchise);
  const v = validateBid(
    { basePriceLakh: lot.basePriceLakh, playerIsOverseas: player.isOverseas, highestBidLakh: lot.highestBidLakh, highestBidder: lot.highestBidder },
    franchise, team, amountLakh,
  );
  if (!v.ok) return v;

  const seq = a.bidSeq + 1;
  const bidLot: StoredLot = {
    ...lot,
    highestBidLakh: v.value.amountLakh,
    highestBidder: franchise,
    bids: [...lot.bids, { seq, franchise, seat, amountLakh: v.value.amountLakh, at: now }],
    endsAt: now + a.timing.lotMs, // every accepted bid resets the clock
  };
  return done({ ...room, auction: { ...a, lot: bidLot, bidSeq: seq } }, now);
}

/**
 * Host moves on without waiting: passes an open lot that has no bids (recorded unsold), or skips the result
 * pause after a lot closed. A lot with bids is decided only by its clock.
 */
export function advance(room: StoredRoom, seat: number, connected: ReadonlySet<number>, playerId: string, now: number): Result<Change> {
  const a = room.auction;
  if (room.stage !== 'auction' || !a) return fail(ErrorCode.WRONG_STAGE, 'The auction is not running');
  if (actorFor(room, seat, connected) === 'participant') return fail(ErrorCode.NOT_HOST, 'Only the host can move to the next player');
  if (a.held) return fail(ErrorCode.AUCTION_ON_HOLD, 'Resume the auction first');
  const lot = a.lot;
  if (!lot) return fail(ErrorCode.NO_ACTIVE_LOT, 'No player is up for auction');
  if (lot.playerId !== playerId) return fail(ErrorCode.STALE_ACTION, 'That player is no longer on the block');
  const live = connected.size > 0;
  const fx: Effects = { archived: [], final: null };
  if (lot.status === 'open') {
    if (lot.bids.length > 0) return fail(ErrorCode.LOT_HAS_BIDS, 'This player has bids; the clock decides the result');
    const closed = resolve(room, now, 'host', fx);
    return done(openFrom(closed, lot.index + 1, now, live, fx), now, fx);
  }
  return done(openFrom(room, lot.index + 1, now, live, fx), now, fx);
}

/**
 * Host puts the auction on hold: an open player's clock stops with the time that was left (bids and passes are
 * refused), and after a result the next player does not open, until the host resumes.
 */
export function hold(room: StoredRoom, seat: number, connected: ReadonlySet<number>, now: number): Result<Change> {
  const a = room.auction;
  if (room.stage !== 'auction' || !a) return fail(ErrorCode.WRONG_STAGE, 'The auction is not running');
  if (actorFor(room, seat, connected) === 'participant') return fail(ErrorCode.NOT_HOST, 'Only the host can put the auction on hold');
  if (a.held) return fail(ErrorCode.AUCTION_ON_HOLD, 'The auction is already on hold');
  let lot = a.lot;
  if (lot && lot.status === 'open' && lot.endsAt !== null) lot = { ...lot, endsAt: null, pausedRemainingMs: Math.max(0, lot.endsAt - now) };
  return done({ ...room, auction: { ...a, lot, held: true } }, now);
}

/**
 * Host resumes: the player's clock restarts with the time that was left, but at least the resume grace; if the
 * hold came after a result, the next player opens now.
 */
export function resume(room: StoredRoom, seat: number, connected: ReadonlySet<number>, now: number): Result<Change> {
  const a = room.auction;
  if (room.stage !== 'auction' || !a) return fail(ErrorCode.WRONG_STAGE, 'The auction is not running');
  if (actorFor(room, seat, connected) === 'participant') return fail(ErrorCode.NOT_HOST, 'Only the host can resume the auction');
  if (!a.held) return fail(ErrorCode.INVALID_TRANSITION, 'The auction is not on hold');
  const fx: Effects = { archived: [], final: null };
  const lot = a.lot;
  const unheld: StoredRoom = { ...room, auction: { ...a, held: false } };
  if (!lot) return done(unheld, now);
  if (lot.status === 'open') {
    if (lot.pausedRemainingMs === null) return done(unheld, now);
    const left = Math.max(lot.pausedRemainingMs, a.timing.resumeGraceMs);
    return done(withLot(unheld, { ...lot, endsAt: now + left, pausedRemainingMs: null }), now);
  }
  if (lot.nextAt !== null && lot.nextAt <= now) return done(openFrom(unheld, lot.index + 1, now, connected.size > 0, fx), now, fx);
  return done(unheld, now);
}

/**
 * Apply everything the clock has made due by `now`: close lots whose time is up, open the next lot when a result
 * pause ends. With nobody connected (`live` false) a lot whose time is up is paused instead of closed, because
 * nobody could have bid. Returns null when nothing was due.
 */
export function tick(room: StoredRoom, now: number, live: boolean): Change | null {
  if (room.auction?.held) return null; // on hold: nothing moves until the host resumes
  let r = room;
  const fx: Effects = { archived: [], final: null };
  let changed = false;
  for (let guard = 0; guard < 4 * (room.auction?.order.length ?? 0) + 4; guard++) {
    const lot = r.stage === 'auction' ? r.auction?.lot : null;
    if (!lot) break;
    if (lot.status === 'open') {
      if (lot.pausedRemainingMs !== null || lot.endsAt === null || now < lot.endsAt) break;
      if (!live) { r = withLot(r, { ...lot, endsAt: null, pausedRemainingMs: 0 }); changed = true; break; }
      r = resolve(r, lot.endsAt, 'timer', fx);
      changed = true;
      continue;
    }
    if (lot.nextAt === null || now < lot.nextAt) break;
    r = openFrom(r, lot.index + 1, now, live, fx);
    changed = true;
  }
  return changed ? { room: touch(r, now), archived: fx.archived, final: fx.final } : null;
}

/** Stop the clock of the open lot (nobody is connected). Null when there is nothing to pause. */
export function pauseClock(room: StoredRoom, now: number): Change | null {
  const lot = room.auction?.lot;
  if (room.stage !== 'auction' || !lot || lot.status !== 'open' || lot.endsAt === null) return null;
  return { room: touch(withLot(room, { ...lot, endsAt: null, pausedRemainingMs: Math.max(0, lot.endsAt - now) }), now), archived: [], final: null };
}

/** Restart a paused clock with the time that was left, but at least the resume grace. Null when not paused. */
export function resumeClock(room: StoredRoom, now: number): Change | null {
  const a = room.auction;
  const lot = a?.lot;
  if (room.stage !== 'auction' || !a || a.held || !lot || lot.status !== 'open' || lot.pausedRemainingMs === null) return null;
  const left = Math.max(lot.pausedRemainingMs, a.timing.resumeGraceMs);
  return { room: touch(withLot(room, { ...lot, endsAt: now + left, pausedRemainingMs: null }), now), archived: [], final: null };
}

/** When the room next needs the clock: a running lot's deadline or the end of a result pause. */
export function nextDueAt(room: StoredRoom): number | null {
  const lot = room.stage === 'auction' ? room.auction?.lot : null;
  if (!lot || room.auction?.held) return null;
  if (lot.status === 'open') return lot.pausedRemainingMs === null ? lot.endsAt : null;
  return lot.nextAt;
}

// ====================================================================== Stage 6: squads and Playing XI

/** Every player id in a franchise's squad: retained players first, then purchases in the order bought. */
export function squadIds(room: StoredRoom, code: FranchiseCode): string[] {
  const opening = openingFranchiseStates.find((f) => f.code === code);
  const team = room.auction?.teams.find((t) => t.code === code);
  return [...(opening?.retained.map((r) => r.id) ?? []), ...(team?.purchases.map((p) => p.playerId) ?? [])];
}

export interface XiExtras { captainId?: string | null; viceCaptainId?: string | null; roles?: readonly (XiRole | null)[] }

/**
 * Only the participant who owns a franchise may set its Playing XI (host control does not extend to other teams).
 * At most 11 players in batting order, no duplicates, every one from that franchise's own squad. Optional captain
 * and vice-captain (two different players of the XI) and one role per position. No other composition rule is imposed.
 */
export function setPlayingXI(room: StoredRoom, seat: number, playerIds: readonly string[], now: number, extras: XiExtras = {}): Result<Change> {
  const a = room.auction;
  if ((room.stage !== 'auction' && room.stage !== 'completed') || !a) {
    return fail(ErrorCode.WRONG_STAGE, 'The Playing XI can be set once the auction has started');
  }
  const franchise = franchiseOf(room, seat);
  if (!franchise) return fail(ErrorCode.NOT_YOUR_FRANCHISE, 'You do not have a franchise in this room');
  if (!Array.isArray(playerIds) || playerIds.length > PLAYING_XI_SIZE) return fail(ErrorCode.INVALID_PLAYING_XI, `A Playing XI has at most ${PLAYING_XI_SIZE} players`);
  if (new Set(playerIds).size !== playerIds.length) return fail(ErrorCode.INVALID_PLAYING_XI, 'A player can be picked only once');
  const squad = new Set(squadIds(room, franchise));
  const outsider = playerIds.find((id) => !squad.has(id));
  if (outsider !== undefined) return fail(ErrorCode.INVALID_PLAYING_XI, `${outsider} is not in your squad`);
  const captain = extras.captainId ?? null;
  const viceCaptain = extras.viceCaptainId ?? null;
  if ((captain !== null && !playerIds.includes(captain)) || (viceCaptain !== null && !playerIds.includes(viceCaptain))) {
    return fail(ErrorCode.INVALID_PLAYING_XI, 'Captain and vice-captain must be players in the XI');
  }
  if (captain !== null && captain === viceCaptain) return fail(ErrorCode.INVALID_PLAYING_XI, 'Captain and vice-captain must be different players');
  if (extras.roles && extras.roles.length !== playerIds.length) return fail(ErrorCode.INVALID_PLAYING_XI, 'Give one role (or none) per player');
  const xiRoles = playerIds.map((_, i) => extras.roles?.[i] ?? null);
  const teams = a.teams.map((t) => (t.code === franchise ? { ...t, playingXI: [...playerIds], captain, viceCaptain, xiRoles } : t));
  return done({ ...room, auction: { ...a, teams } }, now);
}

// ====================================================================== Stage 7: history and the final result

export function toHistoryLot(lot: StoredLot): HistoryLot {
  if (lot.status === 'open' || lot.resolvedAt === null || lot.reason === null) throw new AuctionError(ErrorCode.NO_ACTIVE_LOT, 'Only closed lots are history');
  return {
    index: lot.index,
    playerId: lot.playerId,
    basePriceLakh: lot.basePriceLakh,
    openedAt: lot.openedAt,
    bids: lot.bids.map((b) => ({ franchise: b.franchise, amountLakh: b.amountLakh, at: b.at })),
    outcome: lot.status,
    franchise: lot.status === 'sold' ? lot.highestBidder : null,
    priceLakh: lot.status === 'sold' ? lot.highestBidLakh : null,
    reason: lot.reason,
    resolvedAt: lot.resolvedAt,
  };
}

export function buildFinalResult(room: StoredRoom, completedAt: number): FinalResult {
  const a = room.auction;
  if (!a) throw new AuctionError(ErrorCode.AUCTION_INCOMPLETE, 'No auction to finalise');
  const teams = a.teams.map((t) => {
    const opening = openingFranchiseStates.find((f) => f.code === t.code)!;
    const ownerSeat = ownerSeatOf(room, t.code);
    return {
      code: t.code,
      ownerSeat,
      ownerName: room.participants.find((p) => p.seat === ownerSeat)?.name ?? null,
      purseLakh: t.purseLakh,
      spentLakh: opening.purseLakh - t.purseLakh,
      squadCount: t.squadCount,
      overseasCount: t.overseasCount,
      purchases: t.purchases.map((p) => ({ ...p })),
    };
  });
  const unsold = a.results.filter((r) => r.outcome === 'unsold').map((r) => r.playerId);
  const body = {
    roomId: room.roomId,
    auctionName: room.auctionName,
    datasetVersion: room.datasetVersion,
    completedAt,
    teams,
    unsold,
    soldCount: a.results.length - unsold.length,
    unsoldCount: unsold.length,
  };
  return { ...body, fingerprint: fnv1a32(JSON.stringify(body)) };
}

// ====================================================================== internals

function teamOf(room: StoredRoom, code: FranchiseCode): StoredTeam {
  const t = room.auction?.teams.find((x) => x.code === code);
  if (!t) throw new AuctionError(ErrorCode.NOT_YOUR_FRANCHISE, `No team state for ${code}`);
  return t;
}

const withLot = (room: StoredRoom, lot: StoredLot): StoredRoom => ({ ...room, auction: { ...room.auction!, lot } });

const resultOf = (lot: StoredLot): StoredResult => ({
  index: lot.index,
  playerId: lot.playerId,
  outcome: lot.status === 'sold' ? 'sold' : 'unsold',
  franchise: lot.status === 'sold' ? lot.highestBidder : null,
  priceLakh: lot.status === 'sold' ? lot.highestBidLakh : null,
  bidCount: lot.bids.length,
  reason: lot.reason!,
  resolvedAt: lot.resolvedAt!,
});

/** Close the open lot: sold to the highest bidder (purse, squad and overseas count updated once), or unsold. */
function resolve(room: StoredRoom, at: number, reason: ResolveReason, fx: Effects): StoredRoom {
  const a = room.auction!;
  const lot = a.lot!;
  if (lot.status !== 'open') throw new AuctionError(ErrorCode.BIDDING_CLOSED, 'Lot already resolved');
  const player = catalogPlayer(lot.playerId)!;
  let teams = a.teams;
  let closed: StoredLot;
  if (lot.highestBidder !== null && lot.highestBidLakh !== null) {
    const buyer = lot.highestBidder;
    const price = lot.highestBidLakh;
    teams = a.teams.map((t) => {
      if (t.code !== buyer) return t;
      if (t.purchases.some((p) => p.playerId === lot.playerId)) throw new AuctionError(ErrorCode.INVALID_TRANSITION, `${lot.playerId} already sold`);
      // applyPurchase re-checks squad, overseas and purse rules and throws rather than break an invariant.
      const standing = applyPurchase(t, player.isOverseas, price);
      return { ...t, ...standing, purchases: [...t.purchases, { playerId: lot.playerId, priceLakh: price, lotIndex: lot.index }] };
    });
    closed = { ...lot, status: 'sold', endsAt: null, pausedRemainingMs: null, resolvedAt: at, reason, nextAt: at + a.timing.pauseMs };
  } else {
    closed = { ...lot, status: 'unsold', endsAt: null, pausedRemainingMs: null, resolvedAt: at, reason, nextAt: at + a.timing.pauseMs };
  }
  fx.archived.push(closed);
  return { ...room, auction: { ...a, teams, lot: closed, results: [...a.results, resultOf(closed)] } };
}

/**
 * Put lot `index` on the block. A lot no franchise can legally buy even at its base price (squads full, overseas
 * limit, purse reserve) is recorded unsold at once and the next one is tried. Past the last lot, the auction completes.
 */
function openFrom(room: StoredRoom, index: number, now: number, live: boolean, fx: Effects): StoredRoom {
  let r = room;
  for (let i = index; ; i++) {
    const a = r.auction!;
    if (i >= a.order.length) return complete(r, now, fx);
    const player = catalogPlayer(a.order[i]);
    if (!player) throw new AuctionError(ErrorCode.NO_ACTIVE_LOT, `Auction order contains unknown player ${a.order[i]}`);
    const lot: StoredLot = {
      index: i,
      playerId: player.id,
      basePriceLakh: player.basePriceLakh,
      openedAt: now,
      status: 'open',
      endsAt: live ? now + a.timing.lotMs : null,
      pausedRemainingMs: live ? null : a.timing.lotMs,
      highestBidLakh: null,
      highestBidder: null,
      bids: [],
      resolvedAt: null,
      reason: null,
      nextAt: null,
    };
    if (a.teams.some((t) => checkTeamCanBuy(t, player.isOverseas, player.basePriceLakh).ok)) return withLot(r, lot);
    const closed: StoredLot = { ...lot, status: 'unsold', endsAt: null, pausedRemainingMs: null, resolvedAt: now, reason: 'no-eligible-bidder', nextAt: now };
    fx.archived.push(closed);
    r = { ...r, auction: { ...a, lot: closed, results: [...a.results, resultOf(closed)] } };
  }
}

function complete(room: StoredRoom, now: number, fx: Effects): StoredRoom {
  const a = room.auction!;
  const t = validateTransition('auction', 'completed', {
    actor: 'system', participantCount: room.participants.length, numbersSelected: room.selections.length,
    allPlayersResolved: a.results.length === a.order.length,
  });
  if (!t.ok) throw new AuctionError(t.error.code, t.error.message);
  const completed: StoredRoom = { ...room, stage: 'completed', completedAt: now, auction: { ...a, lot: null } };
  fx.final = buildFinalResult(completed, now);
  return completed;
}
