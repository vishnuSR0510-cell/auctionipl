// Stage 8: the complete journey with ten real participants, from an empty room to the immutable final result,
// through the app's own client code (RoomApi + RoomConnection) against the real Worker + Durable Object.
// The Worker runs with the short test clock (FAST_CLOCK); production uses 20 s lots.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runFullJourney, type FullJourneyReport } from '../../src/multiplayer/fullJourney';
import { FAST_CLOCK, newPersistDir, removeDir, startLocalWorker, type LocalWorker } from '../../worker/test/harness';

let w: LocalWorker;
let report: FullJourneyReport | undefined;
beforeAll(async () => { w = await startLocalWorker(newPersistDir(), 0, FAST_CLOCK); });
afterAll(async () => {
  report?.connections.forEach((c) => c.stop());
  await w?.stop();
  if (w) removeDir(w.persistDir);
});

describe('full ten-participant journey', () => {
  it('lobby → lucky numbers → allocation → 282-player auction → results, history and Playing XI', async () => {
    const lines: string[] = [];
    report = await runFullJourney({ origin: w.url.origin, log: (m) => lines.push(m) });
    expect(report.checks.filter((c) => !c.ok), lines.join('\n')).toEqual([]);
    // Every numbered step 7-20 ran (steps 1-6 are the lobby checks before them).
    const steps = new Set(report.checks.map((c) => /^(\d+)\./.exec(c.name)?.[1]).filter(Boolean));
    expect([...steps].map(Number).sort((a, b) => a - b)).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(report.checks.length).toBeGreaterThanOrEqual(35);
    expect(report.sold).toBeGreaterThanOrEqual(10);
  }, 240_000);
});
