// Development-only end-to-end journey: ten participants play one complete auction, from an empty room to the final
// result, using the app's own client code (RoomApi + RoomConnection) against a running local Worker.
// Imported by the automated test (tests/multiplayer/fullJourney.test.ts) and by the manual harness in tools/sim;
// nothing in the app imports it, so it is never part of the site bundle.
//
// It uses only the public API, exactly like ten browsers would: no backdoor, no weakened authentication.
// It needs a Worker started with a short test clock (DEV_LOT_TIMER_MS etc.); with the production 20 s clock a
// full auction would take hours.

import { catalogPlayer, catalogSets, openingState, type FranchiseCode } from '../../shared/catalog';
import { fnv1a32 } from '../../shared/datasetVersion';
import { ErrorCode } from '../../shared/errors';
import type { FinalResult, HistoryResponse, RoomSnapshot } from '../../shared/protocol';
import { checkTeamCanBuy, MAX_OVERSEAS, MAX_SQUAD } from '../../shared/rules';
import { RoomApi } from './api';
import { RoomConnection, roomSocketUrl, type ConnectionState } from './connection';
import { runTenParticipants, waitFor, type CheckResult } from './tenParticipants';

export interface FullJourneyReport {
  roomId: string;
  checks: CheckResult[];
  ok: boolean;
  /** Lots sold and passed while driving the auction. */
  sold: number;
  unsold: number;
  durationMs: number;
  connections: RoomConnection[];
}

export interface FullJourneyOptions {
  origin: string;
  /** Sell roughly one lot in `sellEvery` (the rest are passed by the host). Default 12. */
  sellEvery?: number;
  /** Pause between host actions, to stay well inside the per-socket rate limit. Default 90 ms. */
  hostPaceMs?: number;
  timeoutMs?: number;
  log?: (m: string) => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const snapOf = (c: RoomConnection): RoomSnapshot => {
  const s = c.getState().snapshot;
  if (!s) throw new Error('no snapshot yet');
  return s;
};
const seatOf = (c: RoomConnection) => c.getState().seat;

/** Franchises that may legally bid `amount` on the current lot right now, richest first. */
function eligibleBidders(s: RoomSnapshot, amount: number): FranchiseCode[] {
  const lot = s.lot;
  if (!lot) return [];
  const overseas = catalogPlayer(lot.playerId)?.isOverseas ?? false;
  return s.franchises
    .filter((f) => f.code !== lot.highestBidder && checkTeamCanBuy(f, overseas, amount).ok)
    .sort((a, b) => b.purseLakh - a.purseLakh)
    .map((f) => f.code);
}

/**
 * Steps 1-6 come from runTenParticipants (create, join, 11th refused, ten sockets, host identity, host-only start).
 * This continues with steps 7-20 and a complete auction.
 */
export async function runFullJourney(opts: FullJourneyOptions): Promise<FullJourneyReport> {
  const started = Date.now();
  const log = opts.log ?? (() => {});
  const timeout = opts.timeoutMs ?? 15_000;
  const sellEvery = opts.sellEvery ?? 12;
  const pace = opts.hostPaceMs ?? 90;
  const api = new RoomApi({ baseUrl: opts.origin });

  const lobby = await runTenParticipants({ origin: opts.origin, startSelection: true, timeoutMs: timeout, log });
  const checks: CheckResult[] = [...lobby.checks];
  const check = (name: string, ok: boolean, detail = '') => { checks.push({ name, ok, detail }); log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };
  const { roomId, grants } = lobby;
  const conns = lobby.connections;
  const bySeat = (seat: number) => conns.find((c) => seatOf(c) === seat)!;
  const host = () => bySeat(1);
  const everyone = (pred: (s: RoomSnapshot) => boolean) =>
    Promise.all(conns.map((c) => waitFor(c, (st: ConnectionState) => !!st.snapshot && pred(st.snapshot), timeout)));
  let sold = 0;
  let unsold = 0; // passed by the host (players nobody could afford are closed by the server and not counted here)
  const report = (): FullJourneyReport => ({
    roomId, checks, ok: checks.every((c) => c.ok), sold, unsold, durationMs: Date.now() - started, connections: conns,
  });
  if (!lobby.ok) return report();

  // ---- 7. lucky numbers: a taken number is refused; ten distinct picks allocate the franchises
  const numbers = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].sort(() => Math.random() - 0.5);
  const first = await bySeat(2).request({ type: 'select_number', number: numbers[0] });
  const dup = await bySeat(3).request({ type: 'select_number', number: numbers[0] });
  check('7. a lucky number already taken is refused', first.ok && !dup.ok && dup.error.code === ErrorCode.NUMBER_TAKEN, dup.ok ? 'accepted twice!' : dup.error.code);
  const picks = await Promise.all([1, 3, 4, 5, 6, 7, 8, 9, 10].map((seat, i) => bySeat(seat).request({ type: 'select_number', number: numbers[i + 1] })));
  check('7. all ten participants pick a distinct number', picks.every((r) => r.ok), picks.filter((r) => !r.ok).map((r) => (r.ok ? '' : r.error.code)).join(','));

