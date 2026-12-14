// Waiting-room state and rules. Pure functions with no Cloudflare APIs, so every rule is unit-testable.
// The room Durable Object (worker/room.ts) owns one StoredRoom, persists it, and calls these functions.
//
// What is stored: only what the room needs. Participant tokens are never stored — only their SHA-256 hash.
// What is NOT stored: connection status and the current host. Both are derived from the live WebSockets,
// so they can never go stale after a restart.

import { franchiseForNumber } from '../shared/allocation';
import { FRANCHISE_CODES, openingFranchiseStates, type FranchiseCode } from '../shared/catalog';
import { ErrorCode, fail, ok, type Result } from '../shared/errors';
import { isJoinable, validateTransition, type Actor, type RoomStage } from '../shared/lifecycle';
import {
  LOT_BIDS_IN_SNAPSHOT, RECENT_RESULTS_IN_SNAPSHOT,
  type FranchiseView, type LotResultView, type LotView, type ParticipantView, type ResolveReason, type RoomSnapshot, type RoomSummary,
  type XiRole,
} from '../shared/protocol';
import { nextBidLakh, PARTICIPANTS_PER_ROOM } from '../shared/rules';
import { constantTimeEqual } from './crypto';

/** 1: lobby only (Stage 2). 2: adds lucky numbers, allocation and the auction. Schema-1 records are upgraded on load. */
export const STORAGE_SCHEMA = 2;
export const ORIGINAL_HOST_SEAT = 1;

export interface StoredParticipant {
  /** 1–10, in joining order. The creator is always seat 1. */
  seat: number;
  name: string;
  /** Hex SHA-256 of the participant's session token. */
  tokenHash: string;
  joinedAt: number;
}

export interface StoredRoom {
  schema: typeof STORAGE_SCHEMA;
  roomId: string;
  auctionName: string;
  stage: RoomStage;
  createdAt: number;
  datasetVersion: string;
  originalHostSeat: typeof ORIGINAL_HOST_SEAT;
  participants: StoredParticipant[];
  /** Bumped on every change clients should see; snapshots carry it so clients can drop stale ones. */
  revision: number;
  /** Lucky numbers taken so far, in the order they were taken. */
  selections: StoredSelection[];
  /** allocation[n - 1] is the franchise behind lucky number n. Set once, when the tenth number is taken. */
  allocation: FranchiseCode[] | null;
  allocatedAt: number | null;
  auction: StoredAuction | null;
  completedAt: number | null;
  /** Last change made by a participant or the auction clock; drives the clean-up of abandoned rooms. */
  lastActivityAt: number;
}

export interface StoredSelection { seat: number; number: number; at: number }

export interface StoredBid { seq: number; franchise: FranchiseCode; seat: number; amountLakh: number; at: number }

export interface StoredLot {
  index: number;
  playerId: string;
  basePriceLakh: number;
  openedAt: number;
  status: 'open' | 'sold' | 'unsold';
  /** Open lots with a running clock: when bidding closes (server epoch ms). */
  endsAt: number | null;
  /** Open lots whose clock is stopped because nobody is connected: the time that was left. */
  pausedRemainingMs: number | null;
  highestBidLakh: number | null;
  highestBidder: FranchiseCode | null;
  bids: StoredBid[];
  resolvedAt: number | null;
  reason: ResolveReason | null;
  /** Sold/unsold lots: when the next lot opens. */
  nextAt: number | null;
}

export interface StoredPurchase { playerId: string; priceLakh: number; lotIndex: number }

export interface StoredTeam {
  code: FranchiseCode;
  purseLakh: number;
  squadCount: number;
  overseasCount: number;
  purchases: StoredPurchase[];
  /** Batting order, position 1 first. */
  playingXI: string[];
  /** Optional (absent in rooms saved before they existed): captain, vice-captain and one role per XI position. */
  captain?: string | null;
  viceCaptain?: string | null;
  xiRoles?: (XiRole | null)[];
}

export interface StoredResult {
  index: number;
  playerId: string;
  outcome: 'sold' | 'unsold';
  franchise: FranchiseCode | null;
  priceLakh: number | null;
  bidCount: number;
  reason: ResolveReason;
  resolvedAt: number;
}

export interface AuctionTiming { lotMs: number; pauseMs: number; resumeGraceMs: number }

export interface StoredAuction {
  /** This room's order of player ids: sets in official order, players shuffled within each set. */
  order: string[];
  startedAt: number;
  timing: AuctionTiming;
  /** The lot on the block (open, or showing its result before the next one opens). Null once completed. */
  lot: StoredLot | null;
  /** One entry per resolved lot, in auction order. */
  results: StoredResult[];
  teams: StoredTeam[];
  /** Sequence number of the last accepted bid in this room. */
  bidSeq: number;
  /** The host put the auction on hold (absent = false): the clock is stopped until the host resumes. */
  held?: boolean;
}

