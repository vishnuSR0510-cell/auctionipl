// The room view model, fed with snapshots produced by the server's own pure functions (worker/roomState.ts,
// worker/auctionState.ts), so these tests use exactly the shapes and values a browser receives.
import { describe, expect, it } from 'vitest';
import { catalogPlayer, openingState, type FranchiseCode, type RandomInt } from '../../shared/catalog';
import type { RoomSnapshot } from '../../shared/protocol';
import { MAX_SQUAD, nextBidLakh } from '../../shared/rules';
import { placeBid, selectNumber, setPlayingXI, startAuction, tick } from '../../worker/auctionState';
import { addParticipant, createRoom, franchiseOf, ownerSeatOf, toSnapshot, type StoredRoom } from '../../worker/roomState';
import {
  advanceControl, allocationRows, bidBlocker, bidControl, canEditXI, continueControl, filterRows, lotRemainingMs, nationalities, NO_FILTERS,
  numberCards, resultRows, secondsLabel, selectControl, selectionCounts, squadOf, teamStats,
} from '../../src/multiplayer/roomModel';

const seeded = (seed: number): RandomInt => (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n);
const ALL = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
const H = (n: number) => n.toString(16).padStart(64, '0');
const T = { lotMs: 20_000, pauseMs: 4_000, resumeGraceMs: 5_000 };
const NOW = 50_000;

function ok(r: { ok: boolean; value?: { room: StoredRoom }; error?: { message: string } }): StoredRoom {
  if (!r.ok) throw new Error(r.error!.message);
  return r.value!.room;
}

function selecting(): StoredRoom {
  let room = createRoom({ roomId: 'K7MPQ2HXRA', auctionName: 'League', hostName: 'P1', hostTokenHash: H(1), datasetVersion: 'v', now: 1 });
  for (let i = 2; i <= 10; i++) {
    const r = addParticipant(room, `P${i}`, H(i), 1);
    if (!r.ok) throw new Error();
    room = r.value.room;
  }
  return { ...room, stage: 'selecting' };
}
const allocated = () => { let r = selecting(); for (let s = 1; s <= 10; s++) r = ok(selectNumber(r, s, 11 - s, 2, seeded(3))); return r; };
const auction = () => ok(startAuction(allocated(), 1, ALL, NOW, seeded(4), T));
const snap = (room: StoredRoom, connected = ALL, now = NOW): RoomSnapshot => toSnapshot(room, connected, now, 282);

