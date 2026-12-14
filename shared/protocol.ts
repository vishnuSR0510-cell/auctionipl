// Wire protocol between the browser and the room Durable Object.
// Every inbound message is untrusted: parseClientMessage() rejects anything that is not exactly one of the
// shapes below (unknown types, unknown fields, wrong types, oversized payloads). Game rules are then applied
// by the server using shared/rules.ts — the shape being valid does NOT mean the action is allowed.

import { ErrorCode, fail, ok, type Result } from './errors';
import type { FranchiseCode } from './catalog';
import type { RoomStage } from './lifecycle';
import { PARTICIPANTS_PER_ROOM } from './rules';

/**
 * 2: Stage 4–7 room state (lucky numbers, allocation, live lot, teams, results).
 * 3: host hold/resume, `held` in snapshots, Playing XI with captain, vice-captain and roles.
 * Clients on an older version are asked to reload.
 */
export const PROTOCOL_VERSION = 3;
/** Largest inbound WebSocket text frame accepted, in characters. */
export const MAX_CLIENT_MESSAGE_CHARS = 4096;
export const PLAYING_XI_SIZE = 11;

/** Role a player is given in a Playing XI (same tags as the analysis site's Dream XI builder). */
export const XI_ROLES = ['BAT', 'WK', 'AR_PACE', 'AR_SPIN', 'PACE', 'SPIN'] as const;
export type XiRole = (typeof XI_ROLES)[number];
export const isXiRole = (v: unknown): v is XiRole => typeof v === 'string' && (XI_ROLES as readonly string[]).includes(v);

// ---------------------------------------------------------------- field formats

/** Room ids avoid look-alike characters (no 0/O, 1/I/L). */
export const ROOM_ID_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** 10 characters from 31 symbols ≈ 8 × 10^14 possible ids (~49 bits), so ids cannot practically be guessed. */
export const ROOM_ID_LENGTH = 10;
const ROOM_ID_RE = new RegExp(`^[${ROOM_ID_ALPHABET}]{${ROOM_ID_LENGTH}}$`);
/** Session token: 32 random bytes, base64url without padding = 43 characters. */
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const PLAYER_ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,36}$/;
// Control and invisible formatting characters are not allowed in names.
const BAD_NAME_CHARS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

export const PARTICIPANT_NAME_MAX = 24;
export const AUCTION_NAME_MAX = 40;

export const isRoomId = (v: unknown): v is string => typeof v === 'string' && ROOM_ID_RE.test(v);
export const isSessionToken = (v: unknown): v is string => typeof v === 'string' && TOKEN_RE.test(v);
export const isPlayerId = (v: unknown): v is string => typeof v === 'string' && PLAYER_ID_RE.test(v);

/** Normalise a room id typed by a person: trims and upper-cases. Returns null if it still is not a valid id. */
export function normaliseRoomId(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toUpperCase();
  return isRoomId(s) ? s : null;
}

/** Trim, collapse inner whitespace, NFC-normalise and length-check a display name. */
export function cleanName(v: unknown, max: number): Result<string> {
  if (typeof v !== 'string') return fail(ErrorCode.INVALID_MESSAGE, 'Name must be text');
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (s.length === 0) return fail(ErrorCode.INVALID_MESSAGE, 'Name cannot be empty');
  if ([...s].length > max) return fail(ErrorCode.INVALID_MESSAGE, `Name must be at most ${max} characters`);
  if (BAD_NAME_CHARS.test(s)) return fail(ErrorCode.INVALID_MESSAGE, 'Name contains characters that are not allowed');
  return ok(s);
}

// ---------------------------------------------------------------- HTTP: create / join

export interface CreateRoomRequest { auctionName: string; participantName: string }
export interface JoinRoomRequest { participantName: string }
/** Returned by create and join. The token is shown to nobody else and is stored in localStorage for this room only. */
export interface SeatGrant { roomId: string; token: string; seat: number }

