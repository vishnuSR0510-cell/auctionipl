// Unit tests for lucky numbers, allocation, the auction engine, squads, Playing XI and results (pure functions).
import { describe, expect, it } from 'vitest';
import { allocationProblems } from '../shared/allocation';
import { catalogPlayer, catalogPlayers, catalogSets, cryptoRandomInt, FRANCHISE_CODES, openingFranchiseStates, type FranchiseCode, type RandomInt } from '../shared/catalog';
import { fnv1a32 } from '../shared/datasetVersion';
import { ErrorCode } from '../shared/errors';
import { checkTeamCanBuy, MAX_OVERSEAS, MAX_SQUAD, nextBidLakh, standingProblems } from '../shared/rules';
import {
  advance, buildFinalResult, hold, nextDueAt, pauseClock, placeBid, resume, resumeClock, selectNumber, setPlayingXI, squadIds, startAuction, tick, toHistoryLot,
  type Change,
} from './auctionState';
import {
  addParticipant, createRoom, franchiseOf, loadStoredRoom, ownerSeatOf, STORAGE_SCHEMA, toSnapshot, type AuctionTiming, type StoredRoom,
} from './roomState';

const H = (n: number) => n.toString(16).padStart(64, '0');
const seeded = (seed: number): RandomInt => (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n);
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'OK' : r.error!.code);
const T: AuctionTiming = { lotMs: 20_000, pauseMs: 4_000, resumeGraceMs: 5_000 };
const ALL = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

function unwrap(r: { ok: true; value: Change } | { ok: false; error: { code: string; message: string } }): StoredRoom {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value.room;
}

function selectingRoom(): StoredRoom {
  let room = createRoom({ roomId: 'K7MPQ2HXRA', auctionName: 'League', hostName: 'P1', hostTokenHash: H(1), datasetVersion: 'v', now: 1000 });
  for (let i = 2; i <= 10; i++) {
    const r = addParticipant(room, `P${i}`, H(i), 1000 + i);
    if (!r.ok) throw new Error(r.error.message);
    room = r.value.room;
  }
  return { ...room, stage: 'selecting' };
}

/** All ten seats pick: seat s takes number picks[s - 1] (default: seat s takes number s). */
function allocatedRoom(seed = 7, picks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]): StoredRoom {
  let room = selectingRoom();
  picks.forEach((n, i) => { room = unwrap(selectNumber(room, i + 1, n, 2000 + i, seeded(seed))); });
  return room;
}

const NOW = 10_000;
function auctionRoom(seed = 7, timing = T): StoredRoom {
  return unwrap(startAuction(allocatedRoom(seed), 1, ALL, NOW, seeded(seed + 1), timing));
}

const seatOf = (room: StoredRoom, code: FranchiseCode) => ownerSeatOf(room, code)!;
const lotOf = (room: StoredRoom) => room.auction!.lot!;
const teamOf = (room: StoredRoom, code: FranchiseCode) => room.auction!.teams.find((t) => t.code === code)!;
/** First franchise (in code order, optionally excluding some) that may buy the current lot at `amount`. */
function eligible(room: StoredRoom, amount: number, exclude: FranchiseCode[] = []): FranchiseCode | null {
  const p = catalogPlayer(lotOf(room).playerId)!;
  return room.auction!.teams.find((t) => !exclude.includes(t.code) && checkTeamCanBuy(t, p.isOverseas, amount).ok)?.code ?? null;
}

// ======================================================================== Stage 4: lucky numbers
describe('lucky number selection', () => {
  it('each participant takes one free number, and the pick is recorded with their seat', () => {
    const r = selectNumber(selectingRoom(), 3, 7, 5000, seeded(1));
    expect(r.ok).toBe(true);
    const room = unwrap(r);
    expect(room.selections).toEqual([{ seat: 3, number: 7, at: 5000 }]);
    expect(room.stage).toBe('selecting');
    expect(toSnapshot(room, ALL, 5000, 282).participants.find((p) => p.seat === 3)!.luckyNumber).toBe(7);
  });

  it('rejects a number someone else already holds', () => {
    const room = unwrap(selectNumber(selectingRoom(), 3, 7, 5000, seeded(1)));
    expect(code(selectNumber(room, 4, 7, 5001, seeded(1)))).toBe(ErrorCode.NUMBER_TAKEN);
  });

  it('locks a pick: the same participant cannot take a second number or change theirs', () => {
    const room = unwrap(selectNumber(selectingRoom(), 3, 7, 5000, seeded(1)));
    expect(code(selectNumber(room, 3, 8, 5001, seeded(1)))).toBe(ErrorCode.ALREADY_SELECTED);
    expect(code(selectNumber(room, 3, 7, 5001, seeded(1)))).toBe(ErrorCode.ALREADY_SELECTED);
    expect(room.selections).toHaveLength(1);
  });

  it('only accepts numbers 1–10, only from seated participants, only while selecting', () => {
    const s = selectingRoom();
    for (const n of [0, 11, -1, 2.5]) expect(code(selectNumber(s, 1, n, 1, seeded(1)))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(selectNumber(s, 11, 1, 1, seeded(1)))).toBe(ErrorCode.INVALID_SESSION);
    expect(code(selectNumber({ ...s, stage: 'waiting' }, 1, 1, 1, seeded(1)))).toBe(ErrorCode.WRONG_STAGE);
    expect(code(selectNumber(allocatedRoom(), 1, 1, 1, seeded(1)))).toBe(ErrorCode.WRONG_STAGE);
  });

  it('does not allocate until all ten have picked', () => {
    let room = selectingRoom();
    for (let seat = 1; seat <= 9; seat++) room = unwrap(selectNumber(room, seat, seat, 3000, seeded(2)));
    expect(room.stage).toBe('selecting');
    expect(room.allocation).toBeNull();
    expect(toSnapshot(room, ALL, 0, 282).franchises).toEqual([]);
    room = unwrap(selectNumber(room, 10, 10, 3100, seeded(2)));
    expect(room.stage).toBe('allocated');
    expect(room.allocatedAt).toBe(3100);
  });
});

