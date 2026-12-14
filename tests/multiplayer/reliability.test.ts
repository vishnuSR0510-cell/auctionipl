// Stage 8 reliability and performance checks with ten real clients (the app's RoomConnection) against the real
// Worker + Durable Object in the local runtime:
// - a bidding storm from all ten clients at once keeps one consistent, strictly increasing price;
// - the Worker restarting in the middle of a lot: every client reconnects by itself and the lot, bids and purses
//   are exactly as before, and the auction carries on;
// - round-trip time of an accepted bid and of the broadcast to all ten, and the snapshot size (reported, with
//   loose upper bounds so a slow machine does not fail the suite).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { catalogPlayer, type FranchiseCode } from '../../shared/catalog';
import type { RoomSnapshot } from '../../shared/protocol';
import { checkTeamCanBuy } from '../../shared/rules';
import { RoomConnection, roomSocketUrl, type ConnectionState } from '../../src/multiplayer/connection';
import { runTenParticipants, waitFor } from '../../src/multiplayer/tenParticipants';
import { newPersistDir, removeDir, startLocalWorker, type LocalWorker } from '../../worker/test/harness';

// A 4 s lot: long enough that the storm and the restart happen inside one lot, short enough to finish quickly.
const CLOCK = { DEV_LOT_TIMER_MS: '4000', DEV_RESULT_PAUSE_MS: '200', DEV_RESUME_GRACE_MS: '1500' };
const FAST_RECONNECT = { baseDelayMs: 100, maxDelayMs: 500, connectTimeoutMs: 3000, requestTimeoutMs: 5000 };

let persistDir: string;
let w: LocalWorker;
let conns: RoomConnection[] = [];
beforeAll(async () => {
  persistDir = newPersistDir();
  w = await startLocalWorker(persistDir, 0, CLOCK);
});
afterAll(async () => {
  conns.forEach((c) => c.stop());
  await w?.stop();
  removeDir(persistDir);
});

const snapOf = (c: RoomConnection) => c.getState().snapshot!;
const seatOf = (c: RoomConnection) => c.getState().seat!;
const all = (pred: (s: RoomSnapshot) => boolean, timeout = 15_000) =>
  Promise.all(conns.map((c) => waitFor(c, (st: ConnectionState) => st.phase === 'connected' && !!st.snapshot && pred(st.snapshot), timeout)));
const franchiseOf = (s: RoomSnapshot, seat: number) => s.participants.find((p) => p.seat === seat)!.franchise!;
const canBid = (s: RoomSnapshot, code: FranchiseCode) => {
  const lot = s.lot!;
  const team = s.franchises.find((f) => f.code === code)!;
  return lot.highestBidder !== code && checkTeamCanBuy(team, catalogPlayer(lot.playerId)?.isOverseas ?? false, lot.nextBidLakh).ok;
};

/** Ten clients in a room with the auction running; the clients reconnect quickly (test settings). */
async function auctionWithTen(): Promise<string> {
  const lobby = await runTenParticipants({ origin: w.url.origin, startSelection: true });
  expect(lobby.ok).toBe(true);
  lobby.connections.forEach((c) => c.stop());
  conns = lobby.grants.map((g) => new RoomConnection({ url: roomSocketUrl(w.url.origin, lobby.roomId), token: g.token, ...FAST_RECONNECT }));
  conns.forEach((c) => c.start());
  await all((s) => s.stage === 'selecting' && s.participants.every((p) => p.connected));
  const picks = await Promise.all(conns.map((c) => c.request({ type: 'select_number', number: seatOf(c) })));
  expect(picks.every((r) => r.ok)).toBe(true);
  await all((s) => s.stage === 'allocated');
  expect(await conns[0].request({ type: 'start_auction' })).toEqual({ ok: true });
  await all((s) => s.stage === 'auction' && s.lot?.status === 'open');
  return lobby.roomId;
}

