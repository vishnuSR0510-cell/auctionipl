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
//   SIM_FULL=1 npm run sim:ten
//       Plays a complete auction (steps 1-20: lucky numbers, allocation, bidding, all 282 players, results,
//       history, Playing XI). Needs a Worker with the short test clock, for example:
//       npx wrangler dev --local --var DEV_LOT_TIMER_MS:600 --var DEV_RESULT_PAUSE_MS:150 --var DEV_RESUME_GRACE_MS:400
//
//   SIM_ORIGIN=http://127.0.0.1:8787 is the default Worker address.
import { afterAll, expect, it } from 'vitest';
import { runFullJourney } from '../../src/multiplayer/fullJourney';
import { runTenParticipants, type TenParticipantReport } from '../../src/multiplayer/tenParticipants';

const origin = process.env.SIM_ORIGIN ?? 'http://127.0.0.1:8787';
const roomId = process.env.SIM_ROOM?.trim().toUpperCase() || undefined;
const holdSeconds = Number(process.env.SIM_HOLD_SECONDS ?? (roomId ? 600 : 0));
const full = process.env.SIM_FULL === '1';
let report: Pick<TenParticipantReport, 'connections' | 'checks' | 'ok' | 'roomId'> | undefined;

afterAll(() => report?.connections.forEach((c) => c.stop()));

it(full ? 'ten participants play a complete auction (steps 1-20)' : roomId ? `fill room ${roomId} with test participants` : 'ten participants in a new room', async () => {
  const log = (m: string) => process.stdout.write(`${m}\n`);
  log(`\nWorker: ${origin}${roomId ? ` · filling room ${roomId}` : ''}`);
  try {
    report = full ? await runFullJourney({ origin, log }) : await runTenParticipants({ origin, roomId, startSelection: !roomId, log });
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
