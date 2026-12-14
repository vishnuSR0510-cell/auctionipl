// End-to-end tests against the real Worker + Durable Object in the local workerd runtime.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/errors';
import { isRoomId, isSessionToken, MAX_CLIENT_MESSAGE_CHARS, type RoomSummary, type SeatGrant } from '../../shared/protocol';
import { generateSessionToken } from '../crypto';
import {
  api, connect, createRoom, joinRoom, newPersistDir, openSocket, removeDir, roomOf, startLocalWorker, type LocalWorker,
} from './harness';

let w: LocalWorker;
beforeAll(async () => { w = await startLocalWorker(newPersistDir()); });
afterAll(async () => { await w?.stop(); if (w) removeDir(w.persistDir); });

type ErrorBody = { error: { code: string; message: string } };

// ======================================================================== creation
describe('room creation', () => {
  it('creates a waiting room with the creator as original host in seat 1', async () => {
    const r = await api<SeatGrant>(w, 'POST', '/api/rooms', { auctionName: '  Office   League ', participantName: 'Asha' });
    expect(r.status).toBe(201);
    expect(isRoomId(r.body.roomId)).toBe(true);
    expect(isSessionToken(r.body.token)).toBe(true);
    expect(r.body.seat).toBe(1);
    const s = await api<RoomSummary>(w, 'GET', `/api/rooms/${r.body.roomId}`);
    expect(s.body).toEqual({ roomId: r.body.roomId, auctionName: 'Office League', stage: 'waiting', seatsTaken: 1, capacity: 10, joinable: true });
    expect(JSON.stringify(s.body)).not.toContain(r.body.token);
  });

  it('gives every room a unique id', async () => {
    const grants = await Promise.all(Array.from({ length: 25 }, (_, i) => createRoom(w, `H${i}`)));
    expect(new Set(grants.map((g) => g.roomId)).size).toBe(25);
  });

  it.each([
    [{ auctionName: '', participantName: 'A' }, 400],
    [{ auctionName: 'X', participantName: '   ' }, 400],
    [{ auctionName: 'X'.repeat(41), participantName: 'A' }, 400],
    [{ auctionName: 'X', participantName: 'A'.repeat(25) }, 400],
    [{ auctionName: 'X', participantName: 'A', isHost: true }, 400],
    [{ auctionName: 'X' }, 400],
  ])('rejects invalid create body %o', async (body, status) => {
    const r = await api<ErrorBody>(w, 'POST', '/api/rooms', body);
    expect(r.status).toBe(status);
    expect(r.body.error.code).toBe(ErrorCode.INVALID_MESSAGE);
  });

  it('rejects wrong content type, bad JSON, oversized bodies, wrong methods and cross-origin calls', async () => {
    expect((await api(w, 'POST', '/api/rooms', 'auctionName=X', { 'Content-Type': 'application/x-www-form-urlencoded' })).status).toBe(400);
    expect((await api(w, 'POST', '/api/rooms', '{not json')).status).toBe(400);
    expect((await api(w, 'POST', '/api/rooms', { auctionName: 'X', participantName: 'A', pad: 'x'.repeat(3000) })).status).toBe(413);
    expect((await api(w, 'GET', '/api/rooms')).status).toBe(405);
    expect((await api(w, 'POST', '/api/rooms', { auctionName: 'X', participantName: 'A' }, { Origin: 'https://evil.example' })).status).toBe(403);
  });
});