  // ---- 8. one shared, one-to-one allocation
  const allocated = await everyone((s) => s.stage === 'allocated' && s.allocation !== null);
  const allocations = allocated.map((st) => JSON.stringify(st.snapshot!.allocation));
  const alloc = allocated[0].snapshot!.allocation!;
  const owners = allocated[0].snapshot!.participants;
  check('8. all ten see the same allocation', new Set(allocations).size === 1);
  check('8. allocation is one-to-one and matches each lucky number',
    new Set(alloc).size === 10 && owners.every((p) => p.luckyNumber !== null && p.franchise === alloc[p.luckyNumber - 1]) && new Set(owners.map((p) => p.franchise)).size === 10);

  // ---- 9-10. only the host starts the auction
  const notHost = await bySeat(4).request({ type: 'start_auction' });
  check('9. a non-host cannot start the auction', !notHost.ok && notHost.error.code === ErrorCode.NOT_HOST, notHost.ok ? 'accepted!' : notHost.error.code);
  const start = await host().request({ type: 'start_auction' });
  check('10. the host starts the auction', start.ok, start.ok ? '' : start.error.message);
  if (!start.ok) return report();

  // ---- 11. everyone sees the same first player, from the first set
  const opened = await everyone((s) => s.stage === 'auction' && s.lot?.status === 'open');
  const lot0 = opened[0].snapshot!.lot!;
  check('11. all ten see the same first player', opened.every((st) => st.snapshot!.lot!.playerId === lot0.playerId && st.snapshot!.lot!.index === 0));
  check('11. the first player comes from the first set', catalogSets[0].playerIds.includes(lot0.playerId), lot0.playerId);

  // ---- 12. invalid actions are refused by the server
  const s0 = snapOf(host());
  const bidderA = eligibleBidders(s0, lot0.nextBidLakh);
  const connOf = (code: FranchiseCode) => bySeat(snapOf(host()).participants.find((p) => p.franchise === code)!.seat);
  const someone = connOf(bidderA[0]);
  const wrongAmount = await someone.request({ type: 'bid', playerId: lot0.playerId, amountLakh: lot0.nextBidLakh + 1 });
  const stale = await someone.request({ type: 'bid', playerId: 'not-on-the-block', amountLakh: lot0.nextBidLakh });
  const passByGuest = await bySeat(6).request({ type: 'advance', playerId: lot0.playerId });
  check('12. a bid with the wrong amount is refused', !wrongAmount.ok && wrongAmount.error.code === ErrorCode.BID_AMOUNT_MISMATCH, wrongAmount.ok ? 'accepted!' : wrongAmount.error.code);
  check('12. a bid for a player not on the block is refused', !stale.ok && stale.error.code === ErrorCode.STALE_ACTION, stale.ok ? 'accepted!' : stale.error.code);
  check('12. a non-host cannot pass a player', !passByGuest.ok && passByGuest.error.code === ErrorCode.NOT_HOST, passByGuest.ok ? 'accepted!' : passByGuest.error.code);

  // ---- 13. two simultaneous bids for the same amount: exactly one wins
  const [a, b] = bidderA;
  const purseBefore = Object.fromEntries(s0.franchises.map((f) => [f.code, f.purseLakh]));
  const race = await Promise.all([a, b].map((code) => connOf(code).request({ type: 'bid', playerId: lot0.playerId, amountLakh: lot0.nextBidLakh })));
  check('13. exactly one of two simultaneous bids is accepted', race.filter((r) => r.ok).length === 1, race.map((r) => (r.ok ? 'ok' : r.error.code)).join(' / '));
  const winner = race[0].ok ? a : b;