// ======================================================================== Stage 4: allocation
describe('franchise allocation', () => {
  it('gives every participant exactly one franchise and every franchise exactly one participant', () => {
    const room = allocatedRoom(11, [4, 9, 1, 10, 2, 7, 3, 8, 6, 5]);
    expect(allocationProblems(room.allocation!)).toEqual([]);
    const owned = room.participants.map((p) => franchiseOf(room, p.seat));
    expect(new Set(owned).size).toBe(10);
    expect([...owned].sort()).toEqual([...FRANCHISE_CODES].sort());
    for (const c of FRANCHISE_CODES) expect(franchiseOf(room, seatOf(room, c))).toBe(c);
  });

  it('the franchise is the one behind the participant’s own number', () => {
    const picks = [4, 9, 1, 10, 2, 7, 3, 8, 6, 5];
    const room = allocatedRoom(11, picks);
    picks.forEach((n, i) => expect(franchiseOf(room, i + 1)).toBe(room.allocation![n - 1]));
    const snap = toSnapshot(room, ALL, 0, 282);
    for (const p of snap.participants) expect(p.franchise).toBe(room.allocation![p.luckyNumber! - 1]);
    expect(snap.allocation).toEqual(room.allocation);
  });

  it('with the real random source, every allocation over 300 rooms is valid and every franchise lands on every number', () => {
    const seen = Array.from({ length: 10 }, () => new Set<string>());
    for (let i = 0; i < 300; i++) {
      let room = selectingRoom();
      for (let seat = 1; seat <= 10; seat++) room = unwrap(selectNumber(room, seat, seat, 1, cryptoRandomInt));
      expect(allocationProblems(room.allocation!)).toEqual([]);
      room.allocation!.forEach((c, n) => seen[n].add(c));
    }
    for (const s of seen) expect(s.size).toBe(10);
  });

  it('is fixed once made: later picks are refused and reading it again gives the same answer', () => {
    const room = allocatedRoom(3);
    const before = JSON.stringify(room.allocation);
    expect(code(selectNumber(room, 1, 1, 9, seeded(99)))).toBe(ErrorCode.WRONG_STAGE);
    expect(JSON.stringify(loadStoredRoom(JSON.parse(JSON.stringify(room)))!.allocation)).toBe(before);
  });
});

// ======================================================================== Stage 5: starting
describe('starting the auction', () => {
  it('only the host (original, or temporary while the original is away) can start it, and only after allocation', () => {
    const room = allocatedRoom();
    expect(code(startAuction(room, 2, ALL, NOW, seeded(1), T))).toBe(ErrorCode.NOT_HOST);
    expect(code(startAuction(room, 2, new Set([2, 3]), NOW, seeded(1), T))).toBe('OK'); // seat 2 is temporary host
    expect(code(startAuction(room, 1, ALL, NOW, seeded(1), T))).toBe('OK');
    expect(code(startAuction(selectingRoom(), 1, ALL, NOW, seeded(1), T))).toBe(ErrorCode.INVALID_TRANSITION);
    expect(code(startAuction(auctionRoom(), 1, ALL, NOW, seeded(1), T))).toBe(ErrorCode.INVALID_TRANSITION);
  });

  it('a temporary host starting the auction does not change the allocation', () => {
    const room = allocatedRoom(5);
    const started = unwrap(startAuction(room, 4, new Set([4, 6]), NOW, seeded(1), T));
    expect(started.allocation).toEqual(room.allocation);
    for (const p of room.participants) expect(franchiseOf(started, p.seat)).toBe(franchiseOf(room, p.seat));
  });

  it('keeps the set order, shuffles only within sets, and lists every auction player exactly once', () => {
    const room = auctionRoom(21);
    const order = room.auction!.order;
    expect(order).toHaveLength(282);
    expect(new Set(order)).toEqual(new Set(catalogPlayers.map((p) => p.id)));
    let at = 0;
    for (const s of catalogSets) {
      expect(new Set(order.slice(at, at + s.playerIds.length))).toEqual(new Set(s.playerIds));
      at += s.playerIds.length;
    }
    const retained = new Set(openingFranchiseStates.flatMap((f) => f.retained.map((r) => r.id)));
    expect(order.some((id) => retained.has(id))).toBe(false);
  });

  it('opens the first lot at its base price with a 20-second clock, and teams at their opening purse', () => {
    const room = auctionRoom();
    const lot = lotOf(room);
    expect(lot.index).toBe(0);
    expect(lot.playerId).toBe(room.auction!.order[0]);
    expect(lot.basePriceLakh).toBe(catalogPlayer(lot.playerId)!.basePriceLakh);
    expect(lot.endsAt).toBe(NOW + 20_000);
    for (const f of openingFranchiseStates) {
      expect(teamOf(room, f.code)).toMatchObject({ purseLakh: f.purseLakh, squadCount: f.squadCount, overseasCount: f.overseasCount, purchases: [] });
    }
  });
});