// ======================================================================== joining
describe('joining', () => {
  it('joins a waiting room and gets the next seat and its own token', async () => {
    const host = await createRoom(w);
    const r = await api<SeatGrant>(w, 'POST', `/api/rooms/${host.roomId}/join`, { participantName: 'Ravi' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ roomId: host.roomId, seat: 2 });
    expect(isSessionToken(r.body.token)).toBe(true);
    expect(r.body.token).not.toBe(host.token);
    expect((await api<RoomSummary>(w, 'GET', `/api/rooms/${host.roomId}`)).body.seatsTaken).toBe(2);
  });

  it('accepts a lower-case room id typed by a person', async () => {
    const host = await createRoom(w);
    const r = await api<SeatGrant>(w, 'POST', `/api/rooms/${host.roomId.toLowerCase()}/join`, { participantName: 'Ravi' });
    expect(r.status).toBe(201);
    expect(r.body.roomId).toBe(host.roomId);
  });

  it('rejects malformed and unknown room ids', async () => {
    for (const id of ['abc', 'K7MPQ2HXR0', 'K7MPQ2HXRAB', '..%2F..']) {
      expect((await api(w, 'POST', `/api/rooms/${id}/join`, { participantName: 'Ravi' })).status).toBe(404);
    }
    const unknown = await api<ErrorBody>(w, 'POST', '/api/rooms/ZZZZZZZZZZ/join', { participantName: 'Ravi' });
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe(ErrorCode.ROOM_NOT_FOUND);
    expect((await api<ErrorBody>(w, 'GET', '/api/rooms/ZZZZZZZZZZ')).body.error.code).toBe(ErrorCode.ROOM_NOT_FOUND);
  });

  it('rejects invalid participant names', async () => {
    const host = await createRoom(w);
    for (const name of ['', '   ', 'x'.repeat(25), 'a\u0000b', 42]) {
      expect((await api(w, 'POST', `/api/rooms/${host.roomId}/join`, { participantName: name })).status).toBe(400);
    }
  });

  it('rejects a duplicate name in the same room (case-insensitive) but allows it in another room', async () => {
    const host = await createRoom(w, 'Asha');
    const dup = await api<ErrorBody>(w, 'POST', `/api/rooms/${host.roomId}/join`, { participantName: 'ASHA' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe(ErrorCode.NAME_TAKEN);
    const other = await createRoom(w, 'Someone');
    expect((await api(w, 'POST', `/api/rooms/${other.roomId}/join`, { participantName: 'Asha' })).status).toBe(201);
  });

  it('holds exactly 10 participants under concurrent joins and rejects the 11th', async () => {
    const host = await createRoom(w, 'P1');
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) =>
      api<SeatGrant & ErrorBody>(w, 'POST', `/api/rooms/${host.roomId}/join`, { participantName: `Joiner ${i}` })));
    const ok = results.filter((r) => r.status === 201);
    const full = results.filter((r) => r.status === 409);
    expect(ok).toHaveLength(9);
    expect(full).toHaveLength(3);
    expect(full.every((r) => r.body.error.code === ErrorCode.ROOM_FULL)).toBe(true);
    expect(ok.map((r) => r.body.seat).sort((a, b) => a - b)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const eleventh = await api<ErrorBody>(w, 'POST', `/api/rooms/${host.roomId}/join`, { participantName: 'Late' });
    expect(eleventh.status).toBe(409);
    expect(eleventh.body.error.code).toBe(ErrorCode.ROOM_FULL);
    expect((await api<RoomSummary>(w, 'GET', `/api/rooms/${host.roomId}`)).body).toMatchObject({ seatsTaken: 10, joinable: false });
  });
});

// ======================================================================== authentication
describe('WebSocket authentication', () => {
  it('a valid token is welcomed into its own seat and receives a snapshot without any token', async () => {
    const [host, p2] = await roomOf(w, 2);
    const c = await openSocket(w, host.roomId);
    c.hello(p2.token);
    const welcome = await c.next((m) => m.type === 'welcome');
    expect(welcome).toMatchObject({ type: 'welcome', roomId: host.roomId, seat: 2, isOriginalHost: false });
    const snap = await c.snapshot();
    expect(snap.participants.find((p) => p.seat === 2)?.connected).toBe(true);
    const all = JSON.stringify(c.messages);
    expect(all).not.toContain(p2.token);
    expect(all).not.toContain(host.token);
    expect(all).not.toContain('tokenHash');
    c.close();
  });

  it('rejects an unknown token and closes the socket', async () => {
    const [host] = await roomOf(w, 1);
    const c = await openSocket(w, host.roomId);
    c.hello(generateSessionToken());
    expect((await c.error()).code).toBe(ErrorCode.INVALID_SESSION);
    expect((await c.closed).code).toBe(4401);
  });

  it('a token from another room does not work here', async () => {
    const [a] = await roomOf(w, 1);
    const [b] = await roomOf(w, 1);
    const c = await openSocket(w, a.roomId);
    c.hello(b.token);
    expect((await c.error()).code).toBe(ErrorCode.INVALID_SESSION);
    expect((await c.closed).code).toBe(4401);
  });

  it('rejects any message before hello', async () => {
    const [host] = await roomOf(w, 1);
    const c = await openSocket(w, host.roomId);
    c.send({ type: 'start_selection' });
    expect((await c.error()).code).toBe(ErrorCode.INVALID_SESSION);
    expect((await c.closed).code).toBe(4401);
  });

  it('closes an unauthenticated socket that sends garbage', async () => {
    const [host] = await roomOf(w, 1);
    const c = await openSocket(w, host.roomId);
    c.send({ type: 'hello', token: 'short', protocolVersion: 1, datasetVersion: 'x' });
    expect((await c.error()).code).toBe(ErrorCode.INVALID_SESSION);
    expect((await c.closed).code).toBe(1008);
  });

  it('rejects an outdated protocol or dataset version', async () => {
    const [host] = await roomOf(w, 1);
    const a = await openSocket(w, host.roomId);
    a.hello(host.token, { protocolVersion: 999 });
    expect((await a.error()).code).toBe(ErrorCode.PROTOCOL_MISMATCH);
    expect((await a.closed).code).toBe(4426);
    const b = await openSocket(w, host.roomId);
    b.hello(host.token, { datasetVersion: 'ipl2027-282p-184r-00000000' });
    expect((await b.error()).code).toBe(ErrorCode.DATASET_MISMATCH);
    expect((await b.closed).code).toBe(4426);
  });

  it('a second connection with the same token replaces the first (one live socket per seat)', async () => {
    const [host, p2] = await roomOf(w, 2);
    const hostSocket = await connect(w, host);
    const first = await connect(w, p2);
    const second = await connect(w, p2);
    expect((await first.closed).code).toBe(4409);
    const snap = await hostSocket.snapshot((s) => s.participants.filter((p) => p.connected).length === 2);
    expect(snap.participants.map((p) => p.connected)).toEqual([true, true]);
    second.close();
    hostSocket.close();
  });

  it('refuses WebSocket requests without an upgrade and sockets for unknown rooms', async () => {
    const [host] = await roomOf(w, 1);
    expect((await api(w, 'GET', `/api/rooms/${host.roomId}/ws`)).status).toBe(426);
    await expect(openSocket(w, 'ZZZZZZZZZZ')).rejects.toThrow();
  });
});