export function parseCreateRoomRequest(body: unknown): Result<CreateRoomRequest> {
  const o = exactObject(body, ['auctionName', 'participantName']);
  if (!o.ok) return o;
  const auctionName = cleanName(o.value.auctionName, AUCTION_NAME_MAX);
  if (!auctionName.ok) return auctionName;
  const participantName = cleanName(o.value.participantName, PARTICIPANT_NAME_MAX);
  if (!participantName.ok) return participantName;
  return ok({ auctionName: auctionName.value, participantName: participantName.value });
}

export function parseJoinRoomRequest(body: unknown): Result<JoinRoomRequest> {
  const o = exactObject(body, ['participantName']);
  if (!o.ok) return o;
  const participantName = cleanName(o.value.participantName, PARTICIPANT_NAME_MAX);
  if (!participantName.ok) return participantName;
  return ok({ participantName: participantName.value });
}

// ---------------------------------------------------------------- client → server (WebSocket)

interface Base { requestId?: string }

export type ClientMessage =
  /** Must be the first message on a socket. Authenticates the seat; nothing else is accepted before it. */
  | (Base & { type: 'hello'; token: string; protocolVersion: number; datasetVersion: string })
  | (Base & { type: 'ping' })
  | (Base & { type: 'start_selection' })
  | (Base & { type: 'select_number'; number: number })
  | (Base & { type: 'start_auction' })
  /** amountLakh is the next-bid amount the client displayed; the server rejects it if it is no longer current. */
  | (Base & { type: 'bid'; playerId: string; amountLakh: number })
  /** Host only, and only when the current player has no bids. */
  | (Base & { type: 'advance'; playerId: string })
  /** Host only: stop the clock (no bids, no passes, no next player) until `resume`. */
  | (Base & { type: 'hold' })
  | (Base & { type: 'resume' })
  /**
   * Owner only. playerIds in batting order (position 1 first). Optional: captain and vice-captain (two different
   * players of the XI) and a role per position (same length as playerIds, null = not assigned).
   */
  | (Base & { type: 'set_playing_xi'; playerIds: string[]; captainId?: string | null; viceCaptainId?: string | null; roles?: (XiRole | null)[] });

export type ClientMessageType = ClientMessage['type'];

/** Allowed fields per message type, besides `type` and the optional `requestId`. */
const CLIENT_FIELDS: Record<ClientMessageType, readonly string[]> = {
  hello: ['token', 'protocolVersion', 'datasetVersion'],
  ping: [],
  start_selection: [],
  select_number: ['number'],
  start_auction: [],
  bid: ['playerId', 'amountLakh'],
  advance: ['playerId'],
  hold: [],
  resume: [],
  set_playing_xi: ['playerIds', 'captainId', 'viceCaptainId', 'roles'],
};

export const CLIENT_MESSAGE_TYPES = Object.keys(CLIENT_FIELDS) as ClientMessageType[];

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

/** Parse and validate one raw WebSocket frame. Binary frames are rejected. */
export function parseClientMessage(raw: unknown): Result<ClientMessage> {
  if (typeof raw !== 'string') return fail(ErrorCode.INVALID_MESSAGE, 'Messages must be JSON text');
  if (raw.length > MAX_CLIENT_MESSAGE_CHARS) return fail(ErrorCode.MESSAGE_TOO_LARGE, 'Message too large');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return fail(ErrorCode.INVALID_MESSAGE, 'Message is not valid JSON');
  }
  return validateClientMessage(data);
}

/**
 * The requestId of a frame that failed validation, if one can be read safely, so the error can still be matched
 * to its request. Only a well-formed id from a small JSON object is returned.
 */
export function requestIdOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > MAX_CLIENT_MESSAGE_CHARS) return undefined;
  try {
    const data: unknown = JSON.parse(raw);
    if (!isPlainObject(data)) return undefined;
    return typeof data.requestId === 'string' && REQUEST_ID_RE.test(data.requestId) ? data.requestId : undefined;
  } catch {
    return undefined;
  }
}