// ======================================================================== Stage 5: bidding
describe('bidding', () => {
  it('the first bid must equal the base price; the next must be current + increment', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    const a = eligible(room, lot.basePriceLakh)!;
    expect(code(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh + 5, NOW + 1))).toBe(ErrorCode.BID_AMOUNT_MISMATCH);
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 1));
    expect(lotOf(room)).toMatchObject({ highestBidLakh: lot.basePriceLakh, highestBidder: a });
    const next = nextBidLakh(lot.basePriceLakh, lot.basePriceLakh);
    const b = eligible(room, next, [a])!;
    expect(code(placeBid(room, seatOf(room, b), lot.playerId, lot.basePriceLakh, NOW + 2))).toBe(ErrorCode.BID_AMOUNT_MISMATCH);
    room = unwrap(placeBid(room, seatOf(room, b), lot.playerId, next, NOW + 2));
    expect(lotOf(room).bids.map((x) => [x.franchise, x.amountLakh, x.seq])).toEqual([[a, lot.basePriceLakh, 1], [b, next, 2]]);
  });

  it('the highest bidder cannot bid against itself', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    const a = eligible(room, lot.basePriceLakh)!;
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 1));
    expect(code(placeBid(room, seatOf(room, a), lot.playerId, nextBidLakh(lot.basePriceLakh, lot.basePriceLakh), NOW + 2))).toBe(ErrorCode.ALREADY_HIGHEST_BIDDER);
  });

  it('of two bids for the same amount, only the first is accepted (sequential processing)', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    const a = eligible(room, lot.basePriceLakh)!;
    const b = eligible(room, lot.basePriceLakh, [a])!;
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 1));
    const second = placeBid(room, seatOf(room, b), lot.playerId, lot.basePriceLakh, NOW + 1);
    expect(code(second)).toBe(ErrorCode.BID_AMOUNT_MISMATCH);
    expect(lotOf(room).highestBidder).toBe(a);
  });

  it('an accepted bid resets the clock to 20 s; a rejected bid leaves it alone', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    const a = eligible(room, lot.basePriceLakh)!;
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 15_000));
    expect(lotOf(room).endsAt).toBe(NOW + 35_000);
    const rejected = placeBid(room, seatOf(room, a), lot.playerId, 999, NOW + 16_000);
    expect(rejected.ok).toBe(false);
    expect(lotOf(room).endsAt).toBe(NOW + 35_000);
  });

  it('refuses bids after time is up, on a stale player, on a closed lot, and outside the auction', () => {
    const room = auctionRoom();
    const lot = lotOf(room);
    const seat = seatOf(room, eligible(room, lot.basePriceLakh)!);
    expect(code(placeBid(room, seat, lot.playerId, lot.basePriceLakh, NOW + 20_000))).toBe(ErrorCode.BIDDING_CLOSED);
    expect(code(placeBid(room, seat, room.auction!.order[1], lot.basePriceLakh, NOW + 1))).toBe(ErrorCode.STALE_ACTION);
    const closed = tick(room, NOW + 20_000, true)!.room;
    expect(code(placeBid(closed, seat, lot.playerId, lot.basePriceLakh, NOW + 20_001))).toBe(ErrorCode.BIDDING_CLOSED);
    expect(code(placeBid(allocatedRoom(), 1, lot.playerId, lot.basePriceLakh, NOW))).toBe(ErrorCode.WRONG_STAGE);
    expect(code(placeBid(room, 42, lot.playerId, lot.basePriceLakh, NOW + 1))).toBe(ErrorCode.NOT_YOUR_FRANCHISE);
  });

  it('a bid is always for the bidder’s own franchise: the seat decides, not the message', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    const a = eligible(room, lot.basePriceLakh)!;
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 1));
    expect(lotOf(room).highestBidder).toBe(franchiseOf(room, seatOf(room, a)));
  });

  it('enforces purse, reserve, squad and overseas limits on every bid', () => {
    const room = auctionRoom();
    const lot = lotOf(room);
    const p = catalogPlayer(lot.playerId)!;
    const c = eligible(room, lot.basePriceLakh)!;
    const withTeam = (patch: Partial<ReturnType<typeof teamOf>>): StoredRoom => ({
      ...room, auction: { ...room.auction!, teams: room.auction!.teams.map((t) => (t.code === c ? { ...t, ...patch } : t)) },
    });
    const seat = seatOf(room, c);
    expect(code(placeBid(withTeam({ squadCount: MAX_SQUAD }), seat, lot.playerId, lot.basePriceLakh, NOW + 1))).toBe(ErrorCode.SQUAD_FULL);
    expect(code(placeBid(withTeam({ purseLakh: lot.basePriceLakh - 5, squadCount: 24 }), seat, lot.playerId, lot.basePriceLakh, NOW + 1))).toBe(ErrorCode.INSUFFICIENT_PURSE);
    // 10 players: after buying one, 7 more are needed at ₹30 L each, so ₹210 L must remain.
    expect(code(placeBid(withTeam({ purseLakh: lot.basePriceLakh + 200, squadCount: 10, overseasCount: 0 }), seat, lot.playerId, lot.basePriceLakh, NOW + 1)))
      .toBe(ErrorCode.RESERVE_VIOLATION);
    if (p.isOverseas) {
      expect(code(placeBid(withTeam({ overseasCount: MAX_OVERSEAS }), seat, lot.playerId, lot.basePriceLakh, NOW + 1))).toBe(ErrorCode.OVERSEAS_LIMIT);
    }
  });

  it('enforces the overseas limit for an overseas player', () => {
    // Find a seed whose first lot is an overseas player, then fill one bidder's overseas slots.
    let room: StoredRoom | null = null;
    for (let seed = 1; seed < 200 && !room; seed++) {
      const r = auctionRoom(seed);
      if (catalogPlayer(lotOf(r).playerId)!.isOverseas) room = r;
    }
    expect(room).not.toBeNull();
    const lot = lotOf(room!);
    const c = eligible(room!, lot.basePriceLakh)!;
    const full: StoredRoom = { ...room!, auction: { ...room!.auction!, teams: room!.auction!.teams.map((t) => (t.code === c ? { ...t, overseasCount: MAX_OVERSEAS } : t)) } };
    expect(code(placeBid(full, seatOf(full, c), lot.playerId, lot.basePriceLakh, NOW + 1))).toBe(ErrorCode.OVERSEAS_LIMIT);
  });
});

