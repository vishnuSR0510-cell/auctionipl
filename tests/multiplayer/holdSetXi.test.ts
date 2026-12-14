// Hold / resume controls, the current-set panel, the squads-full completion message and the Playing XI formation
// draft — all fed with snapshots produced by the server's own pure functions.
import { describe, expect, it } from 'vitest';
import { catalogPlayer, catalogSets, type RandomInt } from '../../shared/catalog';
import { XI_ROLES, type RoomSnapshot } from '../../shared/protocol';
import { MAX_SQUAD } from '../../shared/rules';
import { hold, placeBid, resume, selectNumber, setPlayingXI, squadIds, startAuction, tick } from '../../worker/auctionState';
import { addParticipant, createRoom, franchiseOf, ownerSeatOf, toSnapshot, type StoredRoom } from '../../worker/roomState';
import { ROLE_TAGS } from '../../src/lib/dreamXi';
import { advanceControl, allSquadsFull, bidControl, currentSetCode, holdControl, setEntries } from '../../src/multiplayer/roomModel';
import {
  draftFromView, firstEmpty, moveTo, pickedCount, placePlayer, removeAt, sameAsSaved, setRole, toggleLeader, toMessage,
} from '../../src/multiplayer/xiDraft';

const seeded = (seed: number): RandomInt => (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n);
const ALL = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const H = (n: number) => n.toString(16).padStart(64, '0');
const T = { lotMs: 20_000, pauseMs: 4_000, resumeGraceMs: 5_000 };
const NOW = 50_000;

function ok(r: { ok: boolean; value?: { room: StoredRoom }; error?: { message: string } }): StoredRoom {
  if (!r.ok) throw new Error(r.error!.message);
  return r.value!.room;
}
function auction(): StoredRoom {
  let room = createRoom({ roomId: 'K7MPQ2HXRA', auctionName: 'League', hostName: 'P1', hostTokenHash: H(1), datasetVersion: 'v', now: 1 });
  for (let i = 2; i <= 10; i++) {
    const r = addParticipant(room, `P${i}`, H(i), 1);
    if (!r.ok) throw new Error();
    room = r.value.room;
  }
  room = { ...room, stage: 'selecting' };
  for (let s = 1; s <= 10; s++) room = ok(selectNumber(room, s, 11 - s, 2, seeded(3)));
  return ok(startAuction(room, 1, ALL, NOW, seeded(4), T));
}
const snap = (room: StoredRoom, now = NOW): RoomSnapshot => toSnapshot(room, ALL, now, 282);

describe('hold controls', () => {
  it('the Hold button is for the host only and turns into Resume while held', () => {
    const room = auction();
    expect(holdControl(snap(room), 2, 'connected', false).visible).toBe(false);
    expect(holdControl(snap(room), 1, 'connected', false)).toMatchObject({ visible: true, enabled: true, held: false, label: 'Hold auction' });
    expect(holdControl(snap(room), 1, 'reconnecting', false).enabled).toBe(false);
    const held = ok(hold(room, 1, ALL, NOW + 2_000));
    expect(holdControl(snap(held), 1, 'connected', false)).toMatchObject({ visible: true, enabled: true, held: true, label: 'Resume auction' });
  });

  it('while held, Bid and Pass are disabled with a reason for everyone', () => {
    const held = ok(hold(auction(), 1, ALL, NOW + 2_000));
    const s = snap(held, NOW + 2_000);
    expect(s.held).toBe(true);
    for (let seat = 1; seat <= 10; seat++) {
      expect(bidControl(s, seat, 'connected', false, 18_000)).toMatchObject({ enabled: false, reason: 'The host has put the auction on hold.' });
    }
    expect(advanceControl(s, 1, 'connected', false)).toMatchObject({ visible: true, enabled: false });
    const back = snap(ok(resume(held, 1, ALL, NOW + 9_000)), NOW + 9_000);
    expect(back.held).toBe(false);
    expect(advanceControl(back, 1, 'connected', false).enabled).toBe(true);
  });
});

