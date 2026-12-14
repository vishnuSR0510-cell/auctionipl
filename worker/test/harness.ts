// Test harness: runs the real Worker + Durable Object in Cloudflare's local runtime (workerd, via Wrangler).
// No Cloudflare account or credentials are used. Each harness persists to its own temporary directory,
// separate from `wrangler dev` data (.wrangler/) and deleted afterwards.

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unstable_startWorker } from 'wrangler';
import { DATASET_VERSION } from '../../shared/datasetVersion';
import { PROTOCOL_VERSION, type RoomSnapshot, type SeatGrant, type ServerMessage } from '../../shared/protocol';

process.env.WRANGLER_SEND_METRICS = 'false';

export interface LocalWorker {
  url: URL;
  persistDir: string;
  stop(): Promise<void>;
}

export const newPersistDir = () => mkdtempSync(join(tmpdir(), 'ipl-auction-test-'));
export const removeDir = (dir: string) => rmSync(dir, { recursive: true, force: true });

/** Short auction clock for tests (the room reads these test-only DEV_* variables; production uses 20 s lots). */
export const FAST_CLOCK = { DEV_LOT_TIMER_MS: '600', DEV_RESULT_PAUSE_MS: '150', DEV_RESUME_GRACE_MS: '400' } as const;

/**
 * Every test request comes from 127.0.0.1, so all tests would share one per-IP budget. Test Workers therefore get
 * the same rate-limit bindings with a very high limit, unless a test asks for the real ones (`realLimits`).
 */
const TEST_LIMITS = {
  CREATE_LIMITER: { type: 'ratelimit' as const, namespace_id: '2027001', simple: { limit: 100_000, period: 60 as const } },
  ROOM_LIMITER: { type: 'ratelimit' as const, namespace_id: '2027002', simple: { limit: 100_000, period: 60 as const } },
};

/**
 * `port` 0 picks a free port; pass a previous worker's port to restart on the same address (reconnection tests).
 * `vars` become plain-text environment variables of this local Worker only.
 * `realLimits` keeps the HTTP rate limits from wrangler.jsonc (for the rate-limit test).
 */
export async function startLocalWorker(persistDir: string, port = 0, vars: Record<string, string> = {}, realLimits = false): Promise<LocalWorker> {
  // wrangler.jsonc serves the built website from dist/ (Workers Static Assets); Wrangler refuses to start if the
  // folder is missing, as on a fresh checkout before `npm run build`. The API tests do not need the website.
  mkdirSync('dist', { recursive: true });
  const worker = await unstable_startWorker({
    config: 'wrangler.jsonc',
    bindings: {
      ...(realLimits ? {} : TEST_LIMITS),
      ...Object.fromEntries(Object.entries(vars).map(([k, value]) => [k, { type: 'plain_text' as const, value }])),
    },
    dev: {
      server: { hostname: '127.0.0.1', port },
      inspector: false,
      persist: persistDir,
      logLevel: 'none',
      watch: false,
      liveReload: false,
    },
  });
  await worker.ready;
  return { url: await worker.url, persistDir, stop: () => worker.dispose() };
}

// ------------------------------------------------------------------ HTTP

export interface ApiResponse<T = unknown> { status: number; body: T }

export async function api<T = unknown>(w: LocalWorker, method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<ApiResponse<T>> {
  const init: RequestInit = { method, headers: { ...headers } };
  if (body !== undefined) {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
    (init.headers as Record<string, string>)['Content-Type'] ??= 'application/json';
  }
  const res = await fetch(new URL(path, w.url), init);
  const text = await res.text();
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, body: parsed as T };
}

export async function createRoom(w: LocalWorker, participantName = 'Host', auctionName = 'Test Auction'): Promise<SeatGrant> {
  const r = await api<SeatGrant>(w, 'POST', '/api/rooms', { auctionName, participantName });
  if (r.status !== 201) throw new Error(`create failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

export async function joinRoom(w: LocalWorker, roomId: string, participantName: string): Promise<SeatGrant> {
  const r = await api<SeatGrant>(w, 'POST', `/api/rooms/${roomId}/join`, { participantName });
  if (r.status !== 201) throw new Error(`join failed: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

/** A room with `n` seated participants; grants[0] is the original host. */
export async function roomOf(w: LocalWorker, n: number): Promise<SeatGrant[]> {
  const host = await createRoom(w, 'P1');
  const grants = [host];
  for (let i = 2; i <= n; i++) grants.push(await joinRoom(w, host.roomId, `P${i}`));
  return grants;
}

// ------------------------------------------------------------------ WebSocket client

export class TestClient {
  readonly messages: ServerMessage[] = [];
  private consumed = 0;
  private waiters: (() => void)[] = [];
  readonly opened: Promise<void>;
  readonly closed: Promise<{ code: number; reason: string }>;

  constructor(readonly ws: WebSocket) {
    this.opened = new Promise((res, rej) => {
      ws.addEventListener('open', () => res(), { once: true });
      ws.addEventListener('error', () => rej(new Error('WebSocket failed to open')), { once: true });
    });
    this.closed = new Promise((res) => ws.addEventListener('close', (e) => res({ code: e.code, reason: e.reason }), { once: true }));
    ws.addEventListener('message', (e) => {
      this.messages.push(JSON.parse(String(e.data)) as ServerMessage);
      for (const w of this.waiters.splice(0)) w();
    });
  }

  send(m: unknown): void {
    this.ws.send(typeof m === 'string' ? m : JSON.stringify(m));
  }

  hello(token: string, over: Record<string, unknown> = {}): void {
    this.send({ type: 'hello', token, protocolVersion: PROTOCOL_VERSION, datasetVersion: DATASET_VERSION, ...over });
  }

  /** Next not-yet-consumed message matching `pred` (earlier non-matching messages are skipped). */
  async next<T extends ServerMessage = ServerMessage>(pred: (m: ServerMessage) => boolean = () => true, timeoutMs = 5000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      for (let i = this.consumed; i < this.messages.length; i++) {
        if (pred(this.messages[i])) {
          this.consumed = i + 1;
          return this.messages[i] as T;
        }
      }
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`Timed out waiting for message; received: ${JSON.stringify(this.messages.slice(this.consumed)).slice(0, 600)}`);
      await new Promise<void>((res) => {
        const t = setTimeout(res, left);
        this.waiters.push(() => { clearTimeout(t); res(); });
      });
    }
  }

  /** Next snapshot satisfying `pred`. */
  async snapshot(pred: (s: RoomSnapshot) => boolean = () => true, timeoutMs = 5000): Promise<RoomSnapshot> {
    const m = await this.next<Extract<ServerMessage, { type: 'snapshot' }>>((x) => x.type === 'snapshot' && pred(x.snapshot), timeoutMs);
    return m.snapshot;
  }

  async error(timeoutMs = 5000): Promise<Extract<ServerMessage, { type: 'error' }>> {
    return this.next((m) => m.type === 'error', timeoutMs);
  }

  close(): void {
    this.ws.close(1000, 'test done');
  }
}

export async function openSocket(w: LocalWorker, roomId: string): Promise<TestClient> {
  const url = new URL(`/api/rooms/${roomId}/ws`, w.url);
  url.protocol = 'ws:';
  const c = new TestClient(new WebSocket(url));
  await c.opened;
  return c;
}

/** Open a socket and authenticate; resolves after the welcome message. */
export async function connect(w: LocalWorker, grant: SeatGrant): Promise<TestClient> {
  const c = await openSocket(w, grant.roomId);
  c.hello(grant.token);
  await c.next((m) => m.type === 'welcome');
  return c;
}