// ======================================================================== Stage 5: clock, sold, unsold
describe('the auction clock and results', () => {
  it('sells to the highest bidder when time runs out: purse, squad, overseas and purchases updated once', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    const p = catalogPlayer(lot.playerId)!;
    const a = eligible(room, lot.basePriceLakh)!;
    const before = teamOf(room, a);
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 1000));
    expect(tick(room, NOW + 20_999, true)).toBeNull(); // not due yet
    const sold = tick(room, NOW + 21_000, true)!;
    room = sold.room;
    expect(lotOf(room)).toMatchObject({ status: 'sold', reason: 'timer', resolvedAt: NOW + 21_000, nextAt: NOW + 25_000 });
    expect(teamOf(room, a)).toMatchObject({
      purseLakh: before.purseLakh - lot.basePriceLakh,
      squadCount: before.squadCount + 1,
      overseasCount: before.overseasCount + (p.isOverseas ? 1 : 0),
      purchases: [{ playerId: lot.playerId, priceLakh: lot.basePriceLakh, lotIndex: 0 }],
    });
    expect(room.auction!.results).toEqual([expect.objectContaining({ playerId: lot.playerId, outcome: 'sold', franchise: a, priceLakh: lot.basePriceLakh })]);
    expect(sold.archived.map((l) => l.playerId)).toEqual([lot.playerId]);
    // Ticking again cannot sell or charge twice.
    const again = tick(room, NOW + 22_000, true);
    expect(again).toBeNull();
    expect(teamOf(room, a).purseLakh).toBe(before.purseLakh - lot.basePriceLakh);
  });

  it('marks a player unsold when time runs out with no bid, and charges nobody', () => {
    const room = auctionRoom();
    const lot = lotOf(room);
    const r = tick(room, NOW + 20_000, true)!.room;
    expect(lotOf(r)).toMatchObject({ status: 'unsold', reason: 'timer' });
    expect(r.auction!.teams).toEqual(room.auction!.teams);
    expect(toSnapshot(r, ALL, NOW + 20_000, 282).unsold).toEqual([lot.playerId]);
  });

  it('opens the next player after the result pause', () => {
    const room = tick(auctionRoom(), NOW + 20_000, true)!.room;
    expect(nextDueAt(room)).toBe(NOW + 24_000);
    expect(tick(room, NOW + 23_999, true)).toBeNull();
    const next = tick(room, NOW + 24_000, true)!.room;
    expect(lotOf(next)).toMatchObject({ index: 1, status: 'open', endsAt: NOW + 44_000, playerId: room.auction!.order[1] });
  });

  it('a late alarm closes the lot at its deadline and catches up in one step', () => {
    const room = auctionRoom();
    const r = tick(room, NOW + 60_000, true)!.room; // lot 0 closes at its own 20 s deadline; lot 1 opens at 60 s
    expect(r.auction!.results[0]).toMatchObject({ resolvedAt: NOW + 20_000 });
    expect(lotOf(r).index).toBeGreaterThanOrEqual(1);
  });

  it('with nobody connected the clock stops instead of closing the lot, and resumes with at least the grace period', () => {
    const room = auctionRoom();
    const paused = pauseClock(room, NOW + 18_000)!.room;
    expect(lotOf(paused)).toMatchObject({ endsAt: null, pausedRemainingMs: 2_000 });
    expect(toSnapshot(paused, new Set(), NOW, 282).lot).toMatchObject({ status: 'paused', remainingMs: 2_000, endsAt: null });
    expect(nextDueAt(paused)).toBeNull();
    const seat = seatOf(paused, eligible(paused, lotOf(paused).basePriceLakh)!);
    expect(code(placeBid(paused, seat, lotOf(paused).playerId, lotOf(paused).basePriceLakh, NOW + 18_001))).toBe(ErrorCode.BIDDING_CLOSED);
    const resumed = resumeClock(paused, NOW + 500_000)!.room;
    expect(lotOf(resumed)).toMatchObject({ endsAt: NOW + 505_000, pausedRemainingMs: null });
    // A due deadline found while nobody is connected pauses rather than closes.
    const due = tick(room, NOW + 20_000, false)!.room;
    expect(lotOf(due)).toMatchObject({ status: 'open', pausedRemainingMs: 0 });
  });

  it('the host can pass a player with no bids, but not one with bids; others cannot advance', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    expect(code(advance(room, 2, ALL, lot.playerId, NOW + 1))).toBe(ErrorCode.NOT_HOST);
    expect(code(advance(room, 1, ALL, room.auction!.order[5], NOW + 1))).toBe(ErrorCode.STALE_ACTION);
    const passed = unwrap(advance(room, 1, ALL, lot.playerId, NOW + 1));
    expect(passed.auction!.results[0]).toMatchObject({ outcome: 'unsold', reason: 'host' });
    expect(lotOf(passed)).toMatchObject({ index: 1, status: 'open' });
    const a = eligible(room, lot.basePriceLakh)!;
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 1));
    expect(code(advance(room, 1, ALL, lot.playerId, NOW + 2))).toBe(ErrorCode.LOT_HAS_BIDS);
    // After the clock sells it, the host may skip the result pause.
    const sold = tick(room, NOW + 20_001, true)!.room; // closed at its deadline, result pause running
    expect(lotOf(sold).status).toBe('sold');
    const skipped = unwrap(advance(sold, 1, ALL, lot.playerId, NOW + 20_002));
    expect(lotOf(skipped).index).toBe(1);
    expect(teamOf(skipped, a).purchases).toHaveLength(1);
  });

  it('a temporary host may advance while the original host is away', () => {
    const room = auctionRoom();
    expect(code(advance(room, 2, new Set([2, 5]), lotOf(room).playerId, NOW + 1))).toBe('OK');
  });

  it('a player nobody can legally buy is recorded unsold at once, and the auction completes after the last lot', () => {
    const room = auctionRoom();
    const full: StoredRoom = { ...room, auction: { ...room.auction!, teams: room.auction!.teams.map((t) => ({ ...t, squadCount: MAX_SQUAD })) } };
    const r = unwrap(advance(full, 1, ALL, lotOf(full).playerId, NOW + 1));
    expect(r.stage).toBe('completed');
    expect(r.completedAt).toBe(NOW + 1);
    expect(r.auction!.results).toHaveLength(282);
    expect(r.auction!.results.slice(1).every((x) => x.reason === 'no-eligible-bidder' && x.outcome === 'unsold')).toBe(true);
  });
});

