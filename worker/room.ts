// One Durable Object per auction room: the single authority for that room's state.
//
// - Room state lives in Durable Object storage (SQLite-backed) under one key and is reloaded on every
//   restart, so it survives evictions, deploys and crashes.
// - WebSockets use the Hibernation API: the object can sleep while sockets stay open, and each socket
//   carries a small attachment (its authenticated seat) that also survives hibernation.
// - Connection status and the current host are derived from the open sockets, never stored.
// - The auction clock is a Durable Object alarm set to the next deadline (lot timer, result pause or room expiry),
//   so timers survive hibernation and restarts. Every handler first applies whatever the clock has made due.
// - Closed lots are archived under "lot:<index>" and the final result under "final" (written once); together they
//   are the auction history served to participants.

import { DurableObject } from 'cloudflare:workers';
import { ErrorCode, fail, ok, type ErrorCode as Code, type Result } from '../shared/errors';
import { catalogPlayers, cryptoRandomInt } from '../shared/catalog';
import { DATASET_VERSION } from '../shared/datasetVersion';
import {
  encodeServerMessage, parseClientMessage, PROTOCOL_VERSION, requestIdOf,
  type ClientMessage, type FinalResult, type HistoryLot, type HistoryResponse, type RoomSummary, type SeatGrant, type ServerMessage,
} from '../shared/protocol';
import {
  advance, hold, nextDueAt, pauseClock, placeBid, resume, resumeClock, selectNumber, setPlayingXI, startAuction, tick, toHistoryLot,
  type Change,
} from './auctionState';
import { generateSessionToken, hashToken } from './crypto';
import { expiryAt, RATE_LIMIT, timingFromEnv } from './policy';
import {
  addParticipant, createRoom, loadStoredRoom, seatForTokenHash, startSelection, toSnapshot, toSummary, type StoredRoom,
} from './roomState';

const ROOM_KEY = 'room';
const FINAL_KEY = 'final';
const LOT_PREFIX = 'lot:';
const lotKey = (index: number) => `${LOT_PREFIX}${String(index).padStart(4, '0')}`;
/** Durable Object storage accepts at most 128 keys in one put(). */
const MAX_KEYS_PER_PUT = 128;

/** Open sockets allowed per room (10 seats, plus headroom for reconnecting tabs and not-yet-authenticated sockets). */
export const MAX_SOCKETS_PER_ROOM = 40;
/** Sockets that have not sent a valid hello yet. Beyond this the oldest is closed. */
export const MAX_PENDING_SOCKETS = 10;
/** Invalid messages tolerated on one socket before it is closed. */
export const MAX_INVALID_MESSAGES = 5;

/** WebSocket close codes (4000–4999 are application-defined). */
export const CloseCode = {
  POLICY: 1008,
  UNAUTHENTICATED: 4401,
  REPLACED: 4409,
  VERSION_MISMATCH: 4426,
  ROOM_GONE: 4404,
} as const;

interface SocketAttachment {
  /** Authenticated seat, or null until a valid hello arrives. */
  seat: number | null;
  invalid: number;
  openedAt: number;
  /** Start of the current rate-limit window and the messages counted in it. */
  windowStart?: number;
  windowCount?: number;
}

