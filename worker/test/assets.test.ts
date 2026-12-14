// One Worker serves both the built website (dist/, Workers Static Assets) and the auction API under /api/*, so the
// page and the API share one origin (the WebSocket same-origin check needs that).
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPersistDir, removeDir, startLocalWorker, type LocalWorker } from './harness';

let w: LocalWorker;
beforeAll(async () => { w = await startLocalWorker(newPersistDir()); });
afterAll(async () => { await w?.stop(); if (w) removeDir(w.persistDir); });

describe('website and API on one Worker', () => {
  it('serves the built page at / (when dist/ has been built)', async () => {
    const res = await fetch(new URL('/', w.url));
    const built = existsSync('dist/index.html');
    if (built) {
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('text/html');
      expect(await res.text()).toBe(readFileSync('dist/index.html', 'utf8'));
    } else {
      // Fresh checkout before `npm run build`: no page to serve, and the Worker does not answer for it either.
      expect(res.status).toBe(404);
      await res.body?.cancel();
    }
  });

  it('still sends /api/* to the auction Worker', async () => {
    const res = await fetch(new URL('/api/rooms/K7MPQ2HXRA', w.url));
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toMatchObject({ error: { code: expect.any(String) } });
  });
});