// ======================================================================== Host hold / resume
describe('hold and resume', () => {
  it('only the host can hold; the clock freezes with the time left and bids, passes and ticks are refused', () => {
    const room = auctionRoom();
    expect(code(hold(room, 2, ALL, NOW + 5_000))).toBe(ErrorCode.NOT_HOST);
    const held = unwrap(hold(room, 1, ALL, NOW + 5_000));
    expect(held.auction!.held).toBe(true);
    expect(lotOf(held)).toMatchObject({ status: 'open', endsAt: null, pausedRemainingMs: 15_000 });
    expect(toSnapshot(held, ALL, NOW + 5_000, 282)).toMatchObject({ held: true, lot: { status: 'paused', remainingMs: 15_000 } });
    expect(code(hold(held, 1, ALL, NOW + 6_000))).toBe(ErrorCode.AUCTION_ON_HOLD);
    const lot = lotOf(held);
    const bidder = eligible(held, lot.basePriceLakh)!;
    expect(code(placeBid(held, seatOf(held, bidder), lot.playerId, lot.basePriceLakh, NOW + 6_000))).toBe(ErrorCode.AUCTION_ON_HOLD);
    expect(code(advance(held, 1, ALL, lot.playerId, NOW + 6_000))).toBe(ErrorCode.AUCTION_ON_HOLD);
    expect(tick(held, NOW + 999_000, true)).toBeNull();
    expect(nextDueAt(held)).toBeNull();
    // A participant rejoining does not restart a held clock.
    expect(resumeClock(held, NOW + 7_000)).toBeNull();
  });

  it('resume restarts the clock with the time left (at least the grace period) and bidding works again', () => {
    const room = auctionRoom();
    const held = unwrap(hold(room, 1, ALL, NOW + 5_000));
    expect(code(resume(held, 2, ALL, NOW + 60_000))).toBe(ErrorCode.NOT_HOST);
    const back = unwrap(resume(held, 1, ALL, NOW + 60_000));
    expect(back.auction!.held).toBe(false);
    expect(lotOf(back)).toMatchObject({ endsAt: NOW + 75_000, pausedRemainingMs: null });
    expect(code(resume(back, 1, ALL, NOW + 60_001))).toBe(ErrorCode.INVALID_TRANSITION);
    const late = unwrap(hold(room, 1, ALL, NOW + 19_000)); // 1 s left → grace 5 s
    expect(lotOf(unwrap(resume(late, 1, ALL, NOW + 30_000))).endsAt).toBe(NOW + 35_000);
    const lot = lotOf(back);
    const bidder = eligible(back, lot.basePriceLakh)!;
    expect(code(placeBid(back, seatOf(back, bidder), lot.playerId, lot.basePriceLakh, NOW + 60_001))).toBe('OK');
  });

  it('a hold during the result pause keeps the next player closed until resume', () => {
    const room = auctionRoom();
    const closed = tick(room, NOW + 20_000, true)!.room; // unsold, next opens at +24 s
    expect(lotOf(closed).status).toBe('unsold');
    const held = unwrap(hold(closed, 1, ALL, NOW + 21_000));
    expect(tick(held, NOW + 50_000, true)).toBeNull();
    expect(lotOf(held).index).toBe(0);
    const back = unwrap(resume(held, 1, ALL, NOW + 50_000));
    expect(lotOf(back)).toMatchObject({ index: 1, status: 'open', endsAt: NOW + 70_000 });
  });

  it('cannot hold outside the auction', () => {
    expect(code(hold(allocatedRoom(), 1, ALL, NOW))).toBe(ErrorCode.WRONG_STAGE);
  });
});