// ======================================================================== broadcast and connection status
describe('broadcast', () => {
  it('connected participants see joins and connection changes live', async () => {
    const host = await createRoom(w, 'P1');
    const hostSocket = await connect(w, host);
    await hostSocket.snapshot((s) => s.participants.length === 1 && s.participants[0].connected);

    const p2 = await joinRoom(w, host.roomId, 'P2');
    let s = await hostSocket.snapshot((x) => x.participants.length === 2);
    expect(s.participants[1]).toMatchObject({ seat: 2, name: 'P2', connected: false, isHost: false });

    const p2Socket = await connect(w, p2);
    s = await hostSocket.snapshot((x) => x.participants[1]?.connected === true);
    expect(s.hostSeat).toBe(1);

    p2Socket.close();
    s = await hostSocket.snapshot((x) => x.participants[1]?.connected === false);
    expect(s.participants[1].connected).toBe(false);
    hostSocket.close();
  });

  it('snapshot revisions only increase', async () => {
    const host = await createRoom(w, 'P1');
    const c = await connect(w, host);
    await joinRoom(w, host.roomId, 'P2');
    await joinRoom(w, host.roomId, 'P3');
    await c.snapshot((s) => s.participants.length === 3);
    const revs = c.messages.flatMap((m) => (m.type === 'snapshot' ? [m.snapshot.revision] : []));
    expect(revs.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < revs.length; i++) expect(revs[i]).toBeGreaterThan(revs[i - 1]);
    c.close();
  });
});

