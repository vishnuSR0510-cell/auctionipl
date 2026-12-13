import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../shared/errors';
import { isRoomId, isSessionToken } from '../shared/protocol';
import { constantTimeEqual, generateRoomId, generateSessionToken, hashToken } from './crypto';
import {
  actorFor, addParticipant, createRoom, hostSeat, isStoredRoom, seatForTokenHash, startSelection, toSnapshot, toSummary, type StoredRoom,
} from './roomState';

const H = (n: number) => n.toString(16).padStart(64, '0'); // fake token hashes
const base = () => createRoom({ roomId: 'K7MPQ2HXRA', auctionName: 'Office League', hostName: 'Asha', hostTokenHash: H(1), datasetVersion: 'v', now: 1000 });
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? 'OK' : r.error!.code);

function roomWith(n: number): StoredRoom {
  let room = base();
  for (let i = 2; i <= n; i++) {
    const r = addParticipant(room, `Player ${i}`, H(i), 1000 + i);
    if (!r.ok) throw new Error(r.error.message);
    room = r.value.room;
  }
  return room;
}

describe('room creation', () => {
  it('starts waiting, with the creator in seat 1 as original host', () => {
    const r = base();
    expect(r.stage).toBe('waiting');
    expect(r.originalHostSeat).toBe(1);
    expect(r.participants).toEqual([{ seat: 1, name: 'Asha', tokenHash: H(1), joinedAt: 1000 }]);
    expect(r.createdAt).toBe(1000);
    expect(isStoredRoom(r)).toBe(true);
  });
});

