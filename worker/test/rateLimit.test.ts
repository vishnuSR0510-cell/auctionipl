// Stage 8: per-IP HTTP rate limits, with the real limits from wrangler.jsonc (create 10/min, room reads and joins
// 60/min). Every request here comes from the same local address, so they share one budget, like one abusive client.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/errors';
import type { SeatGrant } from '../../shared/protocol';
import { api, connect, newPersistDir, removeDir, startLocalWorker, type LocalWorker } from './harness';

let w: LocalWorker;
beforeAll(async () => { w = await startLocalWorker(newPersistDir(), 0, {}, true); });
afterAll(async () => {
  await w?.stop();
  if (w) removeDir(w.persistDir);
});

describe('HTTP rate limits (real limits)', () => {
  it('allows 10 room creations a minute from one client, then answers 429 RATE_LIMITED', async () => {
    const statuses: number[] = [];
    let first: SeatGrant | null = null;
    for (let i = 0; i < 12; i++) {
      const r = await api<SeatGrant & { error?: { code: string } }>(w, 'POST', '/api/rooms', { auctionName: `Room ${i}`, participantName: 'Host' });
      statuses.push(r.status);
      if (r.status === 201 && !first) first = r.body;
      if (r.status === 429) expect(r.body.error?.code).toBe(ErrorCode.RATE_LIMITED);
    }
    expect(statuses.slice(0, 10)).toEqual(Array(10).fill(201));
    expect(statuses.slice(10)).toEqual([429, 429]);

    // Room reads and joins have their own, larger budget; once it is spent they are refused too…
    const reads: number[] = [];
    for (let i = 0; i < 62; i++) reads.push((await api(w, 'GET', `/api/rooms/${first!.roomId}`)).status);
    expect(reads.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(reads.slice(60)).toEqual([429, 429]);
    const join = await api<{ error: { code: string } }>(w, 'POST', `/api/rooms/${first!.roomId}/join`, { participantName: 'Late' });
    expect(join.status).toBe(429);
    expect(join.body.error.code).toBe(ErrorCode.RATE_LIMITED);

    // …but people already in a room are never cut off: their live connection does not use the HTTP budget.
    const host = await connect(w, first!);
    expect(host.messages.some((m) => m.type === 'welcome')).toBe(true);
    host.close();
  }, 60_000);
});