  // ---- 14. the clock sells to the highest bidder; the purse is charged once; everyone sees it
  const afterSale = await everyone((s) => s.recentResults.some((r) => r.playerId === lot0.playerId));
  const result0 = afterSale[0].snapshot!.recentResults.find((r) => r.playerId === lot0.playerId)!;
  sold++;
  const team0 = afterSale[0].snapshot!.franchises.find((f) => f.code === winner)!;
  check('14. the timer sells to the highest bidder at the highest bid', result0.outcome === 'sold' && result0.franchise === winner && result0.priceLakh === lot0.nextBidLakh,
    `${result0.outcome} ${result0.franchise} ${result0.priceLakh}`);
  check('14. the purse is charged exactly once and everyone agrees', team0.purseLakh === purseBefore[winner] - lot0.nextBidLakh &&
    afterSale.every((st) => st.snapshot!.franchises.find((f) => f.code === winner)!.purseLakh === team0.purseLakh));

  // ---- 15. a participant drops and reconnects with the same pass: same seat, same franchise, same room state
  const idx = conns.findIndex((c) => seatOf(c) === 5);
  const franchiseBefore = snapOf(conns[idx]).participants.find((p) => p.seat === 5)!.franchise;
  conns[idx].stop();
  const back = new RoomConnection({ url: roomSocketUrl(opts.origin, roomId), token: grants.find((g) => g.seat === 5)!.token });
  back.start();
  conns[idx] = back;
  const rejoined = await waitFor(back, (st) => st.phase === 'connected' && !!st.snapshot && st.snapshot.stage === 'auction', timeout);
  check('15. a reconnecting participant keeps their seat and franchise', rejoined.seat === 5 && rejoined.snapshot!.participants.find((p) => p.seat === 5)!.franchise === franchiseBefore);

  // ---- 16. drive the rest of the auction: sell some players, the host passes the others
  let lastIndex = 0;
  for (let guard = 0; guard < 2000; guard++) {
    const st = await waitFor(host(), (x) => !!x.snapshot && (x.snapshot.stage === 'completed' || (x.snapshot.lot?.status === 'open' && x.snapshot.lot.index > lastIndex)), 30_000);
    const s = st.snapshot!;
    if (s.stage === 'completed') break;
    const lot = s.lot!;
    lastIndex = lot.index;
    let bid = false;
    if (lot.index % sellEvery === 0) {
      for (const code of eligibleBidders(s, lot.nextBidLakh).slice(0, 3)) {
        const r = await connOf(code).request({ type: 'bid', playerId: lot.playerId, amountLakh: lot.nextBidLakh });
        if (r.ok) { bid = true; break; }
      }
    }
    if (bid) {
      sold++;
      continue; // the clock sells it; wait for the next open lot
    }
    await sleep(pace);
    const r = await host().request({ type: 'advance', playerId: lot.playerId });
    if (r.ok) unsold++;
    else if (r.error.code !== ErrorCode.STALE_ACTION) { check('16. the host can pass a player with no bids', false, r.error.code); return report(); }
  }

  // ---- 17. automatic completion, seen by everyone
  const done = await everyone((s) => s.stage === 'completed');
  const fin = done[0].snapshot!;
  check('16. every one of the 282 players was resolved', fin.resolvedLots === 282 && fin.lot === null, `${fin.resolvedLots} resolved`);
  check('17. the auction completes automatically and all ten see it', done.every((st) => st.snapshot!.stage === 'completed' && st.snapshot!.completedAt === fin.completedAt));

  // ---- 18. squad rules and money add up for every franchise
  const boughtIds = fin.franchises.flatMap((f) => f.purchases.map((p) => p.playerId));
  const squadProblems: string[] = [];
  for (const f of fin.franchises) {
    const open = openingState(f.code)!;
    const spent = f.purchases.reduce((t, p) => t + p.priceLakh, 0);
    const overseasBought = f.purchases.filter((p) => catalogPlayer(p.playerId)?.isOverseas).length;
    if (f.squadCount > MAX_SQUAD) squadProblems.push(`${f.code} squad ${f.squadCount}`);
    if (f.overseasCount > MAX_OVERSEAS) squadProblems.push(`${f.code} overseas ${f.overseasCount}`);
    if (f.purseLakh < 0) squadProblems.push(`${f.code} purse ${f.purseLakh}`);
    if (f.purseLakh !== open.purseLakh - spent) squadProblems.push(`${f.code} purse does not add up`);
    if (f.squadCount !== open.squadCount + f.purchases.length) squadProblems.push(`${f.code} squad does not add up`);
    if (f.overseasCount !== open.overseasCount + overseasBought) squadProblems.push(`${f.code} overseas does not add up`);
  }
  check('18. squad limits hold and every purse adds up', squadProblems.length === 0, squadProblems.join('; '));
  check('18. every player is sold once or unsold, never both',
    new Set(boughtIds).size === boughtIds.length && boughtIds.length + fin.unsold.length === 282 && !fin.unsold.some((id) => boughtIds.includes(id)),
    `${boughtIds.length} sold + ${fin.unsold.length} unsold`);

