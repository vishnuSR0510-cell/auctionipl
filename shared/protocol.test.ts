import { describe, expect, it } from 'vitest';
import { ErrorCode } from './errors';
import {
  cleanName, CLIENT_MESSAGE_TYPES, encodeServerMessage, isRoomId, MAX_CLIENT_MESSAGE_CHARS, normaliseRoomId,
  parseClientMessage, parseCreateRoomRequest, parseJoinRoomRequest, parseServerMessage,
} from './protocol';

const TOKEN = 'A'.repeat(40) + '_-9'; // 43 base64url chars
const send = (o: unknown) => parseClientMessage(JSON.stringify(o));
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'OK' : r.error!.code);

describe('client messages — valid shapes', () => {
  it.each([
    { type: 'hello', token: TOKEN, protocolVersion: 1, datasetVersion: 'ipl2027-282p-183r-b2edc114' },
    { type: 'ping' },
    { type: 'start_selection' },
    { type: 'select_number', number: 1 },
    { type: 'select_number', number: 10 },
    { type: 'start_auction' },
    { type: 'bid', playerId: '002-daryl-mitchell', amountLakh: 200 },
    { type: 'advance', playerId: '002-daryl-mitchell' },
    { type: 'set_playing_xi', playerIds: ['ret27-csk-ruturaj-gaikwad', '002-daryl-mitchell'] },
    { type: 'set_playing_xi', playerIds: [] },
    { type: 'set_playing_xi', playerIds: ['p-1', 'p-2'], captainId: 'p-2', viceCaptainId: null, roles: ['WK', null] },
    { type: 'hold' },
    { type: 'resume' },
    { type: 'ping', requestId: 'r-1_a' },
  ])('accepts %o', (m) => {
    const r = send(m);
    expect(r).toEqual({ ok: true, value: m });
  });

  it('the protocol defines exactly these client message types', () => {
    expect([...CLIENT_MESSAGE_TYPES].sort()).toEqual(['advance', 'bid', 'hello', 'hold', 'ping', 'resume', 'select_number', 'set_playing_xi', 'start_auction', 'start_selection']);
  });
});

