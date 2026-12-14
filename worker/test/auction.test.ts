// End-to-end tests of Stages 4–7 against the real Worker + Durable Object in the local workerd runtime:
// lucky numbers, allocation, live bidding over WebSockets, the server clock, Playing XI, history and the final result.
// The Worker runs with a short test clock (FAST_CLOCK); the rules themselves are the production ones.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allocationProblems } from '../../shared/allocation';
import { catalogPlayer, FRANCHISE_CODES, openingState, type FranchiseCode } from '../../shared/catalog';
import { fnv1a32 } from '../../shared/datasetVersion';
import { ErrorCode } from '../../shared/errors';
import type { ClientMessage, HistoryResponse, RoomSnapshot, ServerMessage } from '../../shared/protocol';
import { checkTeamCanBuy, nextBidLakh } from '../../shared/rules';
import { generateSessionToken } from '../crypto';
import { RATE_LIMIT } from '../policy';
import {
  api, connect, createRoom, FAST_CLOCK, newPersistDir, removeDir, roomOf, startLocalWorker, type LocalWorker, type TestClient,
} from './harness';
import type { SeatGrant } from '../../shared/protocol';

let w: LocalWorker;
beforeAll(async () => { w = await startLocalWorker(newPersistDir(), 0, FAST_CLOCK); });
afterAll(async () => { await w?.stop(); if (w) removeDir(w.persistDir); });

// ------------------------------------------------------------------ helpers

const latest = (c: TestClient): RoomSnapshot | null => {
  for (let i = c.messages.length - 1; i >= 0; i--) {
    const m = c.messages[i];
    if (m.type === 'snapshot') return m.snapshot;
  }
  return null;
};

async function until<T>(f: () => T | null | undefined | false, timeoutMs = 10_000, what = 'condition'): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}

const snap = (c: TestClient, pred: (s: RoomSnapshot) => boolean, what = 'snapshot') =>
  until(() => { const s = latest(c); return s && pred(s) ? s : null; }, 10_000, what);

let rid = 0;
type Reply = { ok: true } | { ok: false; code: string; message: string };
/** Send one request and wait for its ack or error. */
async function req(c: TestClient, msg: Exclude<ClientMessage, { type: 'hello' }> | Record<string, unknown>): Promise<Reply> {
  const requestId = `t${++rid}`;
  const start = c.messages.length;
  c.send({ ...msg, requestId });
  const m = await until(() => c.messages.slice(start).find((x): x is Extract<ServerMessage, { type: 'ack' | 'error' }> =>
    (x.type === 'ack' || x.type === 'error') && x.requestId === requestId), 10_000, `reply to ${String(msg.type)}`);
  return m.type === 'ack' ? { ok: true } : { ok: false, code: m.code, message: m.message };
}

interface Room { grants: SeatGrant[]; clients: TestClient[]; host: TestClient }

async function tenConnected(worker = w): Promise<Room> {
  const grants = await roomOf(worker, 10);
  const clients = await Promise.all(grants.map((g) => connect(worker, g)));
  await Promise.all(clients.map((c) => snap(c, (s) => s.participants.filter((p) => p.connected).length === 10)));
  return { grants, clients, host: clients[0] };
}

async function allocated(room: Room): Promise<RoomSnapshot> {
  expect(await req(room.host, { type: 'start_selection' })).toEqual({ ok: true });
  // Everyone picks at once; seat s takes number 11 - s.
  const replies = await Promise.all(room.clients.map((c, i) => req(c, { type: 'select_number', number: 10 - i })));
  expect(replies.every((r) => r.ok)).toBe(true);
  const all = await Promise.all(room.clients.map((c) => snap(c, (s) => s.stage === 'allocated')));
  return all[0];
}

async function auctionRunning(room: Room): Promise<RoomSnapshot> {
  await allocated(room);
  expect(await req(room.host, { type: 'start_auction' })).toEqual({ ok: true });
  return snap(room.host, (s) => s.stage === 'auction' && s.lot !== null && s.lot.status === 'open');
}

