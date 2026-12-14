// Ten real participants in one room: the app's own client code (RoomApi + RoomConnection) against the real Worker.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runTenParticipants, type TenParticipantReport } from '../../src/multiplayer/tenParticipants';
import { newPersistDir, removeDir, startLocalWorker, type LocalWorker } from '../../worker/test/harness';

let w: LocalWorker;
let report: TenParticipantReport | undefined;
beforeAll(async () => { w = await startLocalWorker(newPersistDir()); });
afterAll(async () => {
  report?.connections.forEach((c) => c.stop());
  await w?.stop();
  if (w) removeDir(w.persistDir);
});

describe('ten participants in one room', () => {
  it('create + 9 joins, 10 sockets, 10/10 seats, host identity, host-only start', async () => {
    const lines: string[] = [];
    report = await runTenParticipants({ origin: w.url.origin, log: (m) => lines.push(m) });
    expect(report.checks.filter((c) => !c.ok)).toEqual([]);
    expect(report.checks.map((c) => c.name)).toEqual([
      '11th participant is rejected',
      '10 WebSocket connections authenticated',
      'each connection got its own seat',
      'all ten seats appear',
      'participant count is 10/10',
      'original host is seat 1 and holds host control',
      '9 non-host participants cannot start selection',
      'original host can start selection',
      'every participant sees the room move to selection',
    ]);
    expect(report.grants.map((g) => g.seat)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(report.grants.map((g) => g.token)).size).toBe(10);
  }, 60_000);
});