// ======================================================================== All squads full
describe('when every squad is full', () => {
  it('the clock result closes the auction: every remaining player is unsold and the room is completed', () => {
    const room = auctionRoom();
    const full: StoredRoom = { ...room, auction: { ...room.auction!, teams: room.auction!.teams.map((t) => ({ ...t, squadCount: MAX_SQUAD })) } };
    const closed = tick(full, NOW + 20_000, true)!;
    const done = tick(closed.room, NOW + 24_000, true)!;
    expect(done.room.stage).toBe('completed');
    expect(done.final).not.toBeNull();
    expect(done.room.auction!.results).toHaveLength(282);
    expect(toSnapshot(done.room, ALL, NOW + 24_000, 282).stage).toBe('completed');
  });
});

// ======================================================================== Full auction, invariants after every lot
describe('a complete auction', () => {
  it('processes all 282 players exactly once, keeps every squad and purse legal, and produces a fixed final result', () => {
    let room = auctionRoom(4, { lotMs: 1000, pauseMs: 100, resumeGraceMs: 500 });
    let now = NOW;
    let finalChange: Change | null = null;
    const archived: string[] = [];
    let rounds = 0;
    while (room.stage === 'auction') {
      if (++rounds > 5000) throw new Error('auction did not finish');
      const lot = lotOf(room);
      if (lot.status === 'open') {
        // A short bidding war between up to three eligible franchises on every third lot; single bids elsewhere.
        const wars = lot.index % 3 === 0 ? 3 : 1;
        for (let i = 0; i < wars; i++) {
          const amount = nextBidLakh(lotOf(room).highestBidLakh, lot.basePriceLakh);
          const bidder = eligible(room, amount, lotOf(room).highestBidder ? [lotOf(room).highestBidder!] : []);
          if (!bidder) break;
          now += 10;
          room = unwrap(placeBid(room, seatOf(room, bidder), lot.playerId, amount, now));
        }
        now = lotOf(room).endsAt!;
      } else {
        now = lotOf(room).nextAt!;
      }
      const c = tick(room, now, true);
      if (!c) throw new Error('tick did nothing');
      archived.push(...c.archived.map((l) => l.playerId));
      if (c.final) finalChange = c;
      room = c.room;
      for (const t of room.auction!.teams) expect(standingProblems(t)).toEqual([]);
    }
    expect(room.stage).toBe('completed');
    const results = room.auction!.results;
    expect(results).toHaveLength(282);
    expect(new Set(results.map((r) => r.playerId)).size).toBe(282);
    expect(archived).toHaveLength(282);
    expect(results.map((r) => r.index)).toEqual(Array.from({ length: 282 }, (_, i) => i));

    const sold = results.filter((r) => r.outcome === 'sold');
    const totalOpenSlots = openingFranchiseStates.reduce((n, f) => n + (MAX_SQUAD - f.squadCount), 0);
    expect(sold.length).toBeGreaterThan(0);
    expect(sold.length).toBeLessThanOrEqual(totalOpenSlots);
    for (const t of room.auction!.teams) {
      const opening = openingFranchiseStates.find((f) => f.code === t.code)!;
      const spent = t.purchases.reduce((n, p) => n + p.priceLakh, 0);
      expect(t.purseLakh).toBe(opening.purseLakh - spent);
      expect(t.squadCount).toBe(opening.squadCount + t.purchases.length);
      expect(t.overseasCount).toBe(opening.overseasCount + t.purchases.filter((p) => catalogPlayer(p.playerId)!.isOverseas).length);
      expect(t.squadCount).toBeLessThanOrEqual(MAX_SQUAD);
      expect(t.overseasCount).toBeLessThanOrEqual(MAX_OVERSEAS);
      expect(t.purseLakh).toBeGreaterThanOrEqual(0);
    }
    // No player sold twice, and every sale is in exactly one squad.
    const bought = room.auction!.teams.flatMap((t) => t.purchases.map((p) => p.playerId));
    expect(new Set(bought).size).toBe(bought.length);
    expect(new Set(bought)).toEqual(new Set(sold.map((r) => r.playerId)));

    const final = finalChange!.final!;
    expect(final.soldCount).toBe(sold.length);
    expect(final.unsoldCount).toBe(282 - sold.length);
    const { fingerprint, ...body } = final;
    expect(fingerprint).toBe(fnv1a32(JSON.stringify(body)));
    expect(final).toEqual(buildFinalResult(room, room.completedAt!));
    // A completed room accepts no more auction actions.
    expect(tick(room, now + 100_000, true)).toBeNull();
    expect(code(advance(room, 1, ALL, results[281].playerId, now))).toBe(ErrorCode.WRONG_STAGE);
  });
});

