// RoomConnection (the browser's WebSocket manager) against the real Worker + Durable Object.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/errors';
import type { SeatGrant } from '../../shared/protocol';
import { RoomApi } from '../../src/multiplayer/api';
import { backoffDelay, RoomConnection, roomSocketUrl, type ConnectionState } from '../../src/multiplayer/connection';
import { generateSessionToken } from '../../worker/crypto';
import { newPersistDir, removeDir, startLocalWorker, type LocalWorker } from '../../worker/test/harness';

let w: LocalWorker;
let api: RoomApi;
const open: RoomConnection[] = [];
beforeAll(async () => {
  w = await startLocalWorker(newPersistDir());
  api = new RoomApi({ baseUrl: w.url.origin });
});
afterAll(async () => {
  for (const c of open) c.stop();
  await w?.stop();
  if (w) removeDir(w.persistDir);
});

function conn(grant: SeatGrant, worker: LocalWorker = w, extra: Partial<ConstructorParameters<typeof RoomConnection>[0]> = {}): RoomConnection {
  const c = new RoomConnection({ url: roomSocketUrl(worker.url.origin, grant.roomId), token: grant.token, baseDelayMs: 100, maxDelayMs: 400, connectTimeoutMs: 1500, ...extra });
  open.push(c);
  return c;
}