// ======================================================================== host management
describe('host management', () => {
  it('temporary host goes to the lowest connected seat and returns to the original host on reconnect', async () => {
    const [host, p2, p3] = await roomOf(w, 3);
    const c1 = await connect(w, host);
    const c2 = await connect(w, p2);
    const c3 = await connect(w, p3);
    await c3.snapshot((s) => s.participants.every((p) => p.connected));

    c1.close();
    let s = await c3.snapshot((x) => !x.participants[0].connected);
    expect(s.hostSeat).toBe(2);
    expect(s.originalHostSeat).toBe(1);
    expect(s.participants[1].isHost).toBe(true);
    expect(s.participants[0].isOriginalHost).toBe(true);

    c2.close();
    s = await c3.snapshot((x) => !x.participants[1].connected);
    expect(s.hostSeat).toBe(3);

    const back = await connect(w, host);
    expect(back.messages.find((m) => m.type === 'welcome')).toMatchObject({ seat: 1, isOriginalHost: true });
    s = await c3.snapshot((x) => x.participants[0].connected);
    expect(s.hostSeat).toBe(1);
    expect(s.participants[2].isHost).toBe(false);
    back.close();
    c3.close();
  });

  it('only the original host can start selection, and only with 10 participants', async () => {
    const grants = await roomOf(w, 10);
    const [host, p2] = grants;
    const c2 = await connect(w, p2);
    c2.send({ type: 'start_selection', requestId: 'r1' });
    // Original host is not connected, so seat 2 is temporary host — still not allowed.
    let err = await c2.error();
    expect(err).toMatchObject({ code: ErrorCode.NOT_ORIGINAL_HOST, requestId: 'r1' });

    const c1 = await connect(w, host);
    c2.send({ type: 'start_selection' });
    err = await c2.error();
    expect(err.code).toBe(ErrorCode.NOT_ORIGINAL_HOST);

    c1.send({ type: 'start_selection', requestId: 'go' });
    expect(await c1.next((m) => m.type === 'ack')).toEqual({ type: 'ack', requestId: 'go' });
    const s = await c2.snapshot((x) => x.stage === 'selecting');
    expect(s.stage).toBe('selecting');

    c1.send({ type: 'start_selection' });
    expect((await c1.error()).code).toBe(ErrorCode.INVALID_TRANSITION);
    c1.close();
    c2.close();
  });

  it('the original host cannot start selection with fewer than 10 participants', async () => {
    const [host] = await roomOf(w, 9);
    const c = await connect(w, host);
    c.send({ type: 'start_selection' });
    expect((await c.error()).code).toBe(ErrorCode.NOT_ENOUGH_PARTICIPANTS);
    c.close();
  });

  it('a room that has left the lobby rejects new participants', async () => {
    const grants = await roomOf(w, 10);
    const c = await connect(w, grants[0]);
    c.send({ type: 'start_selection' });
    await c.snapshot((s) => s.stage === 'selecting');
    const r = await api<ErrorBody>(w, 'POST', `/api/rooms/${grants[0].roomId}/join`, { participantName: 'Late' });
    expect(r.status).toBe(409);
    // The stage is checked before capacity, so a started room reports "not joinable" rather than "full".
    expect(r.body.error.code).toBe(ErrorCode.ROOM_NOT_JOINABLE);
    expect((await api<RoomSummary>(w, 'GET', `/api/rooms/${grants[0].roomId}`)).body).toMatchObject({ stage: 'selecting', joinable: false });
    c.close();
  });
});

// ======================================================================== invalid messages
describe('invalid messages from an authenticated participant', () => {
  it('are rejected with a specific error and the connection survives a few of them', async () => {
    const [host] = await roomOf(w, 1);
    const c = await connect(w, host);
    c.send('{not json');
    expect((await c.error()).code).toBe(ErrorCode.INVALID_MESSAGE);
    c.send({ type: 'take_over_room' });
    expect((await c.error()).code).toBe(ErrorCode.UNKNOWN_MESSAGE_TYPE);
    c.send({ type: 'ping', isHost: true });
    expect((await c.error()).code).toBe(ErrorCode.INVALID_MESSAGE);
    c.send(JSON.stringify({ type: 'ping', requestId: 'x'.repeat(MAX_CLIENT_MESSAGE_CHARS) }));
    expect((await c.error()).code).toBe(ErrorCode.MESSAGE_TOO_LARGE);
    c.send({ type: 'ping' });
    expect((await c.next((m) => m.type === 'pong')).type).toBe('pong');
    c.close();
  });

  it('closes the connection after repeated invalid messages', async () => {
    const [host] = await roomOf(w, 1);
    const c = await connect(w, host);
    for (let i = 0; i < 5; i++) c.send('garbage');
    expect((await c.closed).code).toBe(1008);
  });

  it('rejects binary frames', async () => {
    const [host] = await roomOf(w, 1);
    const c = await connect(w, host);
    c.ws.send(new Uint8Array([1, 2, 3]));
    expect((await c.error()).code).toBe(ErrorCode.INVALID_MESSAGE);
    c.close();
  });

  it('refuses later-stage actions in the waiting lobby and changes nothing', async () => {
    const [host] = await roomOf(w, 1);
    const c = await connect(w, host);
    const before = await c.snapshot();
    for (const [m, expected] of [
      [{ type: 'select_number', number: 1 }, ErrorCode.WRONG_STAGE],
      [{ type: 'start_auction' }, ErrorCode.INVALID_TRANSITION],
      [{ type: 'bid', playerId: '002-daryl-mitchell', amountLakh: 200 }, ErrorCode.WRONG_STAGE],
      [{ type: 'advance', playerId: '002-daryl-mitchell' }, ErrorCode.WRONG_STAGE],
      [{ type: 'set_playing_xi', playerIds: [] }, ErrorCode.WRONG_STAGE],
    ] as const) {
      c.send(m);
      expect((await c.error()).code).toBe(expected);
    }
    c.send({ type: 'hello', token: host.token, protocolVersion: 1, datasetVersion: before.datasetVersion });
    expect((await c.error()).code).toBe(ErrorCode.INVALID_MESSAGE);
    const summary = await api<RoomSummary>(w, 'GET', `/api/rooms/${host.roomId}`);
    expect(summary.body).toMatchObject({ stage: 'waiting', seatsTaken: 1 });
    c.close();
  });
});
