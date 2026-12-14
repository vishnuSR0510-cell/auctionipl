// One live WebSocket to a room, kept alive across network blips. Framework-free so it can be tested against the
// real local Worker and reused by the 10-participant harness; React uses it through useRoomConnection().
//
// Guarantees:
// - At most one socket per RoomConnection. start() is idempotent; every socket has a generation number and events
//   from an old socket are ignored.
// - Server snapshots are the only source of room state. Stale snapshots (lower revision) are dropped.
// - Seat and host status come from the server's welcome/snapshot, never from what this browser stored.
// - Network failures retry with capped exponential backoff + jitter, forever, without touching the stored token.
// - Terminal server decisions (unknown token, opened in another tab, outdated client, room gone) stop retrying.

import type { ErrorCode } from '../../shared/errors';
import { DATASET_VERSION } from '../../shared/datasetVersion';
import {
  parseServerMessage, PROTOCOL_VERSION, type ClientMessage, type RoomSnapshot, type ServerMessage,
} from '../../shared/protocol';

/** Close codes sent by worker/room.ts. */
export const SERVER_CLOSE = { POLICY: 1008, UNAUTHENTICATED: 4401, REPLACED: 4409, VERSION_MISMATCH: 4426, ROOM_GONE: 4404 } as const;
const HEARTBEAT_TIMEOUT_CLOSE = 4000;

export type ConnectionPhase =
  | 'idle' // created, not started
  | 'connecting' // first connection attempt in progress
  | 'connected' // authenticated (welcome received)
  | 'reconnecting' // lost the connection; waiting to retry or retrying
  | 'ended' // the server ended this session for good (see endReason)
  | 'stopped'; // closed by us (left the page)

export type EndReason = 'invalid-session' | 'replaced' | 'version-mismatch' | 'room-gone';

export interface ServerError { code: ErrorCode; message: string }

export interface ConnectionState {
  phase: ConnectionPhase;
  snapshot: RoomSnapshot | null;
  /** Seat confirmed by the server for this token; null until the first welcome. */
  seat: number | null;
  isOriginalHost: boolean;
  /** Failed attempts since the last successful connection. */
  attempt: number;
  /** Epoch ms of the next automatic retry while reconnecting. */
  retryAt: number | null;
  endReason: EndReason | null;
  /** Most recent server error not tied to a request (or the reason the session ended). */
  lastError: ServerError | null;
  /**
   * Server clock minus this browser's clock (ms), measured on each snapshot and pong. Countdowns use
   * `deadline - (Date.now() + clockOffsetMs)`, so a wrong local clock cannot shift the auction timer.
   */
  clockOffsetMs: number;
}

export type RequestResult = { ok: true } | { ok: false; error: ServerError | { code: 'CONNECTION_LOST' | 'TIMEOUT'; message: string } };

type WebSocketCtor = new (url: string) => WebSocket;

export interface RoomConnectionOptions {
  /** Full ws:// or wss:// URL of /api/rooms/:id/ws. */
  url: string;
  token: string;
  WebSocket?: WebSocketCtor;
  /** First retry delay (ms); doubles each attempt up to maxDelayMs. */
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Send a ping this often while connected (ms). */
  heartbeatMs?: number;
  /** Reconnect if nothing arrives this long after a ping (ms). */
  heartbeatTimeoutMs?: number;
  /** How long to wait for a request's ack/error (ms). */
  requestTimeoutMs?: number;
  /** Give up on a connection attempt that has not been welcomed within this time (ms); then retry. */
  connectTimeoutMs?: number;
  random?: () => number;
  datasetVersion?: string;
}

const INITIAL: ConnectionState = {
  phase: 'idle', snapshot: null, seat: null, isOriginalHost: false, attempt: 0, retryAt: null, endReason: null, lastError: null, clockOffsetMs: 0,
};

interface Pending { resolve: (r: RequestResult) => void; timer: ReturnType<typeof setTimeout> }

/** Build the WebSocket URL for a room from a page or Worker origin (http→ws, https→wss). */
export function roomSocketUrl(origin: string, roomId: string): string {
  const u = new URL(`/api/rooms/${roomId}/ws`, origin);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.toString();
}

/** Delay before retry number `attempt` (1-based): base·2^(attempt−1), capped, with ±25% jitter. */
export function backoffDelay(attempt: number, baseMs: number, maxMs: number, random: () => number): number {
  const raw = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.round(raw * (0.75 + random() * 0.5));
}