export function validateClientMessage(data: unknown): Result<ClientMessage> {
  if (!isPlainObject(data)) return fail(ErrorCode.INVALID_MESSAGE, 'Message must be a JSON object');
  const type = data.type;
  if (typeof type !== 'string' || !Object.hasOwn(CLIENT_FIELDS, type)) {
    return fail(ErrorCode.UNKNOWN_MESSAGE_TYPE, `Unknown message type ${JSON.stringify(type)}`.slice(0, 120));
  }
  const t = type as ClientMessageType;
  const o = exactObject(data, ['type', 'requestId', ...CLIENT_FIELDS[t]]);
  if (!o.ok) return o;
  const m = o.value;
  if (m.requestId !== undefined && !(typeof m.requestId === 'string' && REQUEST_ID_RE.test(m.requestId))) {
    return bad('requestId must be 1–36 letters, digits, "-" or "_"');
  }
  const base: Base = m.requestId === undefined ? {} : { requestId: m.requestId as string };

  switch (t) {
    case 'hello':
      if (!isSessionToken(m.token)) return fail(ErrorCode.INVALID_SESSION, 'Invalid session token');
      if (!isInt(m.protocolVersion)) return bad('protocolVersion must be an integer');
      if (typeof m.datasetVersion !== 'string' || m.datasetVersion.length === 0 || m.datasetVersion.length > 64) return bad('datasetVersion must be text');
      return ok({ ...base, type: t, token: m.token, protocolVersion: m.protocolVersion, datasetVersion: m.datasetVersion });
    case 'ping':
    case 'start_selection':
    case 'start_auction':
    case 'hold':
    case 'resume':
      return ok({ ...base, type: t });
    case 'select_number':
      if (!isInt(m.number) || m.number < 1 || m.number > PARTICIPANTS_PER_ROOM) return bad(`number must be an integer from 1 to ${PARTICIPANTS_PER_ROOM}`);
      return ok({ ...base, type: t, number: m.number });
    case 'bid':
      if (!isPlayerId(m.playerId)) return bad('playerId is invalid');
      if (!isInt(m.amountLakh) || m.amountLakh <= 0) return bad('amountLakh must be a positive whole number of lakh');
      return ok({ ...base, type: t, playerId: m.playerId, amountLakh: m.amountLakh });
    case 'advance':
      if (!isPlayerId(m.playerId)) return bad('playerId is invalid');
      return ok({ ...base, type: t, playerId: m.playerId });
    case 'set_playing_xi': {
      const ids = m.playerIds;
      if (!Array.isArray(ids) || ids.length > PLAYING_XI_SIZE) return fail(ErrorCode.INVALID_PLAYING_XI, `playerIds must be a list of at most ${PLAYING_XI_SIZE}`);
      if (!ids.every(isPlayerId)) return fail(ErrorCode.INVALID_PLAYING_XI, 'playerIds contains an invalid id');
      if (new Set(ids).size !== ids.length) return fail(ErrorCode.INVALID_PLAYING_XI, 'playerIds contains duplicates');
      const leader = (v: unknown) => v === undefined || v === null || (isPlayerId(v) && ids.includes(v));
      if (!leader(m.captainId) || !leader(m.viceCaptainId)) return fail(ErrorCode.INVALID_PLAYING_XI, 'Captain and vice-captain must be players in the XI');
      if (m.captainId != null && m.captainId === m.viceCaptainId) return fail(ErrorCode.INVALID_PLAYING_XI, 'Captain and vice-captain must be different players');
      const roles = m.roles;
      if (roles !== undefined && (!Array.isArray(roles) || roles.length !== ids.length || !roles.every((r) => r === null || isXiRole(r)))) {
        return fail(ErrorCode.INVALID_PLAYING_XI, 'roles must give one role (or null) per player');
      }
      return ok({
        ...base, type: t, playerIds: [...ids],
        ...(m.captainId !== undefined ? { captainId: m.captainId as string | null } : {}),
        ...(m.viceCaptainId !== undefined ? { viceCaptainId: m.viceCaptainId as string | null } : {}),
        ...(roles !== undefined ? { roles: [...(roles as (XiRole | null)[])] } : {}),
      });
    }
  }
}