describe('lucky numbers', () => {
  it('cards show free, taken and mine; the pick is locked once made', () => {
    let room = selecting();
    room = ok(selectNumber(room, 2, 5, 2, seeded(1)));
    const s = snap(room);
    const cards = numberCards(s, 2);
    expect(cards).toHaveLength(10);
    expect(cards[4]).toMatchObject({ number: 5, mine: true, takenBy: expect.objectContaining({ seat: 2 }) });
    expect(numberCards(s, 3)[4].mine).toBe(false);
    expect(cards.filter((c) => c.takenBy === null)).toHaveLength(9);
    expect(selectControl(s, 3, 'connected', false)).toEqual({ enabled: true, reason: null });
    expect(selectControl(s, 2, 'connected', false)).toEqual({ enabled: false, reason: 'You picked number 5. It is locked in.' });
    expect(selectControl(s, 3, 'reconnecting', false).enabled).toBe(false);
    expect(selectionCounts(s)).toMatchObject({ picked: 1, total: 10 });
  });

  it('allocation rows pair each number with its franchise and the person who picked it', () => {
    const room = allocated();
    const s = snap(room);
    const rows = allocationRows(s);
    expect(rows.map((r) => r.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const r of rows) expect(r.franchise).toBe(franchiseOf(room, r.participant!.seat));
    expect(new Set(rows.map((r) => r.franchise)).size).toBe(10);
    expect(allocationRows(snap(selecting()))).toEqual([]);
  });

  it('only the current host sees Continue to auction', () => {
    const s = snap(allocated());
    expect(continueControl(s, 1, 'connected', false)).toEqual({ visible: true, enabled: true, reason: null });
    expect(continueControl(s, 2, 'connected', false).visible).toBe(false);
    const away = snap(allocated(), new Set([2, 3]));
    expect(continueControl(away, 2, 'connected', false).visible).toBe(true); // acting host
  });
});

describe('the live lot', () => {
  it('counts down from the server deadline corrected by the clock offset', () => {
    const s = snap(auction());
    expect(s.lot!.endsAt).toBe(NOW + 20_000);
    expect(lotRemainingMs(s.lot, 0, NOW + 5_000)).toBe(15_000);
    // This browser's clock is 3 s behind the server's: the countdown still follows the server.
    expect(lotRemainingMs(s.lot, 3_000, NOW + 2_000)).toBe(15_000);
    expect(lotRemainingMs(s.lot, 0, NOW + 25_000)).toBe(0);
    expect(secondsLabel(14_001)).toBe(15);
    expect(secondsLabel(0)).toBe(0);
  });

  it('the bid button offers exactly the server’s next amount, and explains when it cannot be used', () => {
    let room = auction();
    let s = snap(room);
    const lot = s.lot!;
    const seat = (c: FranchiseCode) => ownerSeatOf(room, c)!;
    const mine = s.participants[0].franchise!;
    const blocked = bidBlocker(s.franchises.find((f) => f.code === mine)!, lot.playerId, lot.basePriceLakh);
    const c = bidControl(s, 1, 'connected', false, 10_000);
    if (blocked === null) expect(c).toEqual({ visible: true, enabled: true, amountLakh: lot.basePriceLakh, reason: null });
    else expect(c).toMatchObject({ enabled: false, reason: blocked });
    expect(bidControl(s, 1, 'reconnecting', false, 10_000)).toMatchObject({ enabled: false, reason: 'Reconnecting to the auction server…' });
    expect(bidControl(s, 1, 'connected', false, 0)).toMatchObject({ enabled: false, reason: 'Time is up for this player.' });
    expect(bidControl(s, 1, 'connected', true, 10_000).enabled).toBe(false);

    // After seat 2 bids, seat 2 holds the highest bid and everyone else is offered the next step.
    const f2 = franchiseOf(room, 2)!;
    room = ok(placeBid(room, seat(f2), lot.playerId, lot.basePriceLakh, NOW + 1));
    s = snap(room, ALL, NOW + 1);
    expect(bidControl(s, 2, 'connected', false, 10_000)).toMatchObject({ enabled: false, reason: 'You hold the highest bid.' });
    const other = [3, 4, 5, 6, 7, 8, 9, 10].find((x) => bidBlocker(s.franchises.find((f) => f.code === franchiseOf(room, x))!, lot.playerId, s.lot!.nextBidLakh) === null)!;
    expect(bidControl(s, other, 'connected', false, 10_000)).toMatchObject({ enabled: true, amountLakh: nextBidLakh(lot.basePriceLakh, lot.basePriceLakh) });
  });

  it('explains squad, overseas and reserve limits in words', () => {
    const s = snap(auction());
    const lot = s.lot!;
    const team = { ...s.franchises[0] };
    expect(bidBlocker({ ...team, squadCount: MAX_SQUAD }, lot.playerId, lot.basePriceLakh)).toBe('Your squad is full (25 players).');
    expect(bidBlocker({ ...team, purseLakh: lot.basePriceLakh + 100, squadCount: 10, overseasCount: 0 }, lot.playerId, lot.basePriceLakh)).toMatch(/must keep ₹30 L for each player/);
    if (catalogPlayer(lot.playerId)!.isOverseas) expect(bidBlocker({ ...team, overseasCount: 8 }, lot.playerId, lot.basePriceLakh)).toBe('You already have 8 overseas players.');
  });

  it('host controls: pass a player with no bids; nothing while bids decide; hidden for others', () => {
    let room = auction();
    let s = snap(room);
    expect(advanceControl(s, 1, 'connected', false)).toMatchObject({ visible: true, enabled: true, label: 'Pass player (unsold)' });
    expect(advanceControl(s, 2, 'connected', false).visible).toBe(false);
    const lot = s.lot!;
    const bidder = [2, 3, 4, 5].find((x) => bidBlocker(s.franchises.find((f) => f.code === franchiseOf(room, x))!, lot.playerId, lot.basePriceLakh) === null)!;
    room = ok(placeBid(room, bidder, lot.playerId, lot.basePriceLakh, NOW + 1));
    s = snap(room, ALL, NOW + 1);
    expect(advanceControl(s, 1, 'connected', false)).toMatchObject({ enabled: false, reason: 'This player has bids; the clock decides the result.' });
    room = tick(room, NOW + 20_001, true)!.room;
    s = snap(room, ALL, NOW + 20_001);
    expect(s.lot!.status).toBe('sold');
    expect(advanceControl(s, 1, 'connected', false)).toMatchObject({ enabled: true, label: 'Next player now' });
    expect(bidControl(s, 3, 'connected', false, 0)).toMatchObject({ enabled: false, reason: 'Sold. The next player is coming up.' });
  });
});

describe('squads, Playing XI and results', () => {
  it('lists retained players as R (role and nationality not invented) and purchases as NEW', () => {
    let room = auction();
    const s0 = snap(room);
    const lot = s0.lot!;
    const buyerSeat = [1, 2, 3, 4, 5, 6].find((x) => bidBlocker(s0.franchises.find((f) => f.code === franchiseOf(room, x))!, lot.playerId, lot.basePriceLakh) === null)!;
    const buyer = franchiseOf(room, buyerSeat)!;
    room = ok(placeBid(room, buyerSeat, lot.playerId, lot.basePriceLakh, NOW + 1));
    room = tick(room, NOW + 20_001, true)!.room;
    const s = snap(room, ALL, NOW + 20_001);
    const squad = squadOf(s, buyer);
    const opening = openingState(buyer)!;
    expect(squad.filter((p) => p.kind === 'retained')).toHaveLength(opening.retained.length);
    for (const p of squad.filter((x) => x.kind === 'retained')) expect([p.role, p.country]).toEqual([null, null]);
    expect(squad.at(-1)).toMatchObject({ id: lot.playerId, kind: 'purchased', priceLakh: lot.basePriceLakh, country: catalogPlayer(lot.playerId)!.country });
    expect(teamStats(s, buyer)).toMatchObject({ spentLakh: lot.basePriceLakh, purchasedCount: 1, squadCount: opening.squadCount + 1 });

    expect(canEditXI(s, buyerSeat, buyer)).toBe(true);
    expect(canEditXI(s, buyerSeat === 1 ? 2 : 1, buyer)).toBe(false);
    room = ok(setPlayingXI(room, buyerSeat, [lot.playerId], NOW + 20_002));
    const rows = resultRows(snap(room, ALL, NOW + 20_002));
    expect(rows.filter((r) => r.status === 'retained')).toHaveLength(183);
    expect(rows.find((r) => r.id === lot.playerId)).toMatchObject({ status: 'purchased', franchise: buyer, inPlayingXI: true });
    expect(filterRows(rows, { ...NO_FILTERS, status: 'purchased' }).map((r) => r.id)).toEqual([lot.playerId]);
    expect(filterRows(rows, { ...NO_FILTERS, franchise: buyer }).length).toBe(opening.retained.length + 1);
    expect(filterRows(rows, { ...NO_FILTERS, nationality: 'unlisted' })).toHaveLength(183);
    expect(filterRows(rows, { ...NO_FILTERS, role: 'unlisted', status: 'purchased' })).toEqual([]);
    expect(nationalities(rows)).toContain(catalogPlayer(lot.playerId)!.country);
  });

  it('unsold players appear as unsold rows with their base price', () => {
    const room = tick(auction(), NOW + 20_000, true)!.room;
    const s = snap(room, ALL, NOW + 20_000);
    const rows = filterRows(resultRows(s), { ...NO_FILTERS, status: 'unsold' });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: s.unsold[0], franchise: null, priceLakh: null, basePriceLakh: catalogPlayer(s.unsold[0])!.basePriceLakh });
  });
});