export class RoomConnection {
  private state: ConnectionState = INITIAL;
  private readonly listeners = new Set<(s: ConnectionState) => void>();
  private readonly opts: Required<Omit<RoomConnectionOptions, 'WebSocket'>> & { WebSocket: WebSocketCtor };
  private ws: WebSocket | null = null;
  private generation = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatDeadline: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pending = new Map<string, Pending>();
  private requestSeq = 0;
  /** Sockets opened over the lifetime of this object (exposed for tests and diagnostics). */
  socketsOpened = 0;

  constructor(options: RoomConnectionOptions) {
    const WS = options.WebSocket ?? (globalThis as { WebSocket?: WebSocketCtor }).WebSocket;
    if (!WS) throw new Error('WebSocket is not available in this environment');
    this.opts = {
      baseDelayMs: 1000, maxDelayMs: 30_000, heartbeatMs: 25_000, heartbeatTimeoutMs: 10_000, requestTimeoutMs: 10_000, connectTimeoutMs: 10_000,
      random: Math.random, datasetVersion: DATASET_VERSION, ...options, WebSocket: WS,
    };
  }

  // ------------------------------------------------------------------ public API

  getState(): ConnectionState {
    return this.state;
  }

  subscribe(listener: (s: ConnectionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Connect. Calling it again while active does nothing (no duplicate sockets). */
  start(): void {
    if (this.state.phase === 'connecting' || this.state.phase === 'connected' || this.state.phase === 'reconnecting') return;
    this.set({ ...INITIAL, snapshot: this.state.snapshot, seat: this.state.seat, isOriginalHost: this.state.isOriginalHost, phase: 'connecting' });
    this.open();
  }

  /** Close for good (leaving the page). Clears every timer and listener; no reconnect follows. */
  stop(): void {
    this.clearTimers();
    this.failPending('CONNECTION_LOST', 'Left the room before the server replied');
    this.dropSocket(1000, 'Left the room');
    if (this.state.phase !== 'stopped') this.set({ ...this.state, phase: 'stopped', retryAt: null });
  }

  /** Retry immediately (e.g. the browser came back online). Also resumes after "replaced" when the person asks. */
  retryNow(): void {
    if (this.state.phase === 'reconnecting') {
      this.clearRetry();
      this.open();
    } else if (this.state.phase === 'ended' && this.state.endReason === 'replaced') {
      this.set({ ...this.state, phase: 'connecting', endReason: null, lastError: null, attempt: 0 });
      this.open();
    }
  }

  /** Send a message and wait for the server's ack or error. */
  request(message: Exclude<ClientMessage, { type: 'hello' }>): Promise<RequestResult> {
    if (this.state.phase !== 'connected' || !this.ws) {
      return Promise.resolve({ ok: false, error: { code: 'CONNECTION_LOST', message: 'Not connected to the room right now' } });
    }
    const requestId = `r${++this.requestSeq}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve({ ok: false, error: { code: 'TIMEOUT', message: 'The server did not reply in time' } });
      }, this.opts.requestTimeoutMs);
      this.pending.set(requestId, { resolve, timer });
      this.sendRaw({ ...message, requestId });
    });
  }

  // ------------------------------------------------------------------ socket lifecycle

  private open(): void {
    this.dropSocket(1000, 'Reconnecting');
    const gen = ++this.generation;
    let ws: WebSocket;
    try {
      ws = new this.opts.WebSocket(this.opts.url);
    } catch {
      this.onLost(gen);
      return;
    }
    this.ws = ws;
    this.socketsOpened++;
    // A connection attempt can hang (no open, no close) — e.g. a server that accepts TCP but never answers.
    this.clearConnectTimer();
    this.connectTimer = setTimeout(() => {
      this.connectTimer = null;
      if (gen !== this.generation || this.state.phase === 'connected') return;
      this.dropSocket(HEARTBEAT_TIMEOUT_CLOSE, 'Connect timeout'); // also bumps generation: late events ignored
      this.onLost(this.generation);
    }, this.opts.connectTimeoutMs);
    ws.addEventListener('open', () => {
      if (gen !== this.generation) return;
      this.sendRaw({ type: 'hello', token: this.opts.token, protocolVersion: PROTOCOL_VERSION, datasetVersion: this.opts.datasetVersion });
    });
    ws.addEventListener('message', (e) => {
      if (gen !== this.generation) return;
      this.onMessage(e.data);
    });
    ws.addEventListener('close', (e) => {
      if (gen !== this.generation) return;
      this.onClose(gen, e.code);
    });
    // 'error' is always followed by 'close', which does the handling.
  }

  private onMessage(data: unknown): void {
    this.touchHeartbeat();
    const parsed = parseServerMessage(typeof data === 'string' ? data : '');
    if (!parsed.ok) return;
    const m: ServerMessage = parsed.value;
    switch (m.type) {
      case 'welcome':
        this.clearConnectTimer();
        this.set({ ...this.state, phase: 'connected', seat: m.seat, isOriginalHost: m.isOriginalHost, attempt: 0, retryAt: null, lastError: null, endReason: null });
        this.startHeartbeat();
        return;
      case 'snapshot': {
        const cur = this.state.snapshot;
        if (cur && (m.snapshot.roomId !== cur.roomId || m.snapshot.revision < cur.revision)) return; // stale or foreign
        this.set({ ...this.state, snapshot: m.snapshot, clockOffsetMs: m.snapshot.serverNow - Date.now() });
        return;
      }
      case 'ack':
        this.settle(m.requestId, { ok: true });
        return;
      case 'error':
        if (m.requestId && this.settle(m.requestId, { ok: false, error: { code: m.code, message: m.message } })) return;
        this.set({ ...this.state, lastError: { code: m.code, message: m.message } });
        return;
      case 'pong':
        this.set({ ...this.state, clockOffsetMs: m.serverNow - Date.now() });
        return;
    }
  }

  private onClose(gen: number, code: number): void {
    this.ws = null;
    this.clearConnectTimer();
    this.stopHeartbeat();
    this.failPending('CONNECTION_LOST', 'The connection closed before the server replied');
    const end: EndReason | null =
      code === SERVER_CLOSE.UNAUTHENTICATED ? 'invalid-session'
        : code === SERVER_CLOSE.REPLACED ? 'replaced'
          : code === SERVER_CLOSE.VERSION_MISMATCH ? 'version-mismatch'
            : code === SERVER_CLOSE.ROOM_GONE ? 'room-gone' : null;
    if (end) {
      this.clearRetry();
      this.set({ ...this.state, phase: 'ended', endReason: end, retryAt: null });
      return;
    }
    this.onLost(gen);
  }

  /** Connection failed or dropped: schedule the next attempt. */
  private onLost(gen: number): void {
    if (gen !== this.generation || this.state.phase === 'stopped' || this.state.phase === 'ended') return;
    const attempt = this.state.attempt + 1;
    const delay = backoffDelay(attempt, this.opts.baseDelayMs, this.opts.maxDelayMs, this.opts.random);
    this.clearRetry();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.open();
    }, delay);
    this.set({ ...this.state, phase: 'reconnecting', attempt, retryAt: Date.now() + delay });
  }

  // ------------------------------------------------------------------ heartbeat

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.sendRaw({ type: 'ping' });
      if (!this.heartbeatDeadline) {
        this.heartbeatDeadline = setTimeout(() => {
          // Half-open connection: nothing arrived after a ping. Close and let onClose reconnect.
          this.heartbeatDeadline = null;
          const ws = this.ws;
          if (ws) {
            this.ws = null;
            try { ws.close(HEARTBEAT_TIMEOUT_CLOSE, 'Heartbeat timeout'); } catch { /* ignore */ }
            this.onClose(this.generation, HEARTBEAT_TIMEOUT_CLOSE);
            this.generation++; // ignore the late close event of the abandoned socket
          }
        }, this.opts.heartbeatTimeoutMs);
      }
    }, this.opts.heartbeatMs);
  }

  private touchHeartbeat(): void {
    if (this.heartbeatDeadline) {
      clearTimeout(this.heartbeatDeadline);
      this.heartbeatDeadline = null;
    }
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.touchHeartbeat();
  }

  // ------------------------------------------------------------------ helpers

  private sendRaw(m: ClientMessage): void {
    try { this.ws?.send(JSON.stringify(m)); } catch { /* closing; onClose handles it */ }
  }

  private settle(requestId: string, r: RequestResult): boolean {
    const p = this.pending.get(requestId);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pending.delete(requestId);
    p.resolve(r);
    return true;
  }

  private failPending(code: 'CONNECTION_LOST', message: string): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, error: { code, message } });
      this.pending.delete(id);
    }
  }

  private dropSocket(code: number, reason: string): void {
    const ws = this.ws;
    this.ws = null;
    this.generation++; // events from the dropped socket are ignored from now on
    this.stopHeartbeat();
    // Numeric states from the WebSocket spec (0 CONNECTING, 1 OPEN): not every implementation defines ws.OPEN on instances.
    if (ws && (ws.readyState === 0 || ws.readyState === 1)) {
      try { ws.close(code, reason); } catch { /* ignore */ }
    }
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private clearConnectTimer(): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private clearTimers(): void {
    this.clearConnectTimer();
    this.clearRetry();
    this.stopHeartbeat();
  }

  private set(next: ConnectionState): void {
    this.state = next;
    for (const l of this.listeners) l(next);
  }
}
