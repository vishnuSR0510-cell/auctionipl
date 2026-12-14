// HTTP client for the room Worker (Stage 2 contract, see worker/router.ts).
// Validation reuses shared/protocol.ts, so the browser applies exactly the server's rules before sending —
// purely for fast feedback. The server re-validates everything and stays the authority.

import { ErrorCode } from '../../shared/errors';
import {
  isRoomId, isSessionToken, normaliseRoomId, parseCreateRoomRequest, parseJoinRoomRequest,
  type HistoryResponse, type RoomSummary, type SeatGrant,
} from '../../shared/protocol';
import { PARTICIPANTS_PER_ROOM } from '../../shared/rules';

/** Server error codes plus the two failures that only exist on the client side. */
export type ApiErrorCode = ErrorCode | 'NETWORK_ERROR' | 'BAD_RESPONSE';

export interface ApiError {
  code: ApiErrorCode;
  /** Text suitable for showing to the user. */
  message: string;
  /** HTTP status, or 0 when the request never reached the server. */
  status: number;
  /** Which form field the problem belongs to, when known. */
  field?: 'auctionName' | 'participantName' | 'roomId';
}

export type ApiResult<T> = { ok: true; value: T } | { ok: false; error: ApiError };

const fail = (code: ApiErrorCode, message: string, status = 0, field?: ApiError['field']): ApiResult<never> =>
  ({ ok: false, error: field ? { code, message, status, field } : { code, message, status } });

/** Friendly wording for the server codes a person can actually run into while creating or joining. */
const FRIENDLY: Partial<Record<ApiErrorCode, { message: string; field?: ApiError['field'] }>> = {
  [ErrorCode.ROOM_NOT_FOUND]: { message: 'No auction room has that ID. Check the ID and try again.', field: 'roomId' },
  [ErrorCode.ROOM_FULL]: { message: `This room already has all ${PARTICIPANTS_PER_ROOM} participants.`, field: 'roomId' },
  [ErrorCode.ROOM_NOT_JOINABLE]: { message: 'This auction has already started, so no one else can join.', field: 'roomId' },
  [ErrorCode.NAME_TAKEN]: { message: 'Someone in this room already uses that name. Please choose another.', field: 'participantName' },
  [ErrorCode.MESSAGE_TOO_LARGE]: { message: 'That request was too large.' },
  [ErrorCode.RATE_LIMITED]: { message: 'Too many requests from this network. Please wait a minute and try again.' },
  NETWORK_ERROR: { message: 'Could not reach the auction server. Check that it is running and try again.' },
  BAD_RESPONSE: { message: 'The auction server sent an unexpected reply. Please try again.' },
};

