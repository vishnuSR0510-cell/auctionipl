// Development-only demo participants: one real host (RoomApi + RoomConnection, as the browser uses) plus the nine
// demo participants, against the real Worker + Durable Object. Nothing here touches server internals.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/errors';
import type { RoomSnapshot } from '../../shared/protocol';
import { RoomApi } from '../../src/multiplayer/api';
import { RoomConnection, roomSocketUrl, type ConnectionState } from '../../src/multiplayer/connection';
import { DEMO_NAMES, DemoParticipants, isLocalDevHost } from '../../src/multiplayer/demoParticipants';
import { waitFor } from '../../src/multiplayer/tenParticipants';
import { FAST_CLOCK, newPersistDir, removeDir, startLocalWorker, type LocalWorker } from '../../worker/test/harness';

let w: LocalWorker;
let host: RoomConnection | undefined;
let demo: DemoParticipants | undefined;
beforeAll(async () => { w = await startLocalWorker(newPersistDir(), 0, { ...FAST_CLOCK, DEV_LOT_TIMER_MS: '3000' }); });
afterAll(async () => {
  demo?.stop();
  host?.stop();
  await w?.stop();
  if (w) removeDir(w.persistDir);
});

class MemoryStore {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const hostSees = (pred: (s: RoomSnapshot) => boolean, timeout = 15_000) =>
  waitFor(host!, (st: ConnectionState) => !!st.snapshot && pred(st.snapshot), timeout).then((st) => st.snapshot!);

describe('demo participants (local development only)', () => {
  it('only counts this machine as a local development host', () => {
    expect(['localhost', '127.0.0.1', '[::1]'].every(isLocalDevHost)).toBe(true);
    expect(['example.com', '192.168.1.20', 'auction.workers.dev', 'localhost.evil.com'].some(isLocalDevHost)).toBe(false);
  });

  it('real host + nine demos: ten authenticated seats, host keeps seat 1, numbers 2-10, real allocation, opt-in bids', async () => {
    const api = new RoomApi({ baseUrl: w.url.origin });
    const created = await api.createRoom({ auctionName: 'Demo check', participantName: 'Vishnu' });
    if (!created.ok) throw new Error(created.error.message);
    const { roomId } = created.value;
    host = new RoomConnection({ url: roomSocketUrl(w.url.origin, roomId), token: created.value.token });
    host.start();
    await waitFor(host, (s) => s.phase === 'connected', 10_000);

    const store = new MemoryStore();
    demo = new DemoParticipants({ roomId, api, origin: w.url.origin, storage: store, pickGapMs: 0, tickMs: 150 });
    await demo.add(9);
    expect(demo.status().error).toBeNull();

    // Ten authenticated connections, unique seats and names; the host is seat 1 and the original host.
    let s = await hostSees((x) => x.participants.length === 10 && x.participants.every((p) => p.connected));
    expect(demo.status().participants.every((p) => p.state.phase === 'connected' && p.state.seat === p.seat)).toBe(true);
    expect(s.participants.map((p) => p.seat)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(s.participants.map((p) => p.name)).toEqual(['Vishnu', ...DEMO_NAMES]);
    expect(new Set(s.participants.map((p) => p.name)).size).toBe(10);
    expect(s.originalHostSeat).toBe(1);
    expect(s.hostSeat).toBe(1);
    expect(host.getState().seat).toBe(1);

    // An 11th participant is still refused, and asking for more demos changes nothing.
    const eleventh = await api.joinRoom(roomId, 'Eleventh');
    expect(!eleventh.ok && eleventh.error.code).toBe(ErrorCode.ROOM_FULL);
    await demo.add(1); // every demo name is already seated: nothing more is joined
    expect(demo.status().participants).toHaveLength(9);
    expect((await api.getRoom(roomId)).ok && (await api.getRoom(roomId))).toMatchObject({ value: { seatsTaken: 10 } });

    // Demo tokens are kept only under the separate development key, never in the host's seat storage.
    const saved = JSON.parse(store.getItem(`ipl27.dev.demo.${roomId}`)!) as { seat: number; name: string }[];
    expect(saved.map((x) => x.seat)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(store.getItem(`ipl27.mp.session.${roomId}`)).toBeNull();

    // The host starts selection and picks 1; the demos pick 2-10 by themselves.
    expect(await host.request({ type: 'start_selection' })).toEqual({ ok: true });
    s = await hostSees((x) => x.stage === 'selecting' && x.participants.filter((p) => p.luckyNumber !== null).length === 9, 20_000);
    expect(s.participants.find((p) => p.seat === 1)!.luckyNumber).toBeNull(); // number 1 was left for the host
    expect(await host.request({ type: 'select_number', number: 1 })).toEqual({ ok: true });
    s = await hostSees((x) => x.stage === 'allocated');
    expect(s.participants.map((p) => p.luckyNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    // The real allocation: ten different franchises, each one the franchise behind that participant's number.
    expect(new Set(s.allocation).size).toBe(10);
    for (const p of s.participants) expect(p.franchise).toBe(s.allocation![p.luckyNumber! - 1]);

    // Auction: demos do not bid until bidding is switched on.
    expect(await host.request({ type: 'start_auction' })).toEqual({ ok: true });
    s = await hostSees((x) => x.stage === 'auction' && x.lot?.status === 'open');
    await new Promise((r) => setTimeout(r, 1000));
    expect(host.getState().snapshot!.lot!.bidCount).toBe(0);
    expect(demo.status().bidsPlaced).toBe(0);

    demo.setAutoBid(true);
    const withBids = await hostSees((x) => (x.lot?.bidCount ?? 0) > 0 || x.recentResults.some((r) => r.outcome === 'sold'), 30_000);
    for (let i = 0; i < 50 && demo.status().bidsPlaced === 0; i++) await new Promise((r) => setTimeout(r, 100)); // the ack may trail the broadcast
    expect(demo.status().bidsPlaced).toBeGreaterThan(0);
    // Every demo bid is on the record as an ordinary bid by that demo's own franchise.
    const demoFranchises = new Set(withBids.participants.filter((p) => p.seat !== 1).map((p) => p.franchise));
    for (const b of withBids.lot?.bids ?? []) expect(demoFranchises.has(b.franchise)).toBe(true);

    demo.setAutoBid(false);
    const placed = demo.status().bidsPlaced;
    await new Promise((r) => setTimeout(r, 1500));
    expect(demo.status().bidsPlaced).toBeLessThanOrEqual(placed + 1); // at most one request was already in flight

    // The host's browser seat is unaffected throughout.
    expect(host.getState().phase).toBe('connected');
    expect(host.getState().seat).toBe(1);
  }, 120_000);
});