// ---------------------------------------------------------------- server → client (WebSocket)

export interface ParticipantView {
  seat: number;
  name: string;
  connected: boolean;
  isOriginalHost: boolean;
  isHost: boolean;
  luckyNumber: number | null;
  franchise: FranchiseCode | null;
}

export interface PurchaseView { playerId: string; priceLakh: number; lotIndex: number }

export interface FranchiseView {
  code: FranchiseCode;
  ownerSeat: number | null;
  purseLakh: number;
  /** Retained players included. */
  squadCount: number;
  overseasCount: number;
  /** Players bought in this room, in the order they were sold. Retained players come from the catalogue. */
  purchases: PurchaseView[];
  /** Batting order, position 1 first. */
  playingXI: string[];
  /** Player ids from playingXI, or null. */
  captain: string | null;
  viceCaptain: string | null;
  /** One per playingXI entry. */
  xiRoles: (XiRole | null)[];
}

export type LotStatus = 'open' | 'paused' | 'sold' | 'unsold';
/** Why a lot closed: its timer ran out, the host passed it with no bids, or no franchise could legally bid. */
export type ResolveReason = 'timer' | 'host' | 'no-eligible-bidder';

export interface BidView { franchise: FranchiseCode; amountLakh: number; at: number }

export interface LotView {
  /** Position in this room's auction order (0-based). */
  index: number;
  playerId: string;
  basePriceLakh: number;
  status: LotStatus;
  highestBidLakh: number | null;
  highestBidder: FranchiseCode | null;
  /** The only amount the server will accept as the next bid. */
  nextBidLakh: number;
  /** Server clock, epoch ms, while the clock runs. Clients show a countdown but never decide the outcome. */
  endsAt: number | null;
  /** Paused lots only: time that was left when the clock stopped. */
  remainingMs: number | null;
  openedAt: number;
  /** Most recent accepted bids on this lot, oldest first (at most LOT_BIDS_IN_SNAPSHOT). */
  bids: BidView[];
  bidCount: number;
  resolvedAt: number | null;
  /** Sold/unsold lots: when the next player comes up. */
  nextAt: number | null;
  reason: ResolveReason | null;
}

export interface LotResultView {
  index: number;
  playerId: string;
  outcome: 'sold' | 'unsold';
  franchise: FranchiseCode | null;
  priceLakh: number | null;
  bidCount: number;
  reason: ResolveReason;
  resolvedAt: number;
}

/** How many of the current lot's bids, and of the latest results, a snapshot carries. The full record is in the history. */
export const LOT_BIDS_IN_SNAPSHOT = 12;
export const RECENT_RESULTS_IN_SNAPSHOT = 8;

export interface RoomSnapshot {
  roomId: string;
  auctionName: string;
  stage: RoomStage;
  datasetVersion: string;
  /** Epoch ms when the room was created. */
  createdAt: number;
  /** Always PARTICIPANTS_PER_ROOM. */
  capacity: number;
  /** Seat of the room creator. Never changes. */
  originalHostSeat: number;
  /** Seat currently holding host control: the original host while connected, otherwise a temporary host. */
  hostSeat: number;
  /** Increases by one with every change, so clients can ignore stale snapshots. */
  revision: number;
  participants: ParticipantView[];
  /** allocation[n - 1] is the franchise behind lucky number n; null until all ten numbers are taken. */
  allocation: FranchiseCode[] | null;
  allocatedAt: number | null;
  /** Empty until the franchises are allocated. */
  franchises: FranchiseView[];
  lot: LotView | null;
  /** Position in this room's auction order and its length. */
  lotIndex: number;
  totalLots: number;
  /** Lots already sold or unsold. */
  resolvedLots: number;
  /** Latest results, newest first. */
  recentResults: LotResultView[];
  /** Every unsold player so far, in auction order. */
  unsold: string[];
  /** Clock settings this room's auction runs with (ms); null before the auction starts. */
  timing: { lotMs: number; pauseMs: number } | null;
  /** The host has put the auction on hold: the clock is stopped and nothing moves until the host resumes. */
  held: boolean;
  completedAt: number | null;
  serverNow: number;
}

