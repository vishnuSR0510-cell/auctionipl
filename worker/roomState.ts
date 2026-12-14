// Waiting-room state and rules. Pure functions with no Cloudflare APIs, so every rule is unit-testable.
// The room Durable Object (worker/room.ts) owns one StoredRoom, persists it, and calls these functions.
//
// What is stored: only what the room needs. Participant tokens are never stored — only their SHA-256 hash.
// What is NOT stored: connection status and the current host. Both are derived from the live WebSockets,
// so they can never go stale after a restart.

import { ErrorCode, fail, ok, type Result } from '../shared/errors';
import { isJoinable, validateTransition, type Actor, type RoomStage } from '../shared/lifecycle';
import type { ParticipantView, RoomSnapshot, RoomSummary } from '../shared/protocol';
import { PARTICIPANTS_PER_ROOM } from '../shared/rules';
import { constantTimeEqual } from './crypto';

export const STORAGE_SCHEMA = 1;
export const ORIGINAL_HOST_SEAT = 1;

export interface StoredParticipant {
  /** 1–10, in joining order. The creator is always seat 1. */
  seat: number;
  name: string;
  /** Hex SHA-256 of the participant's session token. */
  tokenHash: string;
  joinedAt: number;
}

export interface StoredRoom {
  schema: typeof STORAGE_SCHEMA;
  roomId: string;
  auctionName: string;
  stage: RoomStage;
  createdAt: number;
  datasetVersion: string;
  originalHostSeat: typeof ORIGINAL_HOST_SEAT;
  participants: StoredParticipant[];
  /** Bumped on every change clients should see; snapshots carry it so clients can drop stale ones. */
  revision: number;
}

export function createRoom(args: {
  roomId: string; auctionName: string; hostName: string; hostTokenHash: string; datasetVersion: string; now: number;
}): StoredRoom {
  return {
    schema: STORAGE_SCHEMA,
    roomId: args.roomId,
    auctionName: args.auctionName,
    stage: 'waiting',
    createdAt: args.now,
    datasetVersion: args.datasetVersion,
    originalHostSeat: ORIGINAL_HOST_SEAT,
    participants: [{ seat: ORIGINAL_HOST_SEAT, name: args.hostName, tokenHash: args.hostTokenHash, joinedAt: args.now }],
    revision: 1,
  };
}

/** Names are compared ignoring case, so "Ravi" and "ravi" cannot both join. */
const nameKey = (name: string) => name.normalize('NFC').toLocaleLowerCase('en');

export function addParticipant(room: StoredRoom, name: string, tokenHash: string, now: number): Result<{ room: StoredRoom; seat: number }> {
  if (!isJoinable(room.stage)) return fail(ErrorCode.ROOM_NOT_JOINABLE, 'This auction has already started');
  if (room.participants.length >= PARTICIPANTS_PER_ROOM) return fail(ErrorCode.ROOM_FULL, `This room already has ${PARTICIPANTS_PER_ROOM} participants`);
  if (room.participants.some((p) => nameKey(p.name) === nameKey(name))) {
    return fail(ErrorCode.NAME_TAKEN, 'Someone in this room already uses that name');
  }
  if (room.participants.some((p) => p.tokenHash === tokenHash)) {
    // Practically impossible with 256-bit random tokens; refuse rather than give two people one seat.
    return fail(ErrorCode.INVALID_SESSION, 'Could not create a unique session; please try again');
  }
  const seat = room.participants.length + 1;
  return ok({
    room: { ...room, participants: [...room.participants, { seat, name, tokenHash, joinedAt: now }], revision: room.revision + 1 },
    seat,
  });
}

/** Seat whose token hash matches. Compares against every participant in constant time per comparison. */
export function seatForTokenHash(room: StoredRoom, tokenHash: string): number | null {
  let found: number | null = null;
  for (const p of room.participants) if (constantTimeEqual(p.tokenHash, tokenHash)) found = p.seat;
  return found;
}

/**
 * Host control: the original host whenever connected. Otherwise the connected participant with the lowest
 * seat number holds it temporarily. With nobody connected it nominally stays with the original host.
 * Derived on demand, never stored, so a temporary host can never become permanent.
 */
export function hostSeat(room: StoredRoom, connected: ReadonlySet<number>): number {
  if (connected.has(room.originalHostSeat)) return room.originalHostSeat;
  const seats = room.participants.map((p) => p.seat).filter((s) => connected.has(s)).sort((a, b) => a - b);
  return seats[0] ?? room.originalHostSeat;
}

export function actorFor(room: StoredRoom, seat: number, connected: ReadonlySet<number>): Actor {
  if (seat === room.originalHostSeat) return 'original-host';
  return hostSeat(room, connected) === seat ? 'temporary-host' : 'participant';
}

/** Original host moves the room from the lobby to lucky-number selection (selection itself is a later stage). */
export function startSelection(room: StoredRoom, seat: number, connected: ReadonlySet<number>): Result<StoredRoom> {
  const t = validateTransition(room.stage, 'selecting', {
    actor: actorFor(room, seat, connected),
    participantCount: room.participants.length,
    numbersSelected: 0,
    allPlayersResolved: false,
  });
  if (!t.ok) return t;
  return ok({ ...room, stage: 'selecting', revision: room.revision + 1 });
}

/** What every participant sees. Contains no token or token hash. */
export function toSnapshot(room: StoredRoom, connected: ReadonlySet<number>, now: number, totalLots: number): RoomSnapshot {
  const host = hostSeat(room, connected);
  const participants: ParticipantView[] = room.participants.map((p) => ({
    seat: p.seat,
    name: p.name,
    connected: connected.has(p.seat),
    isOriginalHost: p.seat === room.originalHostSeat,
    isHost: p.seat === host,
    luckyNumber: null,
    franchise: null,
  }));
  return {
    roomId: room.roomId,
    auctionName: room.auctionName,
    stage: room.stage,
    datasetVersion: room.datasetVersion,
    createdAt: room.createdAt,
    capacity: PARTICIPANTS_PER_ROOM,
    originalHostSeat: room.originalHostSeat,
    hostSeat: host,
    revision: room.revision,
    participants,
    franchises: [],
    lot: null,
    lotIndex: 0,
    totalLots,
    serverNow: now,
  };
}

export function toSummary(room: StoredRoom): RoomSummary {
  return {
    roomId: room.roomId,
    auctionName: room.auctionName,
    stage: room.stage,
    seatsTaken: room.participants.length,
    capacity: PARTICIPANTS_PER_ROOM,
    joinable: isJoinable(room.stage) && room.participants.length < PARTICIPANTS_PER_ROOM,
  };
}

/** Defensive check when loading from storage: refuse to run on a record that does not look like a room. */
export function isStoredRoom(v: unknown): v is StoredRoom {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Partial<StoredRoom>;
  return r.schema === STORAGE_SCHEMA && typeof r.roomId === 'string' && typeof r.auctionName === 'string'
    && typeof r.stage === 'string' && Array.isArray(r.participants) && typeof r.revision === 'number';
}
