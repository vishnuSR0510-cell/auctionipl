// HTTP routing and input validation for the Worker. All room state lives in RoomDurableObject.
//
//   POST /api/rooms               { auctionName, participantName }  → 201 { roomId, token, seat }
//   GET  /api/rooms/:roomId                                          → 200 RoomSummary
//   POST /api/rooms/:roomId/join  { participantName }                → 201 { roomId, token, seat }
//   GET  /api/rooms/:roomId/ws    (WebSocket upgrade; authenticate with a "hello" message)
//   GET  /api/rooms/:roomId/history  Authorization: Bearer <token>  → 200 HistoryResponse (participants only)
//
// Per-IP rate limits (429 RATE_LIMITED): creating rooms uses CREATE_LIMITER; reading a room, joining and the
// history use ROOM_LIMITER. WebSocket upgrades are not limited here (the room caps sockets and limits messages).
// Room ids are validated here, before any Durable Object is addressed, so junk ids never reach storage.

import { ErrorCode, type ErrorCode as Code, type Result } from '../shared/errors';
import { isSessionToken, normaliseRoomId, parseCreateRoomRequest, parseJoinRoomRequest } from '../shared/protocol';
import { generateRoomId, hashToken } from './crypto';

/** Largest accepted JSON request body, in bytes. Names are short; anything bigger is not a real request. */
export const MAX_BODY_BYTES = 2048;
const CREATE_ATTEMPTS = 5;

const STATUS: Partial<Record<Code, number>> = {
  [ErrorCode.INVALID_MESSAGE]: 400,
  [ErrorCode.MESSAGE_TOO_LARGE]: 413,
  [ErrorCode.ROOM_NOT_FOUND]: 404,
  [ErrorCode.ROOM_FULL]: 409,
  [ErrorCode.ROOM_NOT_JOINABLE]: 409,
  [ErrorCode.NAME_TAKEN]: 409,
  [ErrorCode.INVALID_SESSION]: 401,
  [ErrorCode.RATE_LIMITED]: 429,
};

/** Client address as Cloudflare reports it; every local request shares one key. Never logged. */
const clientKey = (request: Request) => request.headers.get('CF-Connecting-IP') ?? 'local';

/** True when this client is over `limiter`'s budget. */
async function limited(limiter: RateLimit, request: Request): Promise<boolean> {
  const { success } = await limiter.limit({ key: clientKey(request) });
  return !success;
}

const tooMany = () => errorResponse(ErrorCode.RATE_LIMITED, 'Too many requests; please wait a minute and try again');

/** Session token from "Authorization: Bearer <token>". Tokens never travel in URLs. */
function bearerToken(request: Request): string | null {
  const m = /^Bearer ([A-Za-z0-9_-]+)$/.exec(request.headers.get('Authorization') ?? '');
  return m && isSessionToken(m[1]) ? m[1] : null;
}

const SECURITY_HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS } });
}

export const errorResponse = (code: Code, message: string, status?: number) => json({ error: { code, message } }, status ?? STATUS[code] ?? 400);

function fromResult<T>(r: Result<T>, okStatus = 200): Response {
  return r.ok ? json(r.value, okStatus) : errorResponse(r.error.code, r.error.message);
}

/** Browsers send Origin on cross-site requests; only same-origin calls are accepted. Non-browser clients send none. */
function crossOrigin(request: Request, url: URL): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  try {
    return new URL(origin).host !== url.host;
  } catch {
    return true;
  }
}

async function readJson(request: Request): Promise<Result<unknown>> {
  const type = request.headers.get('Content-Type') ?? '';
  if (!/^application\/json\b/i.test(type)) return { ok: false, error: { code: ErrorCode.INVALID_MESSAGE, message: 'Content-Type must be application/json' } };
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BODY_BYTES) return { ok: false, error: { code: ErrorCode.MESSAGE_TOO_LARGE, message: 'Request body too large' } };
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return { ok: false, error: { code: ErrorCode.MESSAGE_TOO_LARGE, message: 'Request body too large' } };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, error: { code: ErrorCode.INVALID_MESSAGE, message: 'Body is not valid JSON' } };
  }
}

const roomStub = (env: Env, roomId: string) => env.ROOMS.get(env.ROOMS.idFromName(roomId));

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean); // ["api","rooms",":id",...]
  if (parts[0] !== 'api' || parts[1] !== 'rooms') return errorResponse(ErrorCode.ROOM_NOT_FOUND, 'Not found', 404);
  if (crossOrigin(request, url)) return errorResponse(ErrorCode.INVALID_MESSAGE, 'Cross-origin requests are not allowed', 403);

  // POST /api/rooms
  if (parts.length === 2) {
    if (request.method !== 'POST') return errorResponse(ErrorCode.INVALID_MESSAGE, 'Method not allowed', 405);
    if (await limited(env.CREATE_LIMITER, request)) return tooMany();
    const body = await readJson(request);
    if (!body.ok) return fromResult(body);
    const req = parseCreateRoomRequest(body.value);
    if (!req.ok) return fromResult(req);
    for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt++) {
      const roomId = generateRoomId();
      const r = await roomStub(env, roomId).create(roomId, req.value.auctionName, req.value.participantName);
      if (r.ok || r.error.code !== ErrorCode.ROOM_EXISTS) return fromResult(r, 201);
    }
    return errorResponse(ErrorCode.ROOM_EXISTS, 'Could not allocate a room id; please try again', 503);
  }

  const roomId = normaliseRoomId(parts[2]);
  if (!roomId) return errorResponse(ErrorCode.ROOM_NOT_FOUND, 'Invalid room id', 404);
  const stub = roomStub(env, roomId);
  const isSocket = parts.length === 4 && parts[3] === 'ws';
  if (!isSocket && await limited(env.ROOM_LIMITER, request)) return tooMany();

  // GET /api/rooms/:id
  if (parts.length === 3) {
    if (request.method !== 'GET') return errorResponse(ErrorCode.INVALID_MESSAGE, 'Method not allowed', 405);
    return fromResult(await stub.summary());
  }

  // POST /api/rooms/:id/join
  if (parts.length === 4 && parts[3] === 'join') {
    if (request.method !== 'POST') return errorResponse(ErrorCode.INVALID_MESSAGE, 'Method not allowed', 405);
    const body = await readJson(request);
    if (!body.ok) return fromResult(body);
    const req = parseJoinRoomRequest(body.value);
    if (!req.ok) return fromResult(req);
    return fromResult(await stub.join(req.value.participantName), 201);
  }

  // GET /api/rooms/:id/history
  if (parts.length === 4 && parts[3] === 'history') {
    if (request.method !== 'GET') return errorResponse(ErrorCode.INVALID_MESSAGE, 'Method not allowed', 405);
    const token = bearerToken(request);
    if (!token) return errorResponse(ErrorCode.INVALID_SESSION, 'Send your session token as "Authorization: Bearer <token>"', 401);
    return fromResult(await stub.history(await hashToken(token)));
  }

  // GET /api/rooms/:id/ws
  if (parts.length === 4 && parts[3] === 'ws') {
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return errorResponse(ErrorCode.INVALID_MESSAGE, 'Expected a WebSocket upgrade', 426);
    }
    return stub.fetch(request);
  }

  return errorResponse(ErrorCode.ROOM_NOT_FOUND, 'Not found', 404);
}