// ======================================================================== Stage 6: Playing XI
describe('Playing XI', () => {
  const ownSquad = (room: StoredRoom, seat: number) => squadIds(room, franchiseOf(room, seat)!);

  it('the owner can save up to 11 of their own squad, and it is shown to everyone', () => {
    const room = auctionRoom();
    const xi = ownSquad(room, 3).slice(0, 11);
    const r = unwrap(setPlayingXI(room, 3, xi, NOW + 1));
    const view = toSnapshot(r, ALL, NOW, 282).franchises.find((f) => f.code === franchiseOf(r, 3))!;
    expect(view.playingXI).toEqual(xi);
    expect(unwrap(setPlayingXI(r, 3, [], NOW + 2)).auction!.teams.find((t) => t.code === franchiseOf(r, 3))!.playingXI).toEqual([]);
  });

  it('only changes the caller’s own franchise — the host cannot edit another team', () => {
    const room = auctionRoom();
    const other = franchiseOf(room, 2)!;
    const r = unwrap(setPlayingXI(room, 1, ownSquad(room, 1).slice(0, 3), NOW + 1));
    expect(teamOf(r, other).playingXI).toEqual([]);
    expect(code(setPlayingXI(room, 1, ownSquad(room, 2).slice(0, 3), NOW + 1))).toBe(ErrorCode.INVALID_PLAYING_XI);
  });

  it('rejects more than 11, duplicates, unknown or unowned players, and use before the auction', () => {
    const room = auctionRoom();
    const squad = ownSquad(room, 3);
    expect(squad.length).toBeGreaterThanOrEqual(12);
    expect(code(setPlayingXI(room, 3, squad.slice(0, 12), NOW))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(setPlayingXI(room, 3, [squad[0], squad[0]], NOW))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(setPlayingXI(room, 3, [room.auction!.order[0]], NOW))).toBe(ErrorCode.INVALID_PLAYING_XI); // not bought
    expect(code(setPlayingXI(room, 99, [], NOW))).toBe(ErrorCode.NOT_YOUR_FRANCHISE);
    expect(code(setPlayingXI(allocatedRoom(), 3, [], NOW))).toBe(ErrorCode.WRONG_STAGE);
  });

  it('stores captain, vice-captain and a role per position, shown to everyone', () => {
    const room = auctionRoom();
    const xi = ownSquad(room, 3).slice(0, 4);
    const roles = ['BAT', 'WK', null, 'PACE'] as const;
    const r = unwrap(setPlayingXI(room, 3, xi, NOW + 1, { captainId: xi[1], viceCaptainId: xi[3], roles: [...roles] }));
    const view = toSnapshot(r, ALL, NOW, 282).franchises.find((f) => f.code === franchiseOf(r, 3))!;
    expect(view).toMatchObject({ playingXI: xi, captain: xi[1], viceCaptain: xi[3], xiRoles: [...roles] });
    // Saving without extras clears them.
    const plain = toSnapshot(unwrap(setPlayingXI(r, 3, xi, NOW + 2)), ALL, NOW, 282).franchises.find((f) => f.code === franchiseOf(r, 3))!;
    expect(plain).toMatchObject({ captain: null, viceCaptain: null, xiRoles: [null, null, null, null] });
  });

  it('rejects a captain or vice-captain outside the XI, the same player for both, and a role list of the wrong length', () => {
    const room = auctionRoom();
    const squad = ownSquad(room, 3);
    const xi = squad.slice(0, 3);
    expect(code(setPlayingXI(room, 3, xi, NOW, { captainId: squad[5] }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(setPlayingXI(room, 3, xi, NOW, { viceCaptainId: squad[5] }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(setPlayingXI(room, 3, xi, NOW, { captainId: xi[0], viceCaptainId: xi[0] }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(setPlayingXI(room, 3, xi, NOW, { roles: ['BAT'] }))).toBe(ErrorCode.INVALID_PLAYING_XI);
  });

  it('a purchased player becomes selectable for the buyer only', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    const a = eligible(room, lot.basePriceLakh)!;
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 1));
    room = tick(room, NOW + 30_000, true)!.room;
    expect(squadIds(room, a)).toContain(lot.playerId);
    expect(code(setPlayingXI(room, seatOf(room, a), [lot.playerId], NOW + 30_001))).toBe('OK');
    const b = FRANCHISE_CODES.find((x) => x !== a)!;
    expect(code(setPlayingXI(room, seatOf(room, b), [lot.playerId], NOW + 30_001))).toBe(ErrorCode.INVALID_PLAYING_XI);
  });
});

// ======================================================================== Stage 7: history
describe('history records', () => {
  it('a closed lot becomes a history entry with every accepted bid in order', () => {
    let room = auctionRoom();
    const lot = lotOf(room);
    const a = eligible(room, lot.basePriceLakh)!;
    room = unwrap(placeBid(room, seatOf(room, a), lot.playerId, lot.basePriceLakh, NOW + 1));
    const c = tick(room, NOW + 30_000, true)!;
    expect(toHistoryLot(c.archived[0])).toEqual({
      index: 0, playerId: lot.playerId, basePriceLakh: lot.basePriceLakh, openedAt: NOW,
      bids: [{ franchise: a, amountLakh: lot.basePriceLakh, at: NOW + 1 }],
      outcome: 'sold', franchise: a, priceLakh: lot.basePriceLakh, reason: 'timer', resolvedAt: NOW + 20_001,
    });
    expect(() => toHistoryLot(lotOf(auctionRoom()))).toThrow();
  });
});

// ======================================================================== storage upgrade
describe('stored room upgrade', () => {
  it('upgrades a schema-1 lobby room without losing anything', () => {
    const v1 = {
      schema: 1, roomId: 'K7MPQ2HXRA', auctionName: 'Old', stage: 'selecting', createdAt: 5, datasetVersion: 'v', originalHostSeat: 1,
      participants: [{ seat: 1, name: 'A', tokenHash: H(1), joinedAt: 5 }], revision: 9,
    };
    const r = loadStoredRoom(v1)!;
    expect(r).toMatchObject({ ...v1, schema: STORAGE_SCHEMA, selections: [], allocation: null, auction: null, completedAt: null, lastActivityAt: 5 });
    expect(loadStoredRoom({ schema: 1 })).toBeNull();
    expect(loadStoredRoom(null)).toBeNull();
    const current = auctionRoom();
    expect(loadStoredRoom(current)).toBe(current);
  });
});

// ======================================================================== server policies
describe('server policies', () => {
  it('uses the 20-second production clock unless a valid test override is given', async () => {
    const { timingFromEnv, expiryAt, ROOM_TTL_MS } = await import('./policy');
    expect(timingFromEnv({})).toEqual({ lotMs: 20_000, pauseMs: 4_000, resumeGraceMs: 5_000 });
    expect(timingFromEnv({ DEV_LOT_TIMER_MS: '600', DEV_RESULT_PAUSE_MS: '150', DEV_RESUME_GRACE_MS: '400' })).toEqual({ lotMs: 600, pauseMs: 150, resumeGraceMs: 400 });
    for (const bad of ['0', '50', '20001', '-5', '1e3', ' 600', '600ms', 600]) expect(timingFromEnv({ DEV_LOT_TIMER_MS: bad }).lotMs).toBe(20_000);
    const room = auctionRoom();
    expect(expiryAt(room)).toBe(room.lastActivityAt + ROOM_TTL_MS.auction);
    expect(expiryAt(selectingRoom())).toBe(selectingRoom().lastActivityAt + ROOM_TTL_MS.preAuction);
    expect(expiryAt({ ...room, stage: 'completed', completedAt: 77 })).toBe(77 + ROOM_TTL_MS.completed);
  });
});
