// Manual 10-participant check against a running local Worker.
//
//   npm run sim:ten
//       Creates a room, joins 9 more participants, opens 10 WebSockets, checks seats / count / host identity,
//       confirms non-hosts are refused, and has the host start selection. Prints PASS/FAIL per check.
//
//   SIM_ROOM=<ROOM ID> npm run sim:ten          (PowerShell: $env:SIM_ROOM="<ROOM ID>"; npm run sim:ten)
//       Fills a room YOU created in the browser with the other 9 participants and keeps them connected
//       (default 10 minutes, SIM_HOLD_SECONDS to change) so you can watch the lobby fill and press Start.
//
//   SIM_ORIGIN=http://127.0.0.1:8787 is the default Worker address.
import { afterAll, expect, it } from 'vitest';
import { runTenParticipants, type TenParticipantReport } from '../../src/multiplayer/tenParticipants';

const origin = process.env.SIM_ORIGIN ?? 'http://127.0.0.1:8787';
const roomId = process.env.SIM_ROOM?.trim().toUpperCase() || undefined;
const holdSeconds = Number(process.env.SIM_HOLD_SECONDS ?? (roomId ? 600 : 0));
let report: TenParticipantReport | undefined;

afterAll(() => report?.connections.forEach((c) => c.stop()));

it(roomId ? `fill room ${roomId} with test participants` : 'ten participants in a new room', async () => {
  const log = (m: string) => process.stdout.write(`${m}\n`);
  log(`\nWorker: ${origin}${roomId ? ` · filling room ${roomId}` : ''}`);
  try {
    report = await runTenParticipants({ origin, roomId, startSelection: !roomId, log });
  } catch (e) {
    throw new Error(`${e instanceof Error ? e.message : String(e)}\nIs the Worker running? Start it with: npm run dev:worker`);
  }
  log(`\n${report.ok ? 'ALL CHECKS PASSED' : 'SOME CHECKS FAILED'} — room ${report.roomId}`);
  if (holdSeconds > 0) {
    log(`Keeping ${report.connections.length} test participants connected for ${holdSeconds}s (Ctrl+C to stop)…`);
    await new Promise((r) => setTimeout(r, holdSeconds * 1000));
  }
  expect(report.checks.filter((c) => !c.ok)).toEqual([]);
});