describe('reliability with ten clients', () => {
  it('a bidding storm from all ten keeps one strictly increasing price that everyone agrees on', async () => {
    await auctionWithTen();
    const lot = snapOf(conns[0]).lot!;
    let accepted = 0;
    let rejected = 0;
    // Five rounds: in each, every client that may bid sends the amount it currently sees, all at the same moment.
    for (let round = 0; round < 5; round++) {
      const s = snapOf(conns[0]);
      if (s.lot?.playerId !== lot.playerId || s.lot.status !== 'open') break;
      const results = await Promise.all(conns.map((c) => {
        const mine = snapOf(c);
        const code = franchiseOf(mine, seatOf(c));
        if (!mine.lot || mine.lot.playerId !== lot.playerId || !canBid(mine, code)) return null;
        return c.request({ type: 'bid', playerId: lot.playerId, amountLakh: mine.lot.nextBidLakh });
      }));
      const ok = results.filter((r) => r?.ok).length;
      accepted += ok;
      rejected += results.filter((r) => r && !r.ok).length;
      if (ok === 0) break;
      await all((x) => x.revision >= s.revision + ok);
    }
    expect(accepted).toBeGreaterThanOrEqual(5);
    expect(rejected).toBeGreaterThan(0); // same-amount bids lost the race and were refused, not double-counted

    const views = await all((x) => x.lot?.playerId === lot.playerId && x.lot.bidCount === accepted, 10_000);
    const bids = views[0].snapshot!.lot!.bids;
    for (let i = 1; i < bids.length; i++) expect(bids[i].amountLakh).toBeGreaterThan(bids[i - 1].amountLakh);
    expect(new Set(views.map((v) => JSON.stringify(v.snapshot!.lot)).values()).size).toBe(1);
  }, 90_000);

  it('survives a Worker restart mid-lot: every client reconnects and the lot, bids and purses are unchanged', async () => {
    // Use whatever lot is open now (continuing the room from the previous test would be fine too; start fresh).
    conns.forEach((c) => c.stop());
    const roomId = await auctionWithTen();
    let s = snapOf(conns[0]);
    const bidderSeat = conns.map(seatOf).find((seat) => canBid(s, franchiseOf(s, seat)))!;
    expect(await conns[bidderSeat - 1].request({ type: 'bid', playerId: s.lot!.playerId, amountLakh: s.lot!.nextBidLakh })).toEqual({ ok: true });
    s = (await all((x) => x.lot?.bidCount === 1))[0].snapshot!;
    const before = { lot: s.lot!.playerId, bids: JSON.stringify(s.lot!.bids), franchises: JSON.stringify(s.franchises), allocation: JSON.stringify(s.allocation) };

    const port = Number(w.url.port);
    await w.stop(); // the clients notice the dropped sockets on their own and keep retrying
    w = await startLocalWorker(persistDir, port, CLOCK);

    const after = await all((x) => x.stage === 'auction' && x.participants.every((p) => p.connected), 30_000);
    for (const v of after) {
      const x = v.snapshot!;
      expect(x.roomId).toBe(roomId);
      expect(JSON.stringify(x.allocation)).toBe(before.allocation);
      // The same lot is still on the block with the same bid and nothing else changed, or (if its clock ran out
      // after everyone was back) it was sold to that bidder; it is never lost or reset.
      if (x.lot?.playerId === before.lot) {
        expect(JSON.stringify(x.lot.bids)).toBe(before.bids);
        expect(JSON.stringify(x.franchises)).toBe(before.franchises);
      } else {
        expect(x.recentResults.find((r) => r.playerId === before.lot)).toMatchObject({ outcome: 'sold', franchise: franchiseOf(x, bidderSeat) });
      }
    }
    // And the auction continues: the lot closes on the server clock and the next player opens for everyone.
    await all((x) => x.recentResults.some((r) => r.playerId === before.lot), 20_000);
    await all((x) => x.lot?.status === 'open' && x.lot.playerId !== before.lot, 20_000);
  }, 120_000);

  it('performance: bid round trip, broadcast to all ten, snapshot size', async () => {
    const samples: number[] = [];
    const fanout: number[] = [];
    for (let i = 0; i < 20; i++) {
      const s = (await all((x) => x.lot?.status === 'open', 20_000))[0].snapshot!;
      const seat = conns.map(seatOf).find((x) => canBid(s, franchiseOf(s, x)));
      if (!seat) { await conns[0].request({ type: 'advance', playerId: s.lot!.playerId }); continue; }
      const t0 = performance.now();
      const r = await conns[seat - 1].request({ type: 'bid', playerId: s.lot!.playerId, amountLakh: s.lot!.nextBidLakh });
      const t1 = performance.now();
      if (!r.ok) continue;
      await all((x) => x.revision > s.revision, 5000);
      fanout.push(performance.now() - t0);
      samples.push(t1 - t0);
    }
    const p = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
    const size = JSON.stringify({ type: 'snapshot', snapshot: snapOf(conns[0]) }).length;
    console.info(`[perf] accepted bids: ${samples.length}; ack p50 ${p(samples, 0.5).toFixed(1)} ms, p95 ${p(samples, 0.95).toFixed(1)} ms; ` +
      `all ten updated p50 ${p(fanout, 0.5).toFixed(1)} ms, p95 ${p(fanout, 0.95).toFixed(1)} ms; snapshot ${(size / 1024).toFixed(1)} KiB`);
    expect(samples.length).toBeGreaterThanOrEqual(10);
    expect(p(samples, 0.95)).toBeLessThan(1000);
    expect(p(fanout, 0.95)).toBeLessThan(2000);
    expect(size).toBeLessThan(64 * 1024);
  }, 120_000);
});