describe('joining', () => {
  it('assigns seats in order and bumps the revision', () => {
    const r = addParticipant(base(), 'Ravi', H(2), 2000);
    expect(r.ok && r.value.seat).toBe(2);
    expect(r.ok && r.value.room.revision).toBe(2);
  });

  it('accepts exactly 10 participants and rejects the 11th', () => {
    const full = roomWith(10);
    expect(full.participants.map((p) => p.seat)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(code(addParticipant(full, 'Eleven', H(11), 0))).toBe(ErrorCode.ROOM_FULL);
  });

  it('rejects a duplicate name, ignoring case', () => {
    expect(code(addParticipant(base(), 'asha', H(2), 0))).toBe(ErrorCode.NAME_TAKEN);
    expect(code(addParticipant(base(), 'ASHA', H(2), 0))).toBe(ErrorCode.NAME_TAKEN);
  });

  it('rejects a token hash that already has a seat', () => {
    expect(code(addParticipant(base(), 'Ravi', H(1), 0))).toBe(ErrorCode.INVALID_SESSION);
  });

  it('only waiting rooms accept participants', () => {
    for (const stage of ['selecting', 'allocated', 'auction', 'completed'] as const) {
      expect(code(addParticipant({ ...base(), stage }, 'Ravi', H(2), 0))).toBe(ErrorCode.ROOM_NOT_JOINABLE);
    }
  });

  it('does not mutate the original room', () => {
    const r = base();
    addParticipant(r, 'Ravi', H(2), 0);
    expect(r.participants).toHaveLength(1);
  });
});

describe('token lookup', () => {
  it('finds the seat for a known hash and nothing for an unknown one', () => {
    const r = roomWith(3);
    expect(seatForTokenHash(r, H(3))).toBe(3);
    expect(seatForTokenHash(r, H(99))).toBeNull();
    expect(seatForTokenHash(r, '')).toBeNull();
  });
});

describe('host control', () => {
  const room = roomWith(5);
  it('belongs to the original host while connected', () => {
    expect(hostSeat(room, new Set([1, 2, 3]))).toBe(1);
  });
  it('passes temporarily to the lowest connected seat when the original host is away', () => {
    expect(hostSeat(room, new Set([2, 3]))).toBe(2);
    expect(hostSeat(room, new Set([4, 3]))).toBe(3);
  });
  it('returns to the original host on reconnect', () => {
    expect(hostSeat(room, new Set([1, 3]))).toBe(1);
  });
  it('nominally stays with the original host when nobody is connected', () => {
    expect(hostSeat(room, new Set())).toBe(1);
  });
  it('ignores connected seats that are not participants', () => {
    expect(hostSeat(room, new Set([9]))).toBe(1);
  });
  it('maps seats to lifecycle actors', () => {
    expect(actorFor(room, 1, new Set([2]))).toBe('original-host'); // even while disconnected
    expect(actorFor(room, 2, new Set([2, 3]))).toBe('temporary-host');
    expect(actorFor(room, 3, new Set([2, 3]))).toBe('participant');
    expect(actorFor(room, 2, new Set([1, 2]))).toBe('participant');
  });
});

describe('starting selection', () => {
  it('only the original host, only with 10 participants', () => {
    expect(code(startSelection(roomWith(9), 1, new Set([1])))).toBe(ErrorCode.NOT_ENOUGH_PARTICIPANTS);
    expect(code(startSelection(roomWith(10), 2, new Set([1, 2])))).toBe(ErrorCode.NOT_ORIGINAL_HOST);
    expect(code(startSelection(roomWith(10), 2, new Set([2])))).toBe(ErrorCode.NOT_ORIGINAL_HOST); // temporary host
    const r = startSelection(roomWith(10), 1, new Set([1]));
    expect(r.ok && r.value.stage).toBe('selecting');
    expect(code(startSelection({ ...roomWith(10), stage: 'selecting' }, 1, new Set([1])))).toBe(ErrorCode.INVALID_TRANSITION);
  });
});

describe('snapshot and summary', () => {
  it('snapshot shows seats, connection status and hosts, and never a token hash', () => {
    const s = toSnapshot(roomWith(3), new Set([2, 3]), 5000, 282);
    expect(s.participants.map((p) => [p.seat, p.connected, p.isOriginalHost, p.isHost])).toEqual([
      [1, false, true, false], [2, true, false, true], [3, true, false, false],
    ]);
    expect(s.hostSeat).toBe(2);
    expect(s.originalHostSeat).toBe(1);
    expect(s.capacity).toBe(10);
    expect(s.createdAt).toBe(1000);
    expect(s.totalLots).toBe(282);
    const text = JSON.stringify(s);
    expect(text).not.toContain('tokenHash');
    for (let i = 1; i <= 3; i++) expect(text).not.toContain(H(i));
  });

  it('summary reports joinability', () => {
    expect(toSummary(roomWith(3))).toMatchObject({ seatsTaken: 3, capacity: 10, joinable: true, stage: 'waiting' });
    expect(toSummary(roomWith(10)).joinable).toBe(false);
    expect(toSummary({ ...roomWith(3), stage: 'selecting' }).joinable).toBe(false);
  });

  it('rejects stored records that are not rooms', () => {
    expect(isStoredRoom(undefined)).toBe(false);
    expect(isStoredRoom({ schema: 2 })).toBe(false);
    expect(isStoredRoom({ ...base(), participants: 'x' })).toBe(false);
  });
});

describe('crypto helpers', () => {
  it('room ids are valid, from the unambiguous alphabet, and unique across 20 000 draws', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 20000; i++) {
      const id = generateRoomId();
      expect(isRoomId(id)).toBe(true);
      ids.add(id);
    }
    expect(ids.size).toBe(20000);
  });

  it('session tokens are 43-character base64url strings and unique', () => {
    const tokens = new Set(Array.from({ length: 2000 }, generateSessionToken));
    expect(tokens.size).toBe(2000);
    for (const t of tokens) expect(isSessionToken(t)).toBe(true);
  });

  it('hashToken is SHA-256 hex', async () => {
    expect(await hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('constantTimeEqual compares correctly', () => {
    expect(constantTimeEqual('abc', 'abc')).toBe(true);
    expect(constantTimeEqual('abc', 'abd')).toBe(false);
    expect(constantTimeEqual('abc', 'ab')).toBe(false);
    expect(constantTimeEqual('', '')).toBe(true);
  });
});