export class RoomDurableObject extends DurableObject<Env> {
  private room: StoredRoom | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get(ROOM_KEY);
      this.room = loadStoredRoom(stored);
      // A schema-1 room (created before Stage 4) is upgraded in place; nothing in it is dropped.
      if (this.room && this.room !== stored) await ctx.storage.put(ROOM_KEY, this.room);
    });
  }

  // ------------------------------------------------------------------ RPC methods (called by the Worker only)

  async create(roomId: string, auctionName: string, participantName: string): Promise<Result<SeatGrant>> {
    const token = generateSessionToken();
    const tokenHash = await hashToken(token);
    if (this.room) return fail(ErrorCode.ROOM_EXISTS, 'Room id already in use');
    this.room = createRoom({ roomId, auctionName, hostName: participantName, hostTokenHash: tokenHash, datasetVersion: DATASET_VERSION, now: Date.now() });
    await this.save();
    await this.scheduleAlarm();
    return ok({ roomId, token, seat: this.room.originalHostSeat });
  }

  async join(participantName: string): Promise<Result<SeatGrant>> {
    const token = generateSessionToken();
    const tokenHash = await hashToken(token);
    // Re-read this.room after the await: another join may have been accepted meanwhile.
    if (!this.room) return fail(ErrorCode.ROOM_NOT_FOUND, 'Room not found');
    const r = addParticipant(this.room, participantName, tokenHash, Date.now());
    if (!r.ok) return r;
    this.room = r.value.room;
    await this.save();
    this.broadcastSnapshot();
    await this.scheduleAlarm();
    return ok({ roomId: this.room.roomId, token, seat: r.value.seat });
  }

  async summary(): Promise<Result<RoomSummary>> {
    if (!this.room) return fail(ErrorCode.ROOM_NOT_FOUND, 'Room not found');
    return ok(toSummary(this.room));
  }

  /** Full auction history for a participant of this room (the Worker hashes the bearer token before calling). */
  async history(tokenHash: string): Promise<Result<HistoryResponse>> {
    if (!this.room) return fail(ErrorCode.ROOM_NOT_FOUND, 'Room not found');
    if (seatForTokenHash(this.room, tokenHash) === null) return fail(ErrorCode.INVALID_SESSION, 'Session not recognised for this room');
    const lots = await this.ctx.storage.list<HistoryLot>({ prefix: LOT_PREFIX });
    const final = (await this.ctx.storage.get<FinalResult>(FINAL_KEY)) ?? null;
    return ok({ roomId: this.room.roomId, stage: this.room.stage, lots: [...lots.values()].sort((a, b) => a.index - b.index), final });
  }

  // ------------------------------------------------------------------ WebSocket upgrade

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    if (!this.room) return new Response('Room not found', { status: 404 });

    const sockets = this.ctx.getWebSockets();
    if (sockets.length >= MAX_SOCKETS_PER_ROOM) return new Response('Too many connections', { status: 429 });
    const pending = sockets.filter((ws) => attachment(ws).seat === null).sort((a, b) => attachment(a).openedAt - attachment(b).openedAt);
    if (pending.length >= MAX_PENDING_SOCKETS) safeClose(pending[0], CloseCode.UNAUTHENTICATED, 'Authentication timed out');

    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ seat: null, invalid: 0, openedAt: Date.now() } satisfies SocketAttachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ------------------------------------------------------------------ WebSocket events

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const parsed = parseClientMessage(raw);
    const att = attachment(ws);
    if (!parsed.ok) return this.rejectInvalid(ws, att, parsed.error.code, parsed.error.message, requestIdOf(raw));
    const msg = parsed.value;

    if (att.seat === null) {
      if (msg.type !== 'hello') {
        send(ws, errorMessage(ErrorCode.INVALID_SESSION, 'Send hello with your session token first', msg.requestId));
        return safeClose(ws, CloseCode.UNAUTHENTICATED, 'Not authenticated');
      }
      return this.authenticate(ws, msg);
    }
    if (!this.withinRateLimit(ws, att, msg.requestId)) return;
    return this.handle(ws, att.seat, msg);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    safeClose(ws, 1000, 'Closed');
    await this.onConnectionChange(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.onConnectionChange(ws);
  }

  // ------------------------------------------------------------------ handlers

  private async authenticate(ws: WebSocket, msg: Extract<ClientMessage, { type: 'hello' }>): Promise<void> {
    if (msg.protocolVersion !== PROTOCOL_VERSION) {
      send(ws, errorMessage(ErrorCode.PROTOCOL_MISMATCH, 'Please reload the page to get the latest version', msg.requestId));
      return safeClose(ws, CloseCode.VERSION_MISMATCH, 'Protocol mismatch');
    }
    const tokenHash = await hashToken(msg.token);
    const room = this.room;
    if (!room) return safeClose(ws, CloseCode.ROOM_GONE, 'Room not found');
    if (msg.datasetVersion !== room.datasetVersion) {
      send(ws, errorMessage(ErrorCode.DATASET_MISMATCH, 'This room was created with different player data; please reload', msg.requestId));
      return safeClose(ws, CloseCode.VERSION_MISMATCH, 'Dataset mismatch');
    }
    const seat = seatForTokenHash(room, tokenHash);
    if (seat === null) {
      send(ws, errorMessage(ErrorCode.INVALID_SESSION, 'Session not recognised for this room', msg.requestId));
      return safeClose(ws, CloseCode.UNAUTHENTICATED, 'Invalid session');
    }
    // One live connection per seat: a newer tab takes over and the older one is closed.
    for (const other of this.ctx.getWebSockets()) {
      if (other !== ws && attachment(other).seat === seat) safeClose(other, CloseCode.REPLACED, 'Opened in another tab');
    }
    ws.serializeAttachment({ ...attachment(ws), seat, invalid: 0 } satisfies SocketAttachment);
    send(ws, {
      type: 'welcome', roomId: room.roomId, seat, isOriginalHost: seat === room.originalHostSeat,
      protocolVersion: PROTOCOL_VERSION, datasetVersion: room.datasetVersion,
    });
    // Someone is here again: a clock stopped while the room was empty restarts with the time that was left.
    const now = Date.now();
    const due = tick(room, now, true);
    const resumed = resumeClock(due?.room ?? room, now);
    await this.commit(merge(due, resumed) ?? { room: { ...room, revision: room.revision + 1, lastActivityAt: now }, archived: [], final: null });
    if (msg.requestId) send(ws, { type: 'ack', requestId: msg.requestId });
  }

  private async handle(ws: WebSocket, seat: number, msg: ClientMessage): Promise<void> {
    if (!this.room) return safeClose(ws, CloseCode.ROOM_GONE, 'Room not found');
    if (msg.type === 'ping') return send(ws, { type: 'pong', serverNow: Date.now() });
    if (msg.type === 'hello') return send(ws, errorMessage(ErrorCode.INVALID_MESSAGE, 'Already authenticated', msg.requestId));

    // Apply anything the clock has made due before judging the action (e.g. a bid that arrives after time is up).
    const now = Date.now();
    const connected = this.connectedSeats();
    const due = tick(this.room, now, connected.size > 0);
    const room = due?.room ?? this.room;

    let r: Result<Change>;
    switch (msg.type) {
      case 'start_selection': {
        const s = startSelection(room, seat, connected);
        r = s.ok ? ok({ room: { ...s.value, lastActivityAt: now }, archived: [], final: null }) : s;
        break;
      }
      case 'select_number':
        r = selectNumber(room, seat, msg.number, now, cryptoRandomInt);
        break;
      case 'start_auction':
        r = startAuction(room, seat, connected, now, cryptoRandomInt, timingFromEnv(this.env));
        break;
      case 'bid':
        r = placeBid(room, seat, msg.playerId, msg.amountLakh, now);
        break;
      case 'advance':
        r = advance(room, seat, connected, msg.playerId, now);
        break;
      case 'hold':
        r = hold(room, seat, connected, now);
        break;
      case 'resume':
        r = resume(room, seat, connected, now);
        break;
      case 'set_playing_xi':
        r = setPlayingXI(room, seat, msg.playerIds, now, { captainId: msg.captainId, viceCaptainId: msg.viceCaptainId, roles: msg.roles });
        break;
    }
    if (!r.ok) {
      if (due) await this.commit(due); // the clock still moved on, even though this action was refused
      return send(ws, errorMessage(r.error.code, r.error.message, msg.requestId));
    }
    await this.commit(merge(due, r.value)!);
    if (msg.requestId) send(ws, { type: 'ack', requestId: msg.requestId });
  }

  // ------------------------------------------------------------------ clock

  async alarm(): Promise<void> {
    if (!this.room) return;
    const now = Date.now();
    const live = this.connectedSeats().size > 0;
    if (now >= expiryAt(this.room)) {
      if (this.ctx.getWebSockets().length === 0) {
        // Abandoned: nobody connected and no activity for the whole retention period.
        await this.ctx.storage.deleteAlarm();
        await this.ctx.storage.deleteAll();
        this.room = null;
        return;
      }
      // Someone is connected after all: count that as activity and check again later.
      return this.commit({ room: { ...this.room, lastActivityAt: now }, archived: [], final: null });
    }
    const due = tick(this.room, now, live);
    if (due) return this.commit(due);
    await this.scheduleAlarm();
  }

  /** Counts the message against the socket's rate limit; false (and an error) when over the limit. */
  private withinRateLimit(ws: WebSocket, att: SocketAttachment, requestId?: string): boolean {
    const now = Date.now();
    const fresh = att.windowStart === undefined || now - att.windowStart >= RATE_LIMIT.windowMs;
    const windowStart = fresh ? now : att.windowStart!;
    const windowCount = (fresh ? 0 : att.windowCount ?? 0) + 1;
    ws.serializeAttachment({ ...att, windowStart, windowCount } satisfies SocketAttachment);
    if (windowCount <= RATE_LIMIT.maxMessages) return true;
    this.rejectInvalid(ws, { ...att, windowStart, windowCount }, ErrorCode.RATE_LIMITED, 'Too many messages; slow down', requestId);
    return false;
  }

  private rejectInvalid(ws: WebSocket, att: SocketAttachment, code: Code, message: string, requestId?: string): void {
    send(ws, errorMessage(code, message, requestId));
    const invalid = att.invalid + 1;
    if (att.seat === null || invalid >= MAX_INVALID_MESSAGES) return safeClose(ws, CloseCode.POLICY, 'Too many invalid messages');
    ws.serializeAttachment({ ...att, invalid } satisfies SocketAttachment);
  }

  private async onConnectionChange(closed: WebSocket): Promise<void> {
    if (attachment(closed).seat === null || !this.room) return;
    const now = Date.now();
    const remaining = this.connectedSeats(closed);
    // Settle the clock as of now (people were still here until this moment), then stop it if the room is empty.
    const due = tick(this.room, now, true);
    const paused = remaining.size === 0 ? pauseClock(due?.room ?? this.room, now) : null;
    const room = (paused ?? due)?.room ?? this.room;
    await this.commit({ room: { ...room, revision: room.revision + 1 }, archived: due?.archived ?? [], final: due?.final ?? null }, closed);
  }

  // ------------------------------------------------------------------ helpers

  /** Seats with at least one open, authenticated socket. */
  private connectedSeats(exclude?: WebSocket): Set<number> {
    const seats = new Set<number>();
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude || ws.readyState !== WebSocket.OPEN) continue;
      const { seat } = attachment(ws);
      if (seat !== null) seats.add(seat);
    }
    return seats;
  }

  private async save(): Promise<void> {
    if (this.room) await this.ctx.storage.put(ROOM_KEY, this.room);
  }

  /**
   * Make a change durable and visible. The in-memory room is replaced synchronously (before any await), so two
   * messages can never interleave inside a rule. The room, its newly closed lots and the final result are written in
   * one synchronous burst of put() calls, which the runtime commits atomically; outgoing messages are held until the
   * write is confirmed. The final result is written only if none exists, so it can never be replaced.
   */
  private async commit(change: Change, exclude?: WebSocket): Promise<void> {
    this.room = change.room;
    const writeFinal = change.final !== null && (await this.ctx.storage.get(FINAL_KEY)) === undefined;
    const entries: [string, unknown][] = [[ROOM_KEY, change.room]];
    for (const lot of change.archived) entries.push([lotKey(lot.index), toHistoryLot(lot)]);
    if (writeFinal) entries.push([FINAL_KEY, change.final]);
    const writes: Promise<void>[] = [];
    for (let i = 0; i < entries.length; i += MAX_KEYS_PER_PUT) writes.push(this.ctx.storage.put(Object.fromEntries(entries.slice(i, i + MAX_KEYS_PER_PUT))));
    await Promise.all(writes);
    this.broadcastSnapshot(exclude);
    await this.scheduleAlarm();
  }

  /** One alarm: the earliest of the auction clock's next deadline and the room's expiry. */
  private async scheduleAlarm(): Promise<void> {
    if (!this.room) return;
    const due = nextDueAt(this.room);
    const at = Math.min(due ?? Number.POSITIVE_INFINITY, expiryAt(this.room));
    const current = await this.ctx.storage.getAlarm();
    if (current !== at) await this.ctx.storage.setAlarm(at);
  }

  private broadcastSnapshot(exclude?: WebSocket): void {
    if (!this.room) return;
    const snapshot = toSnapshot(this.room, this.connectedSeats(exclude), Date.now(), catalogPlayers.length);
    const frame = encodeServerMessage({ type: 'snapshot', snapshot });
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude || attachment(ws).seat === null) continue; // unauthenticated sockets see nothing
      try { ws.send(frame); } catch { /* socket already closing */ }
    }
  }
}

// ------------------------------------------------------------------ change utilities

/** Combine a clock tick with the change that followed it (the later room wins; archives and final add up). */
function merge(first: Change | null, second: Change | null): Change | null {
  if (!first) return second;
  if (!second) return first;
  return { room: second.room, archived: [...first.archived, ...second.archived], final: second.final ?? first.final };
}

// ------------------------------------------------------------------ socket utilities

function attachment(ws: WebSocket): SocketAttachment {
  const a = ws.deserializeAttachment() as SocketAttachment | null;
  return a ?? { seat: null, invalid: 0, openedAt: 0 };
}

function send(ws: WebSocket, m: ServerMessage): void {
  try { ws.send(encodeServerMessage(m)); } catch { /* socket already closing */ }
}

function safeClose(ws: WebSocket, code: number, reason: string): void {
  try { ws.close(code, reason); } catch { /* already closed */ }
}

const errorMessage = (code: Code, message: string, requestId?: string): ServerMessage =>
  requestId ? { type: 'error', code, message, requestId } : { type: 'error', code, message };