export function friendlyError(code: ApiErrorCode, serverMessage: string, status: number): ApiError {
  const f = FRIENDLY[code];
  return { code, message: f?.message ?? serverMessage, status, ...(f?.field ? { field: f.field } : {}) };
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface RoomApiOptions {
  /** Origin of the Worker. Empty string = same origin as the page (the Vite dev proxy forwards /api). */
  baseUrl?: string;
  fetch?: FetchLike;
}

export class RoomApi {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;

  constructor(opts: RoomApiOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? '').replace(/\/$/, '');
    // Call fetch through globalThis so it is never invoked with the wrong `this` (an "Illegal invocation" in browsers).
    this.fetchImpl = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  async createRoom(input: { auctionName: unknown; participantName: unknown }): Promise<ApiResult<SeatGrant>> {
    const req = parseCreateRoomRequest({ auctionName: input.auctionName, participantName: input.participantName });
    if (!req.ok) return fail(ErrorCode.INVALID_MESSAGE, req.error.message, 0);
    return this.post('/api/rooms', req.value, isSeatGrant);
  }

  async joinRoom(roomIdInput: unknown, participantName: unknown): Promise<ApiResult<SeatGrant>> {
    const roomId = normaliseRoomId(roomIdInput);
    if (!roomId) return fail(ErrorCode.ROOM_NOT_FOUND, 'Room IDs are 10 letters and numbers, for example K7MPQ2HXRA.', 0, 'roomId');
    const req = parseJoinRoomRequest({ participantName });
    if (!req.ok) return fail(ErrorCode.INVALID_MESSAGE, req.error.message, 0, 'participantName');
    const r = await this.post(`/api/rooms/${roomId}/join`, req.value, isSeatGrant);
    if (r.ok && r.value.roomId !== roomId) return fail('BAD_RESPONSE', FRIENDLY.BAD_RESPONSE!.message, 201);
    return r;
  }

  async getRoom(roomIdInput: unknown): Promise<ApiResult<RoomSummary>> {
    const roomId = normaliseRoomId(roomIdInput);
    if (!roomId) return fail(ErrorCode.ROOM_NOT_FOUND, 'Room IDs are 10 letters and numbers, for example K7MPQ2HXRA.', 0, 'roomId');
    return this.request(`/api/rooms/${roomId}`, { method: 'GET' }, isRoomSummary);
  }

  /** Full auction history. The token goes in the Authorization header, never in the URL. */
  async getHistory(roomIdInput: unknown, token: string): Promise<ApiResult<HistoryResponse>> {
    const roomId = normaliseRoomId(roomIdInput);
    if (!roomId) return fail(ErrorCode.ROOM_NOT_FOUND, 'Invalid room ID', 0, 'roomId');
    if (!isSessionToken(token)) return fail(ErrorCode.INVALID_SESSION, 'This device has no valid seat for the room', 0);
    const r = await this.request(`/api/rooms/${roomId}/history`, { method: 'GET', headers: { Authorization: `Bearer ${token}` } }, isHistory);
    if (r.ok && r.value.roomId !== roomId) return fail('BAD_RESPONSE', FRIENDLY.BAD_RESPONSE!.message, 200);
    return r;
  }

  private post<T>(path: string, body: unknown, guard: (v: unknown) => v is T): Promise<ApiResult<T>> {
    return this.request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, guard);
  }

  private async request<T>(path: string, init: RequestInit, guard: (v: unknown) => v is T): Promise<ApiResult<T>> {
    let res: Response;
    try {
      res = await this.fetchImpl(this.baseUrl + path, { ...init, credentials: 'same-origin', cache: 'no-store' });
    } catch {
      return { ok: false, error: friendlyError('NETWORK_ERROR', '', 0) };
    }
    let body: unknown = null;
    try { body = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) {
      const e = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
      if (e && typeof e.code === 'string' && typeof e.message === 'string') {
        return { ok: false, error: friendlyError(e.code as ApiErrorCode, e.message, res.status) };
      }
      // A proxy error page or a stopped Worker behind the dev proxy: treat as unreachable.
      return { ok: false, error: friendlyError(res.status >= 500 ? 'NETWORK_ERROR' : 'BAD_RESPONSE', '', res.status) };
    }
    if (!guard(body)) return { ok: false, error: friendlyError('BAD_RESPONSE', '', res.status) };
    return { ok: true, value: body };
  }
}

function isSeatGrant(v: unknown): v is SeatGrant {
  const g = v as Partial<SeatGrant> | null;
  return !!g && isRoomId(g.roomId) && isSessionToken(g.token) && Number.isInteger(g.seat)
    && (g.seat as number) >= 1 && (g.seat as number) <= PARTICIPANTS_PER_ROOM;
}

function isRoomSummary(v: unknown): v is RoomSummary {
  const s = v as Partial<RoomSummary> | null;
  return !!s && isRoomId(s.roomId) && typeof s.auctionName === 'string' && typeof s.stage === 'string'
    && Number.isInteger(s.seatsTaken) && Number.isInteger(s.capacity) && typeof s.joinable === 'boolean';
}

function isHistory(v: unknown): v is HistoryResponse {
  const h = v as Partial<HistoryResponse> | null;
  return !!h && isRoomId(h.roomId) && typeof h.stage === 'string' && Array.isArray(h.lots) && (h.final === null || typeof h.final === 'object');
}