export function createRoom(args: {
  roomId: string; auctionName: string; hostName: string; hostTokenHash: string; datasetVersion: string; now: number;
}): StoredRoom {
  return {
    schema: STORAGE_SCHEMA,
    roomId: args.roomId,
    auctionName: args.auctionName,
    stage: 'waiting',
    createdAt: args.now,
    datasetVersion: args.datasetVersion,
    originalHostSeat: ORIGINAL_HOST_SEAT,
    participants: [{ seat: ORIGINAL_HOST_SEAT, name: args.hostName, tokenHash: args.hostTokenHash, joinedAt: args.now }],
    revision: 1,
    selections: [],
    allocation: null,
    allocatedAt: null,
    auction: null,
    completedAt: null,
    lastActivityAt: args.now,
  };
}

/** Names are compared ignoring case, so "Ravi" and "ravi" cannot both join. */
const nameKey = (name: string) => name.normalize('NFC').toLocaleLowerCase('en');

export function addParticipant(room: StoredRoom, name: string, tokenHash: string, now: number): Result<{ room: StoredRoom; seat: number }> {
  if (!isJoinable(room.stage)) return fail(ErrorCode.ROOM_NOT_JOINABLE, 'This auction has already started');
  if (room.participants.length >= PARTICIPANTS_PER_ROOM) return fail(ErrorCode.ROOM_FULL, `This room already has ${PARTICIPANTS_PER_ROOM} participants`);
  if (room.participants.some((p) => nameKey(p.name) === nameKey(name))) {
    return fail(ErrorCode.NAME_TAKEN, 'Someone in this room already uses that name');
  }
  if (room.participants.some((p) => p.tokenHash === tokenHash)) {
    // Practically impossible with 256-bit random tokens; refuse rather than give two people one seat.
    return fail(ErrorCode.INVALID_SESSION, 'Could not create a unique session; please try again');
  }
  const seat = room.participants.length + 1;
  return ok({
    room: { ...room, participants: [...room.participants, { seat, name, tokenHash, joinedAt: now }], revision: room.revision + 1, lastActivityAt: now },
    seat,
  });
}

/** Seat whose token hash matches. Compares against every participant in constant time per comparison. */
export function seatForTokenHash(room: StoredRoom, tokenHash: string): number | null {
  let found: number | null = null;
  for (const p of room.participants) if (constantTimeEqual(p.tokenHash, tokenHash)) found = p.seat;
  return found;
}

/**
 * Host control: the original host whenever connected. Otherwise the connected participant with the lowest
 * seat number holds it temporarily. With nobody connected it nominally stays with the original host.
 * Derived on demand, never stored, so a temporary host can never become permanent.
 */
export function hostSeat(room: StoredRoom, connected: ReadonlySet<number>): number {
  if (connected.has(room.originalHostSeat)) return room.originalHostSeat;
  const seats = room.participants.map((p) => p.seat).filter((s) => connected.has(s)).sort((a, b) => a - b);
  return seats[0] ?? room.originalHostSeat;
}

export function actorFor(room: StoredRoom, seat: number, connected: ReadonlySet<number>): Actor {
  if (seat === room.originalHostSeat) return 'original-host';
  return hostSeat(room, connected) === seat ? 'temporary-host' : 'participant';
}

/** Original host moves the room from the lobby to lucky-number selection. */
export function startSelection(room: StoredRoom, seat: number, connected: ReadonlySet<number>): Result<StoredRoom> {
  const t = validateTransition(room.stage, 'selecting', {
    actor: actorFor(room, seat, connected),
    participantCount: room.participants.length,
    numbersSelected: 0,
    allPlayersResolved: false,
  });
  if (!t.ok) return t;
  return ok({ ...room, stage: 'selecting', revision: room.revision + 1 });
}

/** Lucky number a seat picked, or null. */
export const luckyNumberOf = (room: StoredRoom, seat: number): number | null => room.selections.find((x) => x.seat === seat)?.number ?? null;

/** Franchise a seat was allocated, or null before allocation. Derived from the stored numbers, never from the client. */
export const franchiseOf = (room: StoredRoom, seat: number): FranchiseCode | null => franchiseForNumber(room.allocation, luckyNumberOf(room, seat));

/** Seat that owns a franchise, or null. */
export function ownerSeatOf(room: StoredRoom, code: FranchiseCode): number | null {
  if (!room.allocation) return null;
  const n = room.allocation.indexOf(code) + 1;
  return room.selections.find((x) => x.number === n)?.seat ?? null;
}