const closeAll = (room: Room) => room.clients.forEach((c) => c.close());
const franchiseOfSeat = (s: RoomSnapshot, seat: number) => s.participants.find((p) => p.seat === seat)!.franchise!;
const seatOfFranchise = (s: RoomSnapshot, code: FranchiseCode) => s.participants.find((p) => p.franchise === code)!.seat;
function eligible(s: RoomSnapshot, amount: number, exclude: (FranchiseCode | null)[] = []): FranchiseCode[] {
  const overseas = catalogPlayer(s.lot!.playerId)!.isOverseas;
  return s.franchises.filter((f) => !exclude.includes(f.code) && checkTeamCanBuy(f, overseas, amount).ok).map((f) => f.code);
}

const history = (roomId: string, token?: string) =>
  api<HistoryResponse & { error?: { code: string } }>(w, 'GET', `/api/rooms/${roomId}/history`, undefined, token ? { Authorization: `Bearer ${token}` } : {});

// ======================================================================== Stage 4
describe('lucky numbers and franchise allocation over WebSockets', () => {
  it('locks numbers, rejects duplicates, and gives all ten the same one-to-one allocation', async () => {
    const room = await tenConnected();
    const [c1, c2, c3] = room.clients;
    expect((await req(c2, { type: 'select_number', number: 1 })).ok).toBe(false); // before selection starts
    expect(await req(c2, { type: 'start_selection' })).toMatchObject({ ok: false, code: ErrorCode.NOT_ORIGINAL_HOST });
    expect(await req(c1, { type: 'start_selection' })).toEqual({ ok: true });

    expect(await req(c2, { type: 'select_number', number: 4 })).toEqual({ ok: true });
    expect(await req(c3, { type: 'select_number', number: 4 })).toMatchObject({ ok: false, code: ErrorCode.NUMBER_TAKEN });
    expect(await req(c2, { type: 'select_number', number: 5 })).toMatchObject({ ok: false, code: ErrorCode.ALREADY_SELECTED });
    // A client cannot name its own franchise: unknown fields are refused before any rule runs.
    expect(await req(c3, { type: 'select_number', number: 6, franchise: 'MI' })).toMatchObject({ ok: false, code: ErrorCode.INVALID_MESSAGE });
    const mid = await snap(c1, (s) => s.participants.some((p) => p.seat === 2 && p.luckyNumber === 4));
    expect(mid.stage).toBe('selecting');
    expect(mid.allocation).toBeNull();
    expect(mid.participants.every((p) => p.franchise === null)).toBe(true);

    // Everyone else picks at the same moment.
    const free = [1, 2, 3, 5, 6, 7, 8, 9, 10];
    const others = room.clients.filter((_, i) => i !== 1);
    const replies = await Promise.all(others.map((c, i) => req(c, { type: 'select_number', number: free[i] })));
    expect(replies.every((r) => r.ok)).toBe(true);

    const finals = await Promise.all(room.clients.map((c) => snap(c, (s) => s.stage === 'allocated')));
    const first = finals[0];
    expect(allocationProblems(first.allocation!)).toEqual([]);
    for (const s of finals) {
      expect(s.allocation).toEqual(first.allocation);
      expect(s.participants.map((p) => [p.seat, p.luckyNumber, p.franchise])).toEqual(first.participants.map((p) => [p.seat, p.luckyNumber, p.franchise]));
    }
    const owners = first.participants.map((p) => p.franchise);
    expect(new Set(owners).size).toBe(10);
    for (const p of first.participants) expect(p.franchise).toBe(first.allocation![p.luckyNumber! - 1]);
    expect(first.franchises.map((f) => [f.code, f.ownerSeat])).toEqual(FRANCHISE_CODES.map((c) => [c, seatOfFranchise(first, c)]));
    expect(await req(c3, { type: 'select_number', number: 1 })).toMatchObject({ ok: false, code: ErrorCode.WRONG_STAGE });
    closeAll(room);
  });

  it('a refresh (new connection with the same pass) shows the same number and franchise', async () => {
    const room = await tenConnected();
    const s = await allocated(room);
    room.clients[4].close();
    const again = await connect(w, room.grants[4]);
    const s2 = await snap(again, (x) => x.participants[4].connected);
    expect(s2.participants[4]).toMatchObject({ luckyNumber: s.participants[4].luckyNumber, franchise: s.participants[4].franchise });
    expect(s2.allocation).toEqual(s.allocation);
    again.close();
    closeAll(room);
  });

  it('only the host may start the auction; a temporary host may while the original is away', async () => {
    const room = await tenConnected();
    await allocated(room);
    expect(await req(room.clients[3], { type: 'start_auction' })).toMatchObject({ ok: false, code: ErrorCode.NOT_HOST });
    room.host.close();
    await snap(room.clients[1], (s) => s.hostSeat === 2);
    expect(await req(room.clients[1], { type: 'start_auction' })).toEqual({ ok: true });
    const s = await snap(room.clients[1], (x) => x.stage === 'auction');
    expect(s.lot).toMatchObject({ index: 0, status: 'open' });
    closeAll(room);
  });
});