describe('client messages — rejected input', () => {
  it('rejects non-text frames, bad JSON and non-objects', () => {
    expect(code(parseClientMessage(new ArrayBuffer(4)))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(parseClientMessage('{nope'))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(parseClientMessage('[]'))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(parseClientMessage('null'))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(parseClientMessage('"bid"'))).toBe(ErrorCode.INVALID_MESSAGE);
  });

  it('rejects oversized frames before parsing', () => {
    const big = JSON.stringify({ type: 'ping', requestId: 'x'.repeat(MAX_CLIENT_MESSAGE_CHARS) });
    expect(code(parseClientMessage(big))).toBe(ErrorCode.MESSAGE_TOO_LARGE);
  });

  it('rejects unknown types, including inherited property names', () => {
    expect(code(send({ type: 'sell_player' }))).toBe(ErrorCode.UNKNOWN_MESSAGE_TYPE);
    expect(code(send({ type: 'toString' }))).toBe(ErrorCode.UNKNOWN_MESSAGE_TYPE);
    expect(code(send({ type: '__proto__' }))).toBe(ErrorCode.UNKNOWN_MESSAGE_TYPE);
    expect(code(send({}))).toBe(ErrorCode.UNKNOWN_MESSAGE_TYPE);
  });

  it('rejects unexpected fields (e.g. a client trying to set its own franchise or purse)', () => {
    expect(code(send({ type: 'bid', playerId: '002-daryl-mitchell', amountLakh: 200, franchise: 'MI' }))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(send({ type: 'ping', purseLakh: 99999 }))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(parseClientMessage('{"type":"ping","__proto__":{"isHost":true}}'))).toBe(ErrorCode.INVALID_MESSAGE);
  });

  it.each([0, 11, -1, 1.5, '3', null])('rejects lucky number %s', (n) => {
    expect(code(send({ type: 'select_number', number: n }))).toBe(ErrorCode.INVALID_MESSAGE);
  });

  it.each([0, -30, 200.5, '200', null, 2 ** 53])('rejects bid amount %s', (a) => {
    expect(code(send({ type: 'bid', playerId: '002-daryl-mitchell', amountLakh: a }))).toBe(ErrorCode.INVALID_MESSAGE);
  });

  it.each(['', 'DROP TABLE', '../etc', 'A'.repeat(81), 42])('rejects player id %o', (id) => {
    expect(code(send({ type: 'advance', playerId: id }))).toBe(ErrorCode.INVALID_MESSAGE);
  });

  it('rejects a missing required field', () => {
    expect(code(send({ type: 'bid', amountLakh: 200 }))).toBe(ErrorCode.INVALID_MESSAGE);
  });

  it('rejects a playing XI that is too long, has duplicates or bad ids', () => {
    const ids = Array.from({ length: 12 }, (_, i) => `p-${i}`);
    expect(code(send({ type: 'set_playing_xi', playerIds: ids }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(send({ type: 'set_playing_xi', playerIds: ['p-1', 'p-1'] }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(send({ type: 'set_playing_xi', playerIds: ['P 1'] }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(send({ type: 'set_playing_xi', playerIds: 'p-1' }))).toBe(ErrorCode.INVALID_PLAYING_XI);
  });

  it('rejects a captain or vice-captain outside the XI or the same for both, and bad roles', () => {
    const ids = ['p-1', 'p-2'];
    expect(code(send({ type: 'set_playing_xi', playerIds: ids, captainId: 'p-3' }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(send({ type: 'set_playing_xi', playerIds: ids, viceCaptainId: 7 }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(send({ type: 'set_playing_xi', playerIds: ids, captainId: 'p-1', viceCaptainId: 'p-1' }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(send({ type: 'set_playing_xi', playerIds: ids, roles: ['BAT'] }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(send({ type: 'set_playing_xi', playerIds: ids, roles: ['BAT', 'KEEPER'] }))).toBe(ErrorCode.INVALID_PLAYING_XI);
    expect(code(send({ type: 'set_playing_xi', playerIds: ids, roles: 'BAT' }))).toBe(ErrorCode.INVALID_PLAYING_XI);
  });

  it('hold and resume carry no fields', () => {
    expect(code(send({ type: 'hold', seconds: 30 }))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(send({ type: 'resume', isHost: true }))).toBe(ErrorCode.INVALID_MESSAGE);
  });

  it('rejects a malformed session token or requestId', () => {
    expect(code(send({ type: 'hello', token: 'short', protocolVersion: 1, datasetVersion: 'x' }))).toBe(ErrorCode.INVALID_SESSION);
    expect(code(send({ type: 'hello', token: TOKEN + '=', protocolVersion: 1, datasetVersion: 'x' }))).toBe(ErrorCode.INVALID_SESSION);
    expect(code(send({ type: 'ping', requestId: 'has space' }))).toBe(ErrorCode.INVALID_MESSAGE);
    expect(code(send({ type: 'ping', requestId: 7 }))).toBe(ErrorCode.INVALID_MESSAGE);
  });
});

describe('room ids and names', () => {
  it('room ids use 10 unambiguous characters; typed ids are trimmed and upper-cased', () => {
    expect(isRoomId('K7MPQ2HXRA')).toBe(true);
    expect(isRoomId('K7MPQ2HXR0')).toBe(false); // 0 excluded
    expect(isRoomId('K7MPQ2HXRI')).toBe(false); // I excluded
    expect(isRoomId('K7MPQ2HXR')).toBe(false); // too short
    expect(isRoomId('K7MPQ2HXRAB')).toBe(false); // too long
    expect(normaliseRoomId('  k7mpq2hxra ')).toBe('K7MPQ2HXRA');
    expect(normaliseRoomId('k7-mpq2hxr')).toBeNull();
    expect(normaliseRoomId(123456)).toBeNull();
  });

  it('cleans names: trims, collapses spaces, enforces length and forbids control characters', () => {
    expect(cleanName('  Vishnu   C  ', 24)).toEqual({ ok: true, value: 'Vishnu C' });
    expect(cleanName('   ', 24).ok).toBe(false);
    expect(cleanName('x'.repeat(25), 24).ok).toBe(false);
    expect(cleanName('x'.repeat(24), 24).ok).toBe(true);
    expect(cleanName('a\u0000b', 24).ok).toBe(false);
    expect(cleanName('a‮b', 24).ok).toBe(false); // right-to-left override
    expect(cleanName('அருண்', 24).ok).toBe(true);
  });

  it('validates create / join request bodies strictly', () => {
    expect(parseCreateRoomRequest({ auctionName: ' Office League ', participantName: 'Asha' }))
      .toEqual({ ok: true, value: { auctionName: 'Office League', participantName: 'Asha' } });
    expect(parseCreateRoomRequest({ auctionName: 'X', participantName: 'Asha', isHost: true }).ok).toBe(false);
    expect(parseCreateRoomRequest({ auctionName: 'x'.repeat(41), participantName: 'Asha' }).ok).toBe(false);
    expect(parseJoinRoomRequest({ participantName: 'Ravi' })).toEqual({ ok: true, value: { participantName: 'Ravi' } });
    expect(parseJoinRoomRequest({}).ok).toBe(false);
    expect(parseJoinRoomRequest(null).ok).toBe(false);
  });
});

describe('server messages', () => {
  it('round-trips through encode / parse', () => {
    const m = { type: 'error', code: ErrorCode.NUMBER_TAKEN, message: 'Taken', requestId: 'r1' } as const;
    expect(parseServerMessage(encodeServerMessage(m))).toEqual({ ok: true, value: m });
  });

  it('rejects unknown server message types', () => {
    expect(code(parseServerMessage('{"type":"hack"}'))).toBe(ErrorCode.UNKNOWN_MESSAGE_TYPE);
    expect(code(parseServerMessage('nope'))).toBe(ErrorCode.INVALID_MESSAGE);
  });
});

describe('requestIdOf', () => {
  it('reads a well-formed requestId from a rejected frame, and nothing else', async () => {
    const { requestIdOf } = await import('./protocol');
    expect(requestIdOf(JSON.stringify({ type: 'bid', requestId: 'r7', franchise: 'MI' }))).toBe('r7');
    expect(requestIdOf(JSON.stringify({ type: 'bid', requestId: 'bad id!' }))).toBeUndefined();
    expect(requestIdOf('{nope')).toBeUndefined();
    expect(requestIdOf(JSON.stringify([{ requestId: 'r1' }]))).toBeUndefined();
    expect(requestIdOf(new ArrayBuffer(2))).toBeUndefined();
  });
});
