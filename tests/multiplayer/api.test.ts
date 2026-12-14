// RoomApi against the real Worker + Durable Object in the local workerd runtime.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorCode } from '../../shared/errors';
import { isRoomId, isSessionToken } from '../../shared/protocol';
import { RoomApi } from '../../src/multiplayer/api';
import { connect, newPersistDir, removeDir, startLocalWorker, type LocalWorker } from '../../worker/test/harness';

let w: LocalWorker;
let api: RoomApi;
let calls = 0;
beforeAll(async () => {
  w = await startLocalWorker(newPersistDir());
  // Real fetch, only counted — used to prove client-side validation sends nothing.
  api = new RoomApi({ baseUrl: w.url.origin, fetch: (i, init) => { calls++; return fetch(i, init); } });
});
afterAll(async () => { await w?.stop(); if (w) removeDir(w.persistDir); });

async function fullRoom(): Promise<string> {
  const host = await api.createRoom({ auctionName: 'Full', participantName: 'P1' });
  if (!host.ok) throw new Error(host.error.message);
  for (let i = 2; i <= 10; i++) {
    const j = await api.joinRoom(host.value.roomId, `P${i}`);
    if (!j.ok) throw new Error(j.error.message);
  }
  return host.value.roomId;
}

describe('RoomApi.createRoom', () => {
  it('creates a room and returns a valid seat grant for seat 1', async () => {
    const r = await api.createRoom({ auctionName: '  Office League ', participantName: ' Asha ' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(isRoomId(r.value.roomId)).toBe(true);
    expect(isSessionToken(r.value.token)).toBe(true);
    expect(r.value.seat).toBe(1);
    const summary = await api.getRoom(r.value.roomId);
    expect(summary.ok && summary.value).toMatchObject({ auctionName: 'Office League', seatsTaken: 1, stage: 'waiting' });
  });

  it.each([
    [{ auctionName: '', participantName: 'A' }],
    [{ auctionName: '   ', participantName: 'A' }],
    [{ auctionName: 'X', participantName: '' }],
    [{ auctionName: 'X'.repeat(41), participantName: 'A' }],
    [{ auctionName: 'X', participantName: 'A'.repeat(25) }],
  ])('rejects %o before sending anything', async (input) => {
    const before = calls;
    const r = await api.createRoom(input);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error.code).toBe(ErrorCode.INVALID_MESSAGE);
    expect(calls).toBe(before);
  });

  it('reports an unreachable server as a network error', async () => {
    const dead = new RoomApi({ baseUrl: 'http://127.0.0.1:1' });
    const r = await dead.createRoom({ auctionName: 'X', participantName: 'A' });
    expect(!r.ok && r.error).toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    expect(!r.ok && r.error.message).toMatch(/could not reach/i);
  });
});

describe('RoomApi.joinRoom', () => {
  it('joins and gets the next seat; lower-case IDs are accepted', async () => {
    const host = await api.createRoom({ auctionName: 'J', participantName: 'Host' });
    if (!host.ok) throw new Error();
    const r = await api.joinRoom(host.value.roomId.toLowerCase(), 'Ravi');
    expect(r.ok && r.value).toMatchObject({ roomId: host.value.roomId, seat: 2 });
  });

  it('room full', async () => {
    const roomId = await fullRoom();
    const r = await api.joinRoom(roomId, 'Eleven');
    expect(!r.ok && r.error).toMatchObject({ code: ErrorCode.ROOM_FULL, status: 409, field: 'roomId' });
    expect(!r.ok && r.error.message).toMatch(/all 10 participants/);
  });

  it('room not found', async () => {
    const r = await api.joinRoom('ZZZZZZZZZZ', 'Ravi');
    expect(!r.ok && r.error).toMatchObject({ code: ErrorCode.ROOM_NOT_FOUND, status: 404, field: 'roomId' });
  });

  it('duplicate name (case-insensitive)', async () => {
    const host = await api.createRoom({ auctionName: 'D', participantName: 'Asha' });
    if (!host.ok) throw new Error();
    const r = await api.joinRoom(host.value.roomId, 'ASHA');
    expect(!r.ok && r.error).toMatchObject({ code: ErrorCode.NAME_TAKEN, status: 409, field: 'participantName' });
  });

  it('room already started', async () => {
    const host = await api.createRoom({ auctionName: 'S', participantName: 'P1' });
    if (!host.ok) throw new Error();
    for (let i = 2; i <= 10; i++) await api.joinRoom(host.value.roomId, `P${i}`);
    const c = await connect(w, host.value);
    c.send({ type: 'start_selection' });
    await c.snapshot((s) => s.stage === 'selecting');
    c.close();
    const r = await api.joinRoom(host.value.roomId, 'Late');
    expect(!r.ok && r.error).toMatchObject({ code: ErrorCode.ROOM_NOT_JOINABLE, status: 409 });
    expect(!r.ok && r.error.message).toMatch(/already started/);
  });

  it('invalid room ID format is rejected without a request', async () => {
    const before = calls;
    for (const id of ['', 'abc', 'K7MPQ2HXR0', 42]) {
      const r = await api.joinRoom(id, 'Ravi');
      expect(!r.ok && r.error.field).toBe('roomId');
    }
    expect(calls).toBe(before);
  });

  it('invalid participant name is rejected without a request', async () => {
    const before = calls;
    const r = await api.joinRoom('K7MPQ2HXRA', '   ');
    expect(!r.ok && r.error.field).toBe('participantName');
    expect(calls).toBe(before);
  });
});

describe('RoomApi.getRoom', () => {
  it('returns the public summary, which never contains a token', async () => {
    const host = await api.createRoom({ auctionName: 'G', participantName: 'H' });
    if (!host.ok) throw new Error();
    const s = await api.getRoom(host.value.roomId);
    expect(s.ok && s.value).toEqual({ roomId: host.value.roomId, auctionName: 'G', stage: 'waiting', seatsTaken: 1, capacity: 10, joinable: true });
    expect(JSON.stringify(s)).not.toContain(host.value.token);
  });
});