// ---------------------------------------------------------------- HTTP: history and final result

/** One lot as recorded by the server: every accepted bid, in order, and the outcome. */
export interface HistoryLot {
  index: number;
  playerId: string;
  basePriceLakh: number;
  openedAt: number;
  bids: BidView[];
  outcome: 'sold' | 'unsold';
  franchise: FranchiseCode | null;
  priceLakh: number | null;
  reason: ResolveReason;
  resolvedAt: number;
}

export interface FinalTeam {
  code: FranchiseCode;
  ownerSeat: number | null;
  ownerName: string | null;
  purseLakh: number;
  spentLakh: number;
  squadCount: number;
  overseasCount: number;
  purchases: PurchaseView[];
}

/** Written once when the auction completes and never changed afterwards. */
export interface FinalResult {
  roomId: string;
  auctionName: string;
  datasetVersion: string;
  completedAt: number;
  teams: FinalTeam[];
  unsold: string[];
  soldCount: number;
  unsoldCount: number;
  /** FNV-1a fingerprint of the fields above; detects accidental change, not tampering. */
  fingerprint: string;
}

/** GET /api/rooms/:id/history (participants only: Authorization: Bearer <token>). */
export interface HistoryResponse {
  roomId: string;
  stage: RoomStage;
  lots: HistoryLot[];
  final: FinalResult | null;
}

export type ServerMessage =
  | { type: 'welcome'; roomId: string; seat: number; isOriginalHost: boolean; protocolVersion: number; datasetVersion: string }
  | { type: 'snapshot'; snapshot: RoomSnapshot }
  | { type: 'ack'; requestId: string }
  | { type: 'error'; code: ErrorCode; message: string; requestId?: string }
  | { type: 'pong'; serverNow: number };

/** Public room information (GET /api/rooms/:id). Lets the join page check a room before asking for a name. */
export interface RoomSummary {
  roomId: string;
  auctionName: string;
  stage: RoomStage;
  seatsTaken: number;
  capacity: number;
  joinable: boolean;
}

export const SERVER_MESSAGE_TYPES = ['welcome', 'snapshot', 'ack', 'error', 'pong'] as const satisfies readonly ServerMessage['type'][];

export const encodeServerMessage = (m: ServerMessage): string => JSON.stringify(m);

/** Light envelope check for the client. The server is trusted, so only the type is verified. */
export function parseServerMessage(raw: unknown): Result<ServerMessage> {
  if (typeof raw !== 'string') return bad('Server message must be text');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return bad('Server message is not valid JSON');
  }
  if (!isPlainObject(data) || !(SERVER_MESSAGE_TYPES as readonly unknown[]).includes(data.type)) {
    return fail(ErrorCode.UNKNOWN_MESSAGE_TYPE, 'Unknown server message type');
  }
  return ok(data as unknown as ServerMessage);
}

// ---------------------------------------------------------------- helpers

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/** Object whose keys are all in `allowed`. Unknown keys are rejected rather than ignored. */
function exactObject(v: unknown, allowed: readonly string[]): Result<Record<string, unknown>> {
  if (!isPlainObject(v)) return bad('Expected a JSON object');
  const extra = Object.keys(v).filter((k) => !allowed.includes(k));
  if (extra.length) return bad(`Unexpected field(s): ${extra.slice(0, 5).join(', ')}`.slice(0, 160));
  return ok(v);
}

const bad = <T = never>(message: string): Result<T> => fail(ErrorCode.INVALID_MESSAGE, message);