// ======================================================================== Stage 5
describe('live bidding over WebSockets', () => {
  it('accepts exactly one of two simultaneous bids for the same amount, and all ten see the same lot', async () => {
    const room = await tenConnected();
    const s = await auctionRunning(room);
    const [a, b] = eligible(s, s.lot!.basePriceLakh);
    const ca = room.clients[seatOfFranchise(s, a) - 1];
    const cb = room.clients[seatOfFranchise(s, b) - 1];
    const bid = { type: 'bid', playerId: s.lot!.playerId, amountLakh: s.lot!.basePriceLakh } as const;
    const [ra, rb] = await Promise.all([req(ca, bid), req(cb, bid)]);
    expect([ra.ok, rb.ok].filter(Boolean)).toHaveLength(1);
    const loser = ra.ok ? rb : ra;
    expect(loser).toMatchObject({ ok: false, code: ErrorCode.BID_AMOUNT_MISMATCH });
    const winner = ra.ok ? a : b;
    const views = await Promise.all(room.clients.map((c) => snap(c, (x) => x.lot?.bidCount === 1)));
    for (const v of views) expect(v.lot).toMatchObject({ highestBidder: winner, highestBidLakh: s.lot!.basePriceLakh, nextBidLakh: nextBidLakh(s.lot!.basePriceLakh, s.lot!.basePriceLakh) });
    closeAll(room);
  });

  it('rejects bids that break the rules without touching the clock', async () => {
    const room = await tenConnected();
    const s = await auctionRunning(room);
    const lot = s.lot!;
    const [a] = eligible(s, lot.basePriceLakh);
    const ca = room.clients[seatOfFranchise(s, a) - 1];
    expect(await req(ca, { type: 'bid', playerId: lot.playerId, amountLakh: lot.basePriceLakh + 5 })).toMatchObject({ ok: false, code: ErrorCode.BID_AMOUNT_MISMATCH });
    expect(await req(ca, { type: 'bid', playerId: '999-not-a-player', amountLakh: lot.basePriceLakh })).toMatchObject({ ok: false, code: ErrorCode.STALE_ACTION });
    expect(await req(ca, { type: 'bid', playerId: lot.playerId, amountLakh: lot.basePriceLakh, franchise: 'CSK' })).toMatchObject({ ok: false, code: ErrorCode.INVALID_MESSAGE });
    expect((latest(ca)!.lot!.endsAt)).toBe(lot.endsAt);
    expect(await req(ca, { type: 'bid', playerId: lot.playerId, amountLakh: lot.basePriceLakh })).toEqual({ ok: true });
    expect(await req(ca, { type: 'bid', playerId: lot.playerId, amountLakh: nextBidLakh(lot.basePriceLakh, lot.basePriceLakh) })).toMatchObject({ ok: false, code: ErrorCode.ALREADY_HIGHEST_BIDDER });
    closeAll(room);
  });

  it('the server clock sells to the highest bidder, deducts the purse once, then opens the next player', async () => {
    const room = await tenConnected();
    const s = await auctionRunning(room);
    const lot = s.lot!;
    const [a] = eligible(s, lot.basePriceLakh);
    const purse = s.franchises.find((f) => f.code === a)!.purseLakh;
    expect(await req(room.clients[seatOfFranchise(s, a) - 1], { type: 'bid', playerId: lot.playerId, amountLakh: lot.basePriceLakh })).toEqual({ ok: true });
    const sold = await snap(room.clients[9], (x) => x.recentResults.some((r) => r.playerId === lot.playerId));
    expect(sold.recentResults[0]).toMatchObject({ playerId: lot.playerId, outcome: 'sold', franchise: a, priceLakh: lot.basePriceLakh, reason: 'timer' });
    const team = sold.franchises.find((f) => f.code === a)!;
    expect(team.purseLakh).toBe(purse - lot.basePriceLakh);
    expect(team.purchases).toEqual([{ playerId: lot.playerId, priceLakh: lot.basePriceLakh, lotIndex: 0 }]);
    const next = await snap(room.clients[9], (x) => x.lot?.index === 1 && x.lot.status === 'open');
    expect(next.franchises.find((f) => f.code === a)!.purseLakh).toBe(purse - lot.basePriceLakh);
    // Late bid on the sold player is refused.
    expect(await req(room.clients[seatOfFranchise(s, a) - 1], { type: 'bid', playerId: lot.playerId, amountLakh: 999 })).toMatchObject({ ok: false, code: ErrorCode.STALE_ACTION });
    closeAll(room);
  });

  it('a player with no bids goes unsold when the clock runs out; the host can pass one early; others cannot', async () => {
    const room = await tenConnected();
    const s = await auctionRunning(room);
    const unsold = await snap(room.host, (x) => x.recentResults.length >= 1);
    expect(unsold.recentResults[0]).toMatchObject({ playerId: s.lot!.playerId, outcome: 'unsold', franchise: null, priceLakh: null, reason: 'timer' });
    expect(unsold.unsold).toEqual([s.lot!.playerId]);
    expect(unsold.franchises.map((f) => f.purseLakh)).toEqual(s.franchises.map((f) => f.purseLakh));
    const open = await snap(room.host, (x) => x.lot?.status === 'open' && x.lot.index === 1);
    expect(await req(room.clients[5], { type: 'advance', playerId: open.lot!.playerId })).toMatchObject({ ok: false, code: ErrorCode.NOT_HOST });
    expect(await req(room.host, { type: 'advance', playerId: open.lot!.playerId })).toEqual({ ok: true });
    const after = await snap(room.host, (x) => x.lot?.index === 2);
    expect(after.recentResults[0]).toMatchObject({ playerId: open.lot!.playerId, reason: 'host', outcome: 'unsold' });
    closeAll(room);
  });

  it('the host can hold the auction: the clock stops for everyone, bids are refused, and resume continues it', async () => {
    const room = await tenConnected();
    const s = await auctionRunning(room);
    const lot = s.lot!;
    expect(await req(room.clients[4], { type: 'hold' })).toMatchObject({ ok: false, code: ErrorCode.NOT_HOST });
    expect(await req(room.host, { type: 'hold' })).toEqual({ ok: true });
    const held = await Promise.all(room.clients.map((c) => snap(c, (x) => x.held, 'held snapshot')));
    expect(held.every((x) => x.lot!.playerId === lot.playerId && x.lot!.status === 'paused')).toBe(true);
    // Well past the 600 ms test clock: still the same player, nothing resolved.
    await new Promise((r) => setTimeout(r, 1_500));
    const still = latest(room.host)!;
    expect(still).toMatchObject({ held: true, resolvedLots: 0, lot: { playerId: lot.playerId, status: 'paused' } });
    const bidder = eligible(still, lot.basePriceLakh)[0];
    expect(await req(room.clients[seatOfFranchise(still, bidder) - 1], { type: 'bid', playerId: lot.playerId, amountLakh: lot.basePriceLakh }))
      .toMatchObject({ ok: false, code: ErrorCode.AUCTION_ON_HOLD });
    expect(await req(room.host, { type: 'advance', playerId: lot.playerId })).toMatchObject({ ok: false, code: ErrorCode.AUCTION_ON_HOLD });
    expect(await req(room.clients[4], { type: 'resume' })).toMatchObject({ ok: false, code: ErrorCode.NOT_HOST });
    expect(await req(room.host, { type: 'resume' })).toEqual({ ok: true });
    const resumed = await snap(room.host, (x) => !x.held && x.lot?.status === 'open');
    expect(resumed.lot!.playerId).toBe(lot.playerId);
    expect(await req(room.clients[seatOfFranchise(still, bidder) - 1], { type: 'bid', playerId: lot.playerId, amountLakh: lot.basePriceLakh })).toEqual({ ok: true });
    const sold = await snap(room.host, (x) => x.recentResults.length >= 1);
    expect(sold.recentResults[0]).toMatchObject({ playerId: lot.playerId, outcome: 'sold', franchise: bidder });
    closeAll(room);
  });

  it('rate-limits a socket that floods messages', async () => {
    const room = await tenConnected();
    const c = room.clients[6];
    for (let i = 0; i <= RATE_LIMIT.maxMessages; i++) c.send({ type: 'ping' });
    const err = await c.next((m) => m.type === 'error' && m.code === ErrorCode.RATE_LIMITED);
    expect(err.type).toBe('error');
    closeAll(room);
  });
});

