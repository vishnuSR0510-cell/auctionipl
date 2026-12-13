// One Durable Object per auction room: the single authority for that room's state.
//
// - Room state lives in Durable Object storage (SQLite-backed) under one key and is reloaded on every
//   restart, so it survives evictions, deploys and crashes.
// - WebSockets use the Hibernation API: the object can sleep while sockets stay open, and each socket
//   carries a small attachment (its authenticated seat) that also survives hibernation.
// - Connection status and the current host are derived from the open sockets, never stored.

import { DurableObject } from 'cloudflare:workers';
import { ErrorCode, fail, ok, type ErrorCode as Code, type Result } from '../shared/errors';
import { catalogPlayers } from '../shared/catalog';
import { DATASET_VERSION } from '../shared/datasetVersion';
import {
  encodeServerMessage, parseClientMessage, PROTOCOL_VERSION, type ClientMessage, type RoomSummary, type SeatGrant, type ServerMessage,
} from '../shared/protocol';
import { generateSessionToken, hashToken } from './crypto';
import {
  addParticipant, createRoom, isStoredRoom, seatForTokenHash, startSelection, toSnapshot, toSummary, type StoredRoom,
} from './roomState';

const ROOM_KEY = 'room';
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
}

export class RoomDurableObject extends DurableObject<Env> {
  private room: StoredRoom | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get(ROOM_KEY);
      this.room = isStoredRoom(stored) ? stored : null;
    });
  }

  // ------------------------------------------------------------------ RPC methods (called by the Worker only)

  async create(roomId: string, auctionName: string, participantName: string): Promise<Result<SeatGrant>> {
    const token = generateSessionToken();
    const tokenHash = await hashToken(token);
    if (this.room) return fail(ErrorCode.ROOM_EXISTS, 'Room id already in use');
    this.room = createRoom({ roomId, auctionName, hostName: participantName, hostTokenHash: tokenHash, datasetVersion: DATASET_VERSION, now: Date.now() });
    await this.save();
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
    return ok({ roomId: this.room.roomId, token, seat: r.value.seat });
  }

  async summary(): Promise<Result<RoomSummary>> {
    if (!this.room) return fail(ErrorCode.ROOM_NOT_FOUND, 'Room not found');
    return ok(toSummary(this.room));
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
    if (!parsed.ok) return this.rejectInvalid(ws, att, parsed.error.code, parsed.error.message);
    const msg = parsed.value;

    if (att.seat === null) {
      if (msg.type !== 'hello') {
        send(ws, errorMessage(ErrorCode.INVALID_SESSION, 'Send hello with your session token first', msg.requestId));
        return safeClose(ws, CloseCode.UNAUTHENTICATED, 'Not authenticated');
      }
      return this.authenticate(ws, msg);
    }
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
    await this.bumpAndBroadcast();
    if (msg.requestId) send(ws, { type: 'ack', requestId: msg.requestId });
  }

  private async handle(ws: WebSocket, seat: number, msg: ClientMessage): Promise<void> {
    const room = this.room;
    if (!room) return safeClose(ws, CloseCode.ROOM_GONE, 'Room not found');
    switch (msg.type) {
      case 'ping':
        return send(ws, { type: 'pong', serverNow: Date.now() });
      case 'hello':
        return send(ws, errorMessage(ErrorCode.INVALID_MESSAGE, 'Already authenticated', msg.requestId));
      case 'start_selection': {
        const r = startSelection(room, seat, this.connectedSeats());
        if (!r.ok) return send(ws, errorMessage(r.error.code, r.error.message, msg.requestId));
        this.room = r.value;
        await this.save();
        this.broadcastSnapshot();
        if (msg.requestId) send(ws, { type: 'ack', requestId: msg.requestId });
        return;
      }
      case 'select_number':
      case 'start_auction':
      case 'bid':
      case 'advance':
      case 'set_playing_xi':
        return send(ws, errorMessage(ErrorCode.NOT_AVAILABLE, `"${msg.type}" is not available yet`, msg.requestId));
    }
  }

  private rejectInvalid(ws: WebSocket, att: SocketAttachment, code: Code, message: string): void {
    send(ws, errorMessage(code, message));
    const invalid = att.invalid + 1;
    if (att.seat === null || invalid >= MAX_INVALID_MESSAGES) return safeClose(ws, CloseCode.POLICY, 'Too many invalid messages');
    ws.serializeAttachment({ ...att, invalid } satisfies SocketAttachment);
  }

  private async onConnectionChange(closed: WebSocket): Promise<void> {
    if (attachment(closed).seat === null || !this.room) return;
    await this.bumpAndBroadcast(closed);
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

  private async bumpAndBroadcast(exclude?: WebSocket): Promise<void> {
    if (!this.room) return;
    this.room = { ...this.room, revision: this.room.revision + 1 };
    await this.save();
    this.broadcastSnapshot(exclude);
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
