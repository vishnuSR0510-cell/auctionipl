// Room state must survive a full restart of the runtime (all in-memory state is lost; only storage remains).
import { afterAll, describe, expect, it } from 'vitest';
import type { RoomSummary } from '../../shared/protocol';
import { api, connect, newPersistDir, removeDir, roomOf, startLocalWorker, type LocalWorker } from './harness';

const dir = newPersistDir();
let w: LocalWorker | undefined;
afterAll(async () => { await w?.stop(); removeDir(dir); });

describe('room persistence across a runtime restart', () => {
  it('keeps the room, seats, names, stage, host and tokens', async () => {
    w = await startLocalWorker(dir);
    const grants = await roomOf(w, 10);
    const [host, p2] = grants;
    const c = await connect(w, host);
    c.send({ type: 'start_selection' });
    const before = await c.snapshot((s) => s.stage === 'selecting');
    c.close();
    await w.stop();

    // Fresh runtime, same storage directory.
    w = await startLocalWorker(dir);
    const summary = await api<RoomSummary>(w, 'GET', `/api/rooms/${host.roomId}`);
    expect(summary.status).toBe(200);
    expect(summary.body).toMatchObject({ roomId: host.roomId, auctionName: 'Test Auction', stage: 'selecting', seatsTaken: 10 });

    // Old tokens still authenticate, to the same seats.
    const c2 = await connect(w, p2);
    expect(c2.messages.find((m) => m.type === 'welcome')).toMatchObject({ seat: 2, isOriginalHost: false });
    const after = await c2.snapshot();
    expect(after.participants.map((p) => p.name)).toEqual(before.participants.map((p) => p.name));
    expect(after.createdAt).toBe(before.createdAt);
    expect(after.originalHostSeat).toBe(1);
    // Nobody but seat 2 is connected after the restart, so seat 2 holds temporary host control.
    expect(after.participants.filter((p) => p.connected).map((p) => p.seat)).toEqual([2]);
    expect(after.hostSeat).toBe(2);
    expect(after.revision).toBeGreaterThan(before.revision);

    // The original host reconnects with the token issued before the restart and regains control.
    const c1 = await connect(w, host);
    expect(c1.messages.find((m) => m.type === 'welcome')).toMatchObject({ seat: 1, isOriginalHost: true });
    expect((await c2.snapshot((s) => s.participants[0].connected)).hostSeat).toBe(1);
    c1.close();
    c2.close();
  });
});