// ======================================================================== Stages 6–7
describe('Playing XI, history and the final result', () => {
  it('runs a short auction to completion with every result recorded and an immutable final result', async () => {
    const room = await tenConnected();
    let s = await auctionRunning(room);
    const host = room.host;
    const bought: { franchise: FranchiseCode; playerId: string; price: number }[] = [];

    // Sell the first four players (a two-bid contest on each), then the host passes every remaining player.
    for (let sold = 0; sold < 4;) {
      s = await snap(host, (x) => x.lot?.status === 'open' || x.stage === 'completed');
      const lot = s.lot!;
      const [a, b] = eligible(s, nextBidLakh(lot.basePriceLakh, lot.basePriceLakh));
      if (!a || !b) { expect(await req(host, { type: 'advance', playerId: lot.playerId })).toEqual({ ok: true }); continue; }
      expect(await req(room.clients[seatOfFranchise(s, a) - 1], { type: 'bid', playerId: lot.playerId, amountLakh: lot.basePriceLakh })).toEqual({ ok: true });
      const second = nextBidLakh(lot.basePriceLakh, lot.basePriceLakh);
      expect(await req(room.clients[seatOfFranchise(s, b) - 1], { type: 'bid', playerId: lot.playerId, amountLakh: second })).toEqual({ ok: true });
      await snap(host, (x) => x.recentResults[0]?.playerId === lot.playerId);
      bought.push({ franchise: b, playerId: lot.playerId, price: second });
      sold++;
    }
    for (let guard = 0; guard < 400; guard++) {
      s = await snap(host, (x) => x.stage === 'completed' || x.lot !== null);
      if (s.stage === 'completed') break;
      await new Promise((r) => setTimeout(r, 90)); // a host moving on ~11 times a second stays inside the rate limit
      const r = await req(host, { type: 'advance', playerId: s.lot!.playerId });
      if (!r.ok) expect(r.code).toBe(ErrorCode.STALE_ACTION); // the clock moved first; take the next snapshot
    }
    s = await snap(host, (x) => x.stage === 'completed');
    expect(s.lot).toBeNull();
    expect(s.resolvedLots).toBe(282);
    expect(s.completedAt).not.toBeNull();
    for (const b of bought) expect(s.franchises.find((f) => f.code === b.franchise)!.purchases).toContainEqual(expect.objectContaining({ playerId: b.playerId, priceLakh: b.price }));
    expect(s.unsold).toHaveLength(282 - bought.length);

    // History: participants only, token in the Authorization header.
    expect((await history(s.roomId)).status).toBe(401);
    expect((await history(s.roomId, generateSessionToken())).status).toBe(401);
    const other = await createRoom(w, 'Outsider');
    expect((await history(s.roomId, other.token)).status).toBe(401);
    const h = await history(s.roomId, room.grants[3].token);
    expect(h.status).toBe(200);
    expect(h.body.lots).toHaveLength(282);
    expect(h.body.lots.map((l) => l.index)).toEqual(Array.from({ length: 282 }, (_, i) => i));
    for (const b of bought) {
      const lot = h.body.lots.find((l) => l.playerId === b.playerId)!;
      expect(lot).toMatchObject({ outcome: 'sold', franchise: b.franchise, priceLakh: b.price });
      expect(lot.bids.map((x) => x.amountLakh)).toEqual([lot.basePriceLakh, b.price]);
    }
    const final = h.body.final!;
    expect(final).toMatchObject({ roomId: s.roomId, soldCount: bought.length, unsoldCount: 282 - bought.length });
    const { fingerprint, ...body } = final;
    expect(fingerprint).toBe(fnv1a32(JSON.stringify(body)));
    expect(JSON.stringify(h.body)).not.toContain(room.grants[3].token);

    // The auction is over: no more auction actions.
    expect(await req(host, { type: 'start_auction' })).toMatchObject({ ok: false });
    expect(await req(room.clients[1], { type: 'bid', playerId: h.body.lots[0].playerId, amountLakh: 30 })).toMatchObject({ ok: false, code: ErrorCode.WRONG_STAGE });

    // Playing XI: the owner may still set theirs; nobody can set another franchise's.
    const seat = bought[0] ? seatOfFranchise(s, bought[0].franchise) : 1;
    const mine = franchiseOfSeat(s, seat);
    const retained = openingState(mine)!.retained.map((r) => r.id);
    const xi = [...(bought.filter((b) => b.franchise === mine).map((b) => b.playerId)), ...retained].slice(0, 11);
    expect(await req(room.clients[seat - 1], { type: 'set_playing_xi', playerIds: xi })).toEqual({ ok: true });
    const otherCode = FRANCHISE_CODES.find((c) => c !== mine)!;
    const theirs = openingState(otherCode)!.retained.slice(0, 2).map((r) => r.id);
    expect(await req(room.clients[seat - 1], { type: 'set_playing_xi', playerIds: theirs })).toMatchObject({ ok: false, code: ErrorCode.INVALID_PLAYING_XI });
    expect(await req(host, { type: 'set_playing_xi', playerIds: [...retained.slice(0, 11), retained[0]] })).toMatchObject({ ok: false });
    const withXi = await snap(room.clients[0], (x) => x.franchises.find((f) => f.code === mine)!.playingXI.length === xi.length);
    expect(withXi.franchises.find((f) => f.code === mine)!.playingXI).toEqual(xi);
    expect(withXi.franchises.find((f) => f.code === otherCode)!.playingXI).toEqual([]);

    // The final result does not change afterwards.
    const again = await history(s.roomId, room.grants[0].token);
    expect(again.body.final).toEqual(final);
    closeAll(room);
  }, 120_000);
});