  // ---- 19. history and the final result, from the server's records
  const histories = await Promise.all(grants.map((g) => api.getHistory(roomId, g.token)));
  const outsider = await api.createRoom({ auctionName: 'Outsider room', participantName: 'Outsider' });
  const foreign = outsider.ok ? await api.getHistory(roomId, outsider.value.token) : null;
  check('19. a token from another room cannot read this history', !!foreign && !foreign.ok && foreign.error.status === 401, foreign && !foreign.ok ? `${foreign.error.status}` : 'readable!');
  const okHistories = histories.filter((h): h is { ok: true; value: HistoryResponse } => h.ok);
  const finals = okHistories.map((h) => h.value.final);
  const final = finals[0] as FinalResult | null;
  check('19. all ten can read the full history (282 lots)', okHistories.length === 10 && okHistories.every((h) => h.value.lots.length === 282));
  const lots = okHistories[0]?.value.lots ?? [];
  const historyMatches = lots.every((l) => l.outcome === 'unsold'
    ? l.franchise === null && fin.unsold.includes(l.playerId)
    : l.bids.length > 0 && l.bids[l.bids.length - 1].franchise === l.franchise && l.bids[l.bids.length - 1].amountLakh === l.priceLakh &&
      fin.franchises.find((f) => f.code === l.franchise)!.purchases.some((p) => p.playerId === l.playerId && p.priceLakh === l.priceLakh));
  check('19. every recorded lot matches the squads (last bid = price, winner = buyer)', historyMatches);
  let fingerprintOk = false;
  if (final) {
    const { fingerprint, ...body } = final;
    fingerprintOk = fingerprint === fnv1a32(JSON.stringify(body)) && finals.every((f) => JSON.stringify(f) === JSON.stringify(final)) &&
      final.soldCount === boughtIds.length && final.unsoldCount === fin.unsold.length;
  }
  check('19. one final result, identical for all ten, with a valid fingerprint', fingerprintOk);

  // ---- 20. Playing XI: owner only, at most 11, own squad only; the final result does not change
  const mineCode = fin.participants.find((p) => p.seat === 2)!.franchise!;
  const mine = fin.franchises.find((f) => f.code === mineCode)!;
  const squad = [...mine.purchases.map((p) => p.playerId), ...openingState(mineCode)!.retained.map((r) => r.id)];
  const xi = squad.slice(0, 11);
  const set = await bySeat(2).request({ type: 'set_playing_xi', playerIds: xi });
  const twelve = await bySeat(2).request({ type: 'set_playing_xi', playerIds: squad.slice(0, 12) });
  const otherCode = fin.franchises.find((f) => f.code !== mineCode)!.code;
  const theirs = await bySeat(2).request({ type: 'set_playing_xi', playerIds: openingState(otherCode)!.retained.slice(0, 3).map((r) => r.id) });
  check('20. the owner saves a Playing XI of 11', set.ok, set.ok ? '' : set.error.code);
  check('20. more than 11 players, or another franchise\'s players, are refused',
    !twelve.ok && twelve.error.code === ErrorCode.INVALID_PLAYING_XI && !theirs.ok && theirs.error.code === ErrorCode.INVALID_PLAYING_XI);
  const withXi = await everyone((s) => s.franchises.find((f) => f.code === mineCode)!.playingXI.length === xi.length);
  check('20. everyone sees the saved XI', withXi.every((st) => JSON.stringify(st.snapshot!.franchises.find((f) => f.code === mineCode)!.playingXI) === JSON.stringify(xi)));
  const again = await api.getHistory(roomId, grants[0].token);
  check('20. the final result is unchanged afterwards', again.ok && JSON.stringify(again.value.final) === JSON.stringify(final));

  log(`Auction complete: ${sold} sold, ${unsold} passed by the host, ${Math.round((Date.now() - started) / 1000)} s`);
  return report();
}