function until(c: RoomConnection, pred: (s: ConnectionState) => boolean, timeoutMs = 8000): Promise<ConnectionState> {
  return new Promise((resolve, reject) => {
    if (pred(c.getState())) return resolve(c.getState());
    const t = setTimeout(() => { off(); reject(new Error(`timeout; state=${JSON.stringify({ ...c.getState(), snapshot: undefined })}`)); }, timeoutMs);
    const off = c.subscribe((s) => { if (pred(s)) { clearTimeout(t); off(); resolve(s); } });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function room(n: number): Promise<SeatGrant[]> {
  const host = await api.createRoom({ auctionName: 'Conn test', participantName: 'P1' });
  if (!host.ok) throw new Error(host.error.message);
  const grants = [host.value];
  for (let i = 2; i <= n; i++) {
    const j = await api.joinRoom(host.value.roomId, `P${i}`);
    if (!j.ok) throw new Error(j.error.message);
    grants.push(j.value);
  }
  return grants;
}

describe('connecting', () => {
  it('authenticates with the stored token and receives the server snapshot', async () => {
    const [host] = await room(1);
    const c = conn(host);
    expect(c.getState().phase).toBe('idle');
    c.start();
    expect(c.getState().phase).toBe('connecting');
    const s = await until(c, (x) => x.phase === 'connected' && x.snapshot !== null);
    expect(s.seat).toBe(1);
    expect(s.isOriginalHost).toBe(true);
    expect(s.snapshot).toMatchObject({ roomId: host.roomId, auctionName: 'Conn test', stage: 'waiting', capacity: 10, originalHostSeat: 1, hostSeat: 1 });
    expect(s.snapshot!.participants).toEqual([expect.objectContaining({ seat: 1, name: 'P1', connected: true, isOriginalHost: true })]);
    c.stop();
  });

  it('applies live snapshots and keeps revisions increasing', async () => {
    const [host] = await room(1);
    const c = conn(host);
    const revisions: number[] = [];
    c.subscribe((s) => { if (s.snapshot && revisions.at(-1) !== s.snapshot.revision) revisions.push(s.snapshot.revision); });
    c.start();
    await until(c, (x) => x.phase === 'connected');
    await api.joinRoom(host.roomId, 'P2');
    await api.joinRoom(host.roomId, 'P3');
    const s = await until(c, (x) => x.snapshot?.participants.length === 3);
    expect(s.snapshot!.participants.map((p) => p.name)).toEqual(['P1', 'P2', 'P3']);
    for (let i = 1; i < revisions.length; i++) expect(revisions[i]).toBeGreaterThan(revisions[i - 1]);
    c.stop();
  });

  it('start() is idempotent: one socket, one server connection', async () => {
    const [host, p2] = await room(2);
    const watcher = conn(p2);
    watcher.start();
    await until(watcher, (x) => x.phase === 'connected');
    const c = conn(host);
    c.start(); c.start(); c.start();
    await until(c, (x) => x.phase === 'connected');
    await sleep(300);
    c.start();
    expect(c.socketsOpened).toBe(1);
    expect(c.getState().phase).toBe('connected'); // not replaced by a twin
    const s = await until(watcher, (x) => x.snapshot?.participants[0].connected === true);
    expect(s.snapshot!.participants.filter((p) => p.connected)).toHaveLength(2);
    c.stop(); watcher.stop();
  });
});

describe('server errors', () => {
  it('a rejected request resolves with the server error code and message', async () => {
    const [host, p2] = await room(2);
    const h = conn(host); h.start();
    const g = conn(p2); g.start();
    await until(h, (x) => x.phase === 'connected');
    await until(g, (x) => x.phase === 'connected');
    const r1 = await h.request({ type: 'start_selection' });
    expect(r1).toEqual({ ok: false, error: { code: ErrorCode.NOT_ENOUGH_PARTICIPANTS, message: expect.stringContaining('Need exactly 10') } });
    const r2 = await g.request({ type: 'start_selection' });
    expect(r2.ok === false && r2.error.code).toBe(ErrorCode.NOT_ORIGINAL_HOST);
    expect(h.getState().phase).toBe('connected'); // errors do not drop the connection
    h.stop(); g.stop();
  });

  it('a request while not connected fails immediately', async () => {
    const [host] = await room(1);
    const c = conn(host);
    expect(await c.request({ type: 'ping' })).toEqual({ ok: false, error: { code: 'CONNECTION_LOST', message: expect.any(String) } });
  });

  it('an unknown token ends the session without retrying', async () => {
    const [host] = await room(1);
    const c = conn({ ...host, token: generateSessionToken() });
    c.start();
    const s = await until(c, (x) => x.phase === 'ended');
    expect(s.endReason).toBe('invalid-session');
    expect(s.lastError?.code).toBe(ErrorCode.INVALID_SESSION);
    await sleep(600); // longer than the max backoff used here
    expect(c.socketsOpened).toBe(1);
  });

  it('an outdated client ends with version-mismatch', async () => {
    const [host] = await room(1);
    const c = conn(host, w, { datasetVersion: 'ipl2027-282p-184r-00000000' });
    c.start();
    expect((await until(c, (x) => x.phase === 'ended')).endReason).toBe('version-mismatch');
  });

  it('a second tab with the same seat takes over; the first does not fight back until asked', async () => {
    const [host] = await room(1);
    const a = conn(host); a.start();
    await until(a, (x) => x.phase === 'connected');
    const b = conn(host); b.start();
    await until(b, (x) => x.phase === 'connected');
    expect((await until(a, (x) => x.phase === 'ended')).endReason).toBe('replaced');
    await sleep(600);
    expect(a.socketsOpened).toBe(1);
    expect(b.getState().phase).toBe('connected');
    a.retryNow(); // "Use this tab"
    await until(a, (x) => x.phase === 'connected');
    expect((await until(b, (x) => x.phase === 'ended')).endReason).toBe('replaced');
    a.stop();
  });
});

describe('disconnects, reconnection and cleanup', () => {
  it('reconnects with backoff after the server goes away, keeping the same seat and host role', async () => {
    const dir = newPersistDir();
    let local = await startLocalWorker(dir);
    const port = Number(local.url.port);
    const localApi = new RoomApi({ baseUrl: local.url.origin });
    const host = await localApi.createRoom({ auctionName: 'Outage', participantName: 'Host' });
    if (!host.ok) throw new Error();
    const c = conn(host.value, local);
    c.start();
    const before = await until(c, (x) => x.phase === 'connected' && x.snapshot !== null);

    await local.stop(); // network loss / server restart
    const lost = await until(c, (x) => x.phase === 'reconnecting');
    expect(lost.attempt).toBeGreaterThanOrEqual(1);
    expect(lost.retryAt).not.toBeNull();
    expect(lost.snapshot?.roomId).toBe(host.value.roomId); // last known state kept while offline
    // Kept retrying. (On Windows a refused connection to a closed local port takes ~2 s, so wait for it.)
    const retried = await until(c, (x) => x.attempt >= 2, 15000);
    expect(retried.phase).toBe('reconnecting');

    local = await startLocalWorker(dir, port);
    const after = await until(c, (x) => x.phase === 'connected', 20000);
    expect(after.seat).toBe(1);
    expect(after.isOriginalHost).toBe(true);
    expect(after.attempt).toBe(0);
    const snap = await until(c, (x) => (x.snapshot?.revision ?? 0) > before.snapshot!.revision);
    expect(snap.snapshot!.participants[0]).toMatchObject({ name: 'Host', connected: true });
    c.stop();
    await local.stop();
    removeDir(dir);
  }, 60_000);

  it('stop() closes the socket, others see the seat go offline, and nothing reconnects', async () => {
    const [host, p2] = await room(2);
    const watcher = conn(host); watcher.start();
    const c = conn(p2); c.start();
    await until(c, (x) => x.phase === 'connected');
    await until(watcher, (x) => x.snapshot?.participants[1]?.connected === true);
    c.stop();
    expect(c.getState().phase).toBe('stopped');
    await until(watcher, (x) => x.snapshot?.participants[1]?.connected === false);
    await sleep(600);
    expect(c.socketsOpened).toBe(1);
    expect(c.getState().phase).toBe('stopped');
    watcher.stop();
  });

  it('a new connection with the saved token after a "refresh" gets the same seat — no new participant', async () => {
    const [, p2] = await room(2);
    const first = conn(p2); first.start();
    await until(first, (x) => x.phase === 'connected');
    first.stop(); // page unload
    const second = conn(p2); second.start(); // page load with the token from storage
    const s = await until(second, (x) => x.phase === 'connected' && x.snapshot !== null);
    expect(s.seat).toBe(2);
    expect(s.isOriginalHost).toBe(false);
    expect(s.snapshot!.participants).toHaveLength(2);
    second.stop();
  });
});

describe('backoffDelay', () => {
  it('doubles from the base, caps at the maximum and applies ±25% jitter', () => {
    const mid = () => 0.5;
    expect([1, 2, 3, 4, 5, 6, 7].map((a) => backoffDelay(a, 1000, 30_000, mid))).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000]);
    expect(backoffDelay(1, 1000, 30_000, () => 0)).toBe(750);
    expect(backoffDelay(1, 1000, 30_000, () => 0.9999)).toBe(1250);
  });

  it('builds ws:// and wss:// room URLs', () => {
    expect(roomSocketUrl('http://localhost:5173', 'K7MPQ2HXRA')).toBe('ws://localhost:5173/api/rooms/K7MPQ2HXRA/ws');
    expect(roomSocketUrl('https://example.test', 'K7MPQ2HXRA')).toBe('wss://example.test/api/rooms/K7MPQ2HXRA/ws');
  });
});