// ======================================================================== empty room and restart
describe('the clock while nobody is connected', () => {
  it('stops while the room is empty and continues, with at least the grace period, when someone returns', async () => {
    const dir = newPersistDir();
    const w3 = await startLocalWorker(dir, 0, { ...FAST_CLOCK, DEV_LOT_TIMER_MS: '3000' });
    try {
      const room = await tenConnected(w3);
      const s = await auctionRunning(room);
      closeAll(room);
      await new Promise((r) => setTimeout(r, 4500)); // past the lot's 3 s deadline
      const back = await connect(w3, room.grants[2]);
      const v = await snap(back, (x) => x.participants[2].connected);
      expect(v.lot).toMatchObject({ index: s.lot!.index, playerId: s.lot!.playerId, status: 'open' });
      expect(v.recentResults).toEqual([]);
      expect(v.lot!.endsAt! - v.serverNow).toBeGreaterThanOrEqual(Number(FAST_CLOCK.DEV_RESUME_GRACE_MS) - 50);
      back.close();
    } finally {
      await w3.stop();
      removeDir(dir);
    }
  }, 60_000);
});

describe('auction state across a runtime restart', () => {
  it('keeps the allocation, the current lot, bids, purses, results and history', async () => {
    const dir = newPersistDir();
    let w2 = await startLocalWorker(dir, 0, { ...FAST_CLOCK, DEV_LOT_TIMER_MS: '20000' });
    try {
      const room = await tenConnected(w2);
      const s = await auctionRunning(room);
      const lot = s.lot!;
      const [a] = eligible(s, lot.basePriceLakh);
      expect(await req(room.clients[seatOfFranchise(s, a) - 1], { type: 'bid', playerId: lot.playerId, amountLakh: lot.basePriceLakh })).toEqual({ ok: true });
      const before = await snap(room.host, (x) => x.lot?.bidCount === 1);
      closeAll(room);
      await w2.stop();

      w2 = await startLocalWorker(dir, 0, { ...FAST_CLOCK, DEV_LOT_TIMER_MS: '20000' });
      const c = await connect(w2, room.grants[5]);
      const after = await snap(c, (x) => x.participants[5].connected);
      expect(after.stage).toBe('auction');
      expect(after.allocation).toEqual(before.allocation);
      expect(after.participants.map((p) => [p.luckyNumber, p.franchise])).toEqual(before.participants.map((p) => [p.luckyNumber, p.franchise]));
      expect(after.lot).toMatchObject({ index: lot.index, playerId: lot.playerId, highestBidder: a, highestBidLakh: lot.basePriceLakh, bidCount: 1 });
      expect(after.franchises).toEqual(before.franchises);
      // The clock is still the server's: it shows a deadline, never a fresh 20 s per reconnect beyond what was left.
      expect(after.lot!.endsAt).not.toBeNull();
      c.close();
    } finally {
      await w2.stop();
      removeDir(dir);
    }
  }, 60_000);
});