describe('current set panel', () => {
  it('lists every player of the set on the block: on the block, then players still to come', () => {
    const s = snap(auction());
    const code = currentSetCode(s)!;
    expect(code).toBe(catalogPlayer(s.lot!.playerId)!.setCode);
    const set = catalogSets.find((x) => x.code === code)!;
    const rows = setEntries(s, code);
    expect(rows.map((r) => r.id).sort()).toEqual([...set.playerIds].sort());
    expect(rows[0]).toMatchObject({ id: s.lot!.playerId, status: 'on-block' });
    expect(rows.slice(1).every((r) => r.status === 'upcoming')).toBe(true);
    expect(rows.every((r) => r.priceLakh === catalogPlayer(r.id)!.basePriceLakh)).toBe(true);
  });

  it('shows the buyer and price of a sold player, and marks unsold players', () => {
    let room = auction();
    const lot = room.auction!.lot!;
    // Find a franchise that can buy the first player at base price.
    const buyer = room.auction!.teams.find((t) => t.squadCount < MAX_SQUAD && t.purseLakh >= lot.basePriceLakh * 3)!.code;
    room = ok(placeBid(room, ownerSeatOf(room, buyer)!, lot.playerId, lot.basePriceLakh, NOW + 1));
    room = tick(room, NOW + 30_000, true)!.room; // sold at +20 s; the next player opened at +24 s (one catch-up step)
    const second = room.auction!.lot!;
    expect(second.status).toBe('open');
    room = tick(room, second.endsAt!, true)!.room; // no bids: unsold
    const s = snap(room, second.endsAt!);
    const sold = setEntries(s, catalogPlayer(lot.playerId)!.setCode).find((r) => r.id === lot.playerId)!;
    expect(sold).toMatchObject({ status: 'sold', franchise: buyer, priceLakh: lot.basePriceLakh });
    const unsold = setEntries(s, catalogPlayer(second.playerId)!.setCode).find((r) => r.id === second.playerId)!;
    expect(unsold).toMatchObject({ status: 'unsold', franchise: null });
  });

  it('any set can be listed; unknown set codes give nothing', () => {
    const s = snap(auction());
    for (const set of catalogSets) expect(setEntries(s, set.code)).toHaveLength(set.playerIds.length);
    expect(setEntries(s, 'NOPE')).toEqual([]);
  });
});

describe('squads full', () => {
  it('is detected from the snapshot', () => {
    const room = auction();
    expect(allSquadsFull(snap(room))).toBe(false);
    const full: StoredRoom = { ...room, auction: { ...room.auction!, teams: room.auction!.teams.map((t) => ({ ...t, squadCount: MAX_SQUAD })) } };
    expect(allSquadsFull(snap(full))).toBe(true);
  });
});

describe('Playing XI formation draft', () => {
  it('uses exactly the Dream XI role tags', () => {
    expect([...XI_ROLES]).toEqual(ROLE_TAGS.map((r) => r.tag));
  });

  const ids = ['a-1', 'a-2', 'a-3', 'a-4'];

  it('places players, swaps when a player moves, and closes empty positions when saved', () => {
    let d = draftFromView(undefined);
    expect(d.slots).toHaveLength(11);
    expect(firstEmpty(d)).toBe(0);
    d = placePlayer(d, 0, ids[0], 'BAT');
    d = placePlayer(d, 5, ids[1], 'WK');
    d = placePlayer(d, 9, ids[2], null);
    expect(pickedCount(d)).toBe(3);
    expect(firstEmpty(d)).toBe(1);
    d = placePlayer(d, 9, ids[0], 'PACE'); // already at 0 → swap, keeping each one's role
    expect(d.slots[0]).toBe(ids[2]);
    expect(d.slots[9]).toBe(ids[0]);
    expect(d.roles[9]).toBe('BAT');
    d = moveTo(d, 5, 1);
    d = setRole(d, 0, 'SPIN');
    expect(toMessage(d)).toEqual({ type: 'set_playing_xi', playerIds: [ids[2], ids[1], ids[0]], roles: ['SPIN', 'WK', 'BAT'], captainId: null, viceCaptainId: null });
  });

  it('captain and vice-captain are two different XI players; removing a player clears the armband', () => {
    let d = draftFromView(undefined);
    d = placePlayer(d, 0, ids[0], null);
    d = placePlayer(d, 1, ids[1], null);
    d = toggleLeader(d, ids[0], 'C');
    d = toggleLeader(d, ids[1], 'VC');
    expect([d.captain, d.viceCaptain]).toEqual([ids[0], ids[1]]);
    d = toggleLeader(d, ids[1], 'C'); // VC becomes captain: no longer VC
    expect([d.captain, d.viceCaptain]).toEqual([ids[1], null]);
    expect(toggleLeader(d, 'not-in-xi', 'VC')).toBe(d);
    d = removeAt(d, 1);
    expect(d.captain).toBeNull();
  });

  it('the server accepts the message the draft produces, and the saved XI reads back the same', () => {
    let room = auction();
    const seat = 3;
    const code = franchiseOf(room, seat)!;
    const squad = squadIds(room, code);
    let d = draftFromView(undefined);
    squad.slice(0, 11).forEach((id, i) => { d = placePlayer(d, i, id, i === 0 ? 'WK' : null); });
    d = removeAt(d, 4); // a gap closes up when saved
    d = toggleLeader(toggleLeader(d, squad[0], 'C'), squad[2], 'VC');
    const m = toMessage(d);
    room = ok(setPlayingXI(room, seat, m.playerIds, NOW + 1, { captainId: m.captainId, viceCaptainId: m.viceCaptainId, roles: m.roles }));
    const view = snap(room).franchises.find((f) => f.code === code)!;
    expect(view.playingXI).toHaveLength(10);
    expect(view).toMatchObject({ captain: squad[0], viceCaptain: squad[2] });
    expect(view.xiRoles[0]).toBe('WK');
    expect(sameAsSaved(d, view)).toBe(true);
    expect(sameAsSaved(draftFromView(view), view)).toBe(true);
    expect(sameAsSaved(setRole(draftFromView(view), 1, 'BAT'), view)).toBe(false);
  });
});