/** What every participant sees. Contains no token or token hash. */
export function toSnapshot(room: StoredRoom, connected: ReadonlySet<number>, now: number, totalLots: number): RoomSnapshot {
  const host = hostSeat(room, connected);
  const participants: ParticipantView[] = room.participants.map((p) => ({
    seat: p.seat,
    name: p.name,
    connected: connected.has(p.seat),
    isOriginalHost: p.seat === room.originalHostSeat,
    isHost: p.seat === host,
    luckyNumber: luckyNumberOf(room, p.seat),
    franchise: franchiseOf(room, p.seat),
  }));
  const a = room.auction;
  const results = a?.results ?? [];
  return {
    roomId: room.roomId,
    auctionName: room.auctionName,
    stage: room.stage,
    datasetVersion: room.datasetVersion,
    createdAt: room.createdAt,
    capacity: PARTICIPANTS_PER_ROOM,
    originalHostSeat: room.originalHostSeat,
    hostSeat: host,
    revision: room.revision,
    participants,
    allocation: room.allocation ? [...room.allocation] : null,
    allocatedAt: room.allocatedAt,
    franchises: franchiseViews(room),
    lot: a?.lot ? lotView(a.lot) : null,
    lotIndex: a?.lot?.index ?? results.length,
    totalLots: a ? a.order.length : totalLots,
    resolvedLots: results.length,
    recentResults: results.slice(-RECENT_RESULTS_IN_SNAPSHOT).reverse().map(resultView),
    unsold: results.filter((r) => r.outcome === 'unsold').map((r) => r.playerId),
    timing: a ? { lotMs: a.timing.lotMs, pauseMs: a.timing.pauseMs } : null,
    held: room.stage === 'auction' && !!a?.held,
    completedAt: room.completedAt,
    serverNow: now,
  };
}

function franchiseViews(room: StoredRoom): FranchiseView[] {
  if (!room.allocation) return [];
  return FRANCHISE_CODES.map((code) => {
    const team = room.auction?.teams.find((t) => t.code === code);
    const opening = openingFranchiseStates.find((f) => f.code === code)!;
    return {
      code,
      ownerSeat: ownerSeatOf(room, code),
      purseLakh: team?.purseLakh ?? opening.purseLakh,
      squadCount: team?.squadCount ?? opening.squadCount,
      overseasCount: team?.overseasCount ?? opening.overseasCount,
      purchases: (team?.purchases ?? []).map((x) => ({ ...x })),
      playingXI: [...(team?.playingXI ?? [])],
      captain: team?.captain ?? null,
      viceCaptain: team?.viceCaptain ?? null,
      xiRoles: (team?.playingXI ?? []).map((_, i) => team?.xiRoles?.[i] ?? null),
    };
  });
}

function lotView(l: StoredLot): LotView {
  const paused = l.status === 'open' && l.pausedRemainingMs !== null;
  return {
    index: l.index,
    playerId: l.playerId,
    basePriceLakh: l.basePriceLakh,
    status: paused ? 'paused' : l.status,
    highestBidLakh: l.highestBidLakh,
    highestBidder: l.highestBidder,
    nextBidLakh: nextBidLakh(l.highestBidLakh, l.basePriceLakh),
    endsAt: l.status === 'open' && !paused ? l.endsAt : null,
    remainingMs: paused ? l.pausedRemainingMs : null,
    openedAt: l.openedAt,
    bids: l.bids.slice(-LOT_BIDS_IN_SNAPSHOT).map((b) => ({ franchise: b.franchise, amountLakh: b.amountLakh, at: b.at })),
    bidCount: l.bids.length,
    resolvedAt: l.resolvedAt,
    nextAt: l.nextAt,
    reason: l.reason,
  };
}

const resultView = (r: StoredResult): LotResultView => ({ ...r });

export function toSummary(room: StoredRoom): RoomSummary {
  return {
    roomId: room.roomId,
    auctionName: room.auctionName,
    stage: room.stage,
    seatsTaken: room.participants.length,
    capacity: PARTICIPANTS_PER_ROOM,
    joinable: isJoinable(room.stage) && room.participants.length < PARTICIPANTS_PER_ROOM,
  };
}

/** Defensive check when loading from storage: refuse to run on a record that does not look like a room. */
export function isStoredRoom(v: unknown): v is StoredRoom {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Partial<StoredRoom>;
  return r.schema === STORAGE_SCHEMA && typeof r.roomId === 'string' && typeof r.auctionName === 'string'
    && typeof r.stage === 'string' && Array.isArray(r.participants) && typeof r.revision === 'number'
    && Array.isArray(r.selections) && typeof r.lastActivityAt === 'number';
}

/**
 * Load a stored record, upgrading a schema-1 (lobby-only) room to schema 2 without dropping anything.
 * Schema-1 rooms can only be waiting or selecting (later stages did not exist), and have no numbers yet.
 * Returns null for anything that is not a room.
 */
export function loadStoredRoom(v: unknown): StoredRoom | null {
  if (isStoredRoom(v)) return v;
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Record<string, unknown>;
  if (r.schema !== 1 || typeof r.roomId !== 'string' || typeof r.auctionName !== 'string' || typeof r.stage !== 'string'
    || !Array.isArray(r.participants) || typeof r.revision !== 'number' || typeof r.createdAt !== 'number') return null;
  const upgraded = {
    ...(r as unknown as Omit<StoredRoom, 'schema'>),
    schema: STORAGE_SCHEMA,
    selections: [],
    allocation: null,
    allocatedAt: null,
    auction: null,
    completedAt: null,
    lastActivityAt: r.createdAt,
  } satisfies StoredRoom;
  return isStoredRoom(upgraded) ? upgraded : null;
}
