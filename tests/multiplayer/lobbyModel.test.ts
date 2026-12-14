import { describe, expect, it } from 'vitest';
import type { ParticipantView, RoomSnapshot } from '../../shared/protocol';
import { connectionLabel, invitationLink, lobbyCounts, seatCards, startControl } from '../../src/multiplayer/lobbyModel';
import { MemoryStorage, SessionStore, type StoredSession } from '../../src/multiplayer/session';

/** A snapshot in exactly the shape the server sends (worker/roomState.ts toSnapshot). */
function snapshot(n: number, over: Partial<RoomSnapshot> = {}, connected: number[] = Array.from({ length: n }, (_, i) => i + 1)): RoomSnapshot {
  const hostSeat = connected.includes(1) ? 1 : (connected.sort((a, b) => a - b)[0] ?? 1);
  const participants: ParticipantView[] = Array.from({ length: n }, (_, i) => ({
    seat: i + 1, name: `P${i + 1}`, connected: connected.includes(i + 1), isOriginalHost: i === 0, isHost: i + 1 === hostSeat, luckyNumber: null, franchise: null,
  }));
  return {
    roomId: 'K7MPQ2HXRA', auctionName: 'Test', stage: 'waiting', datasetVersion: 'v', createdAt: 1, capacity: 10, originalHostSeat: 1, hostSeat,
    revision: 1, participants, allocation: null, allocatedAt: null, franchises: [], lot: null, lotIndex: 0, totalLots: 282,
    resolvedLots: 0, recentResults: [], unsold: [], timing: null, held: false, completedAt: null, serverNow: 1, ...over,
  };
}

describe('seatCards', () => {
  it('always returns 10 cards in seat order, empty seats included', () => {
    const cards = seatCards(snapshot(3), 2);
    expect(cards.map((c) => c.seat)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(cards.map((c) => c.status)).toEqual(['connected', 'connected', 'connected', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty']);
    expect(cards.filter((c) => c.isMe).map((c) => c.seat)).toEqual([2]);
  });

  it('marks disconnected participants, the original host and an acting host', () => {
    const cards = seatCards(snapshot(4, {}, [2, 3]), 3);
    expect(cards[0]).toMatchObject({ status: 'disconnected', isOriginalHost: true, isTemporaryHost: false });
    expect(cards[1]).toMatchObject({ status: 'connected', isOriginalHost: false, isTemporaryHost: true });
    expect(cards[2]).toMatchObject({ status: 'connected', isTemporaryHost: false, isMe: true });
  });

  it('never marks an empty seat as mine', () => {
    expect(seatCards(snapshot(1), 5).some((c) => c.isMe)).toBe(false);
  });
});

describe('lobbyCounts', () => {
  it('counts joined, connected and remaining seats', () => {
    expect(lobbyCounts(snapshot(4, {}, [1, 3]))).toEqual({ joined: 4, capacity: 10, connected: 2, remaining: 6, percent: 40 });
    expect(lobbyCounts(snapshot(10))).toMatchObject({ joined: 10, remaining: 0, percent: 100 });
  });
});

describe('startControl', () => {
  it('is hidden from everyone but the original host', () => {
    expect(startControl(snapshot(10), 2, 'connected', false).visible).toBe(false);
    expect(startControl(snapshot(10), null, 'connected', false).visible).toBe(false);
    expect(startControl(null, 1, 'connected', false).visible).toBe(false);
  });

  it('is hidden from an acting (temporary) host', () => {
    const s = snapshot(10, {}, [2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(s.participants[1].isHost).toBe(true);
    expect(startControl(s, 2, 'connected', false).visible).toBe(false);
  });

  it('stays disabled below 10 participants with a reason', () => {
    const c = startControl(snapshot(9), 1, 'connected', false);
    expect(c).toEqual({ visible: true, enabled: false, reason: 'Waiting for 1 more participant (9/10 joined).' });
    expect(startControl(snapshot(3), 1, 'connected', false).reason).toBe('Waiting for 7 more participants (3/10 joined).');
  });

  it('is enabled only with 10 participants, waiting stage, a live connection and no request in flight', () => {
    expect(startControl(snapshot(10), 1, 'connected', false)).toEqual({ visible: true, enabled: true, reason: null });
    expect(startControl(snapshot(10), 1, 'reconnecting', false).enabled).toBe(false);
    expect(startControl(snapshot(10), 1, 'connected', true).enabled).toBe(false);
    expect(startControl(snapshot(10, { stage: 'selecting' }), 1, 'connected', false)).toMatchObject({ enabled: false, reason: 'Number selection has already started.' });
  });
});

describe('labels and links', () => {
  it('connection labels', () => {
    expect(connectionLabel('connected').label).toBe('Connected');
    expect(connectionLabel('connecting').label).toBe('Connecting…');
    expect(connectionLabel('reconnecting').label).toMatch(/^Disconnected/);
  });

  it('invitation links use the hash route and never carry a token', () => {
    expect(invitationLink('http://localhost:5173/#/multiplayer/room/K7MPQ2HXRA', 'K7MPQ2HXRA')).toBe('http://localhost:5173/#/multiplayer/join/K7MPQ2HXRA');
    expect(invitationLink('https://site.test/app/?x=1#/anything', 'K7MPQ2HXRA')).toBe('https://site.test/app/#/multiplayer/join/K7MPQ2HXRA');
  });
});

describe('SessionStore', () => {
  const good: StoredSession = { roomId: 'K7MPQ2HXRA', token: 'A'.repeat(43), seat: 2, participantName: 'Ravi', auctionName: 'Test', savedAt: 5 };

  it('saves, loads, lists (newest first) and forgets per room', () => {
    const st = new SessionStore(new MemoryStorage());
    expect(st.save(good)).toBe(true);
    expect(st.save({ ...good, roomId: 'ABCDEFGHJK', savedAt: 9 })).toBe(true);
    expect(st.load('K7MPQ2HXRA')).toEqual(good);
    expect(st.list().map((s) => s.roomId)).toEqual(['ABCDEFGHJK', 'K7MPQ2HXRA']);
    st.forget('K7MPQ2HXRA');
    expect(st.load('K7MPQ2HXRA')).toBeNull();
  });

  it('refuses to save malformed sessions', () => {
    const st = new SessionStore(new MemoryStorage());
    expect(st.save({ ...good, token: 'short' })).toBe(false);
    expect(st.save({ ...good, seat: 11 })).toBe(false);
    expect(st.save({ ...good, roomId: 'bad' })).toBe(false);
  });

  it('drops corrupt or tampered records instead of using them', () => {
    const mem = new MemoryStorage();
    const st = new SessionStore(mem);
    mem.setItem('ipl27.mp.session.K7MPQ2HXRA', '{not json');
    expect(st.load('K7MPQ2HXRA')).toBeNull();
    expect(mem.getItem('ipl27.mp.session.K7MPQ2HXRA')).toBeNull();
    mem.setItem('ipl27.mp.session.K7MPQ2HXRA', JSON.stringify({ ...good, roomId: 'ABCDEFGHJK' })); // stored under the wrong room
    expect(st.load('K7MPQ2HXRA')).toBeNull();
  });

  it('works (as unavailable) when storage is blocked', () => {
    const st = new SessionStore(null);
    expect(st.available).toBe(false);
    expect(st.save(good)).toBe(false);
    expect(st.list()).toEqual([]);
  });
});
