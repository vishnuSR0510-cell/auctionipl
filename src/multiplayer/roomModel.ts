// Pure view model for the room after the lobby: lucky numbers, allocation, the live lot, squads and results.
// Everything is derived from the server snapshot and the server-confirmed seat. Button states are a convenience;
// the server re-checks every action and is the only authority on bids, money and ownership.

import { catalogPlayer, openingState, type FranchiseCode } from '../../shared/catalog';
import type { FranchiseView, LotView, ParticipantView, RoomSnapshot } from '../../shared/protocol';
import { checkTeamCanBuy, MAX_OVERSEAS, MAX_SQUAD, maxBidLakh, MIN_SQUAD, PARTICIPANTS_PER_ROOM } from '../../shared/rules';
import { players } from '../data/players';
import { retainedPlayers } from '../data/retentions';
import { ROLE_LABEL, TEAMS } from '../lib/format';
import type { Player, RetainedPlayer } from '../types';
import type { ConnectionPhase } from './connection';

const playerById = new Map(players.map((p) => [p.id, p]));
const retainedById = new Map(retainedPlayers.map((p) => [p.id, p]));

export const auctionPlayer = (id: string): Player | undefined => playerById.get(id);
export const retainedPlayer = (id: string): RetainedPlayer | undefined => retainedById.get(id);
export const franchiseName = (code: FranchiseCode): string => TEAMS[code]?.name ?? code;

export const me = (s: RoomSnapshot | null, seat: number | null): ParticipantView | null =>
  s && seat !== null ? s.participants.find((p) => p.seat === seat) ?? null : null;
export const myFranchise = (s: RoomSnapshot | null, seat: number | null): FranchiseCode | null => me(s, seat)?.franchise ?? null;
export const participantOf = (s: RoomSnapshot, seat: number | null): ParticipantView | null =>
  seat === null ? null : s.participants.find((p) => p.seat === seat) ?? null;
export const ownerOf = (s: RoomSnapshot, code: FranchiseCode): ParticipantView | null =>
  s.participants.find((p) => p.franchise === code) ?? null;

// ====================================================================== Stage 4

export interface NumberCard {
  number: number;
  takenBy: ParticipantView | null;
  mine: boolean;
}

export function numberCards(s: RoomSnapshot, seat: number | null): NumberCard[] {
  return Array.from({ length: PARTICIPANTS_PER_ROOM }, (_, i) => {
    const n = i + 1;
    const takenBy = s.participants.find((p) => p.luckyNumber === n) ?? null;
    return { number: n, takenBy, mine: takenBy !== null && takenBy.seat === seat };
  });
}

export function selectionCounts(s: RoomSnapshot): { picked: number; total: number; waitingFor: ParticipantView[] } {
  return {
    picked: s.participants.filter((p) => p.luckyNumber !== null).length,
    total: PARTICIPANTS_PER_ROOM,
    waitingFor: s.participants.filter((p) => p.luckyNumber === null),
  };
}

export interface SelectControl { enabled: boolean; reason: string | null }

export function selectControl(s: RoomSnapshot | null, seat: number | null, phase: ConnectionPhase, pending: boolean): SelectControl {
  const self = me(s, seat);
  if (!s || !self) return { enabled: false, reason: null };
  if (s.stage !== 'selecting') return { enabled: false, reason: 'Number selection is over.' };
  if (self.luckyNumber !== null) return { enabled: false, reason: `You picked number ${self.luckyNumber}. It is locked in.` };
  if (phase !== 'connected') return { enabled: false, reason: 'Reconnecting to the auction server…' };
  if (pending) return { enabled: false, reason: 'Locking in your number…' };
  return { enabled: true, reason: null };
}

export interface AllocationRow { number: number; franchise: FranchiseCode; participant: ParticipantView | null }

/** One row per lucky number, 1–10, with the franchise behind it and who picked it. Empty before allocation. */
export function allocationRows(s: RoomSnapshot): AllocationRow[] {
  if (!s.allocation) return [];
  return s.allocation.map((franchise, i) => ({
    number: i + 1,
    franchise,
    participant: s.participants.find((p) => p.luckyNumber === i + 1) ?? null,
  }));
}

/** Host-only "Continue to auction" (original host, or the acting host while the original is away). */
export function continueControl(s: RoomSnapshot | null, seat: number | null, phase: ConnectionPhase, pending: boolean): SelectControl & { visible: boolean } {
  const self = me(s, seat);
  if (!s || !self || s.stage !== 'allocated') return { visible: false, enabled: false, reason: null };
  if (!self.isHost) return { visible: false, enabled: false, reason: null };
  if (phase !== 'connected') return { visible: true, enabled: false, reason: 'Reconnecting to the auction server…' };
  if (pending) return { visible: true, enabled: false, reason: 'Starting the auction…' };
  return { visible: true, enabled: true, reason: null };
}

// ====================================================================== Stage 5: the clock and bidding

/** Milliseconds left on the lot by the server's clock. Paused lots report the time that was left. */
export function lotRemainingMs(lot: LotView | null, clockOffsetMs: number, now = Date.now()): number {
  if (!lot) return 0;
  if (lot.status === 'paused') return lot.remainingMs ?? 0;
  if (lot.status !== 'open' || lot.endsAt === null) return 0;
  return Math.max(0, lot.endsAt - (now + clockOffsetMs));
}

/** Whole seconds to show (rounded up, so "1" shows until the last moment). */
export const secondsLabel = (ms: number) => Math.ceil(ms / 1000);

const RULE_REASON: Record<string, (t: FranchiseView) => string> = {
  SQUAD_FULL: () => `Your squad is full (${MAX_SQUAD} players).`,
  OVERSEAS_LIMIT: () => `You already have ${MAX_OVERSEAS} overseas players.`,
  INSUFFICIENT_PURSE: () => 'Your remaining purse cannot cover the next bid.',
  RESERVE_VIOLATION: (t) => `You must keep ₹30 L for each player still needed to reach ${MIN_SQUAD} (max bid ${Math.max(0, maxBidLakh(t))} L).`,
};

/** Why a franchise cannot bid `amount` on a player, or null if it can. */
export function bidBlocker(team: FranchiseView, playerId: string, amountLakh: number): string | null {
  const p = catalogPlayer(playerId);
  if (!p) return 'Unknown player.';
  const r = checkTeamCanBuy(team, p.isOverseas, amountLakh);
  return r.ok ? null : (RULE_REASON[r.error.code]?.(team) ?? r.error.message);
}

export interface BidControl { visible: boolean; enabled: boolean; amountLakh: number | null; reason: string | null }

export function bidControl(s: RoomSnapshot | null, seat: number | null, phase: ConnectionPhase, pending: boolean, remainingMs: number): BidControl {
  const mine = myFranchise(s, seat);
  if (!s || !mine || s.stage !== 'auction') return { visible: false, enabled: false, amountLakh: null, reason: null };
  const lot = s.lot;
  const off = (reason: string, amountLakh: number | null = lot?.nextBidLakh ?? null): BidControl => ({ visible: true, enabled: false, amountLakh, reason });
  if (!lot) return off('Waiting for the next player…', null);
  if (lot.status === 'paused') return off('The clock is paused until participants reconnect.');
  if (lot.status !== 'open') return off(lot.status === 'sold' ? 'Sold. The next player is coming up.' : 'Unsold. The next player is coming up.');
  if (phase !== 'connected') return off('Reconnecting to the auction server…');
  if (remainingMs <= 0) return off('Time is up for this player.');
  if (lot.highestBidder === mine) return off('You hold the highest bid.');
  const team = s.franchises.find((f) => f.code === mine);
  if (!team) return off('Your franchise is not available.');
  const blocker = bidBlocker(team, lot.playerId, lot.nextBidLakh);
  if (blocker) return off(blocker);
  if (pending) return off('Placing your bid…');
  return { visible: true, enabled: true, amountLakh: lot.nextBidLakh, reason: null };
}

export interface AdvanceControl { visible: boolean; enabled: boolean; label: string; reason: string | null }

/** Host may pass a player with no bids, or skip the result pause. Never when the lot has bids and is open. */
export function advanceControl(s: RoomSnapshot | null, seat: number | null, phase: ConnectionPhase, pending: boolean): AdvanceControl {
  const self = me(s, seat);
  const hidden: AdvanceControl = { visible: false, enabled: false, label: '', reason: null };
  if (!s || !self || !self.isHost || s.stage !== 'auction' || !s.lot) return hidden;
  const lot = s.lot;
  const open = lot.status === 'open' || lot.status === 'paused';
  const label = open ? 'Pass player (unsold)' : 'Next player now';
  if (open && lot.bidCount > 0) return { visible: true, enabled: false, label, reason: 'This player has bids; the clock decides the result.' };
  if (phase !== 'connected') return { visible: true, enabled: false, label, reason: 'Reconnecting…' };
  if (pending) return { visible: true, enabled: false, label, reason: 'Working…' };
  return { visible: true, enabled: true, label, reason: open ? 'No bids yet. You can pass this player.' : null };
}

// ====================================================================== Stage 6: squads

export interface SquadPlayer {
  id: string;
  name: string;
  kind: 'retained' | 'purchased';
  /** Role label, or null where the source data has none (retained players). */
  role: string | null;
  /** Nationality, or null where the source data has none (retained players). */
  country: string | null;
  isOverseas: boolean;
  /** Retained: salary. Purchased: the accepted price. */
  priceLakh: number;
  auction: Player | null;
  retained: RetainedPlayer | null;
}

/** Retained players (R) then purchases (NEW), in the order bought. Never invents a missing role or nationality. */
export function squadOf(s: RoomSnapshot, code: FranchiseCode): SquadPlayer[] {
  const opening = openingState(code);
  const view = s.franchises.find((f) => f.code === code);
  const retained: SquadPlayer[] = (opening?.retained ?? []).map((r) => ({
    id: r.id, name: r.name, kind: 'retained', role: null, country: null, isOverseas: r.isOverseas, priceLakh: r.salaryLakh,
    auction: null, retained: retainedPlayer(r.id) ?? null,
  }));
  const bought: SquadPlayer[] = (view?.purchases ?? []).map((x) => {
    const p = auctionPlayer(x.playerId);
    const c = catalogPlayer(x.playerId);
    return {
      id: x.playerId, name: p?.fullName ?? c?.name ?? x.playerId, kind: 'purchased',
      role: p ? ROLE_LABEL[p.specialism] : null, country: p?.country ?? c?.country ?? null, isOverseas: c?.isOverseas ?? false,
      priceLakh: x.priceLakh, auction: p ?? null, retained: null,
    };
  });
  return [...retained, ...bought];
}

export interface TeamStats {
  code: FranchiseCode;
  purseLakh: number;
  spentLakh: number;
  squadCount: number;
  overseasCount: number;
  openSlots: number;
  overseasSlots: number;
  retainedCount: number;
  purchasedCount: number;
  maxBidLakh: number;
}

export function teamStats(s: RoomSnapshot, code: FranchiseCode): TeamStats | null {
  const f = s.franchises.find((x) => x.code === code);
  const opening = openingState(code);
  if (!f || !opening) return null;
  return {
    code,
    purseLakh: f.purseLakh,
    spentLakh: opening.purseLakh - f.purseLakh,
    squadCount: f.squadCount,
    overseasCount: f.overseasCount,
    openSlots: Math.max(0, MAX_SQUAD - f.squadCount),
    overseasSlots: Math.max(0, MAX_OVERSEAS - f.overseasCount),
    retainedCount: opening.retained.length,
    purchasedCount: f.purchases.length,
    maxBidLakh: Math.max(0, maxBidLakh(f)),
  };
}

/** Owner-only Playing XI editing; everyone else sees the XI read-only. */
export function canEditXI(s: RoomSnapshot | null, seat: number | null, code: FranchiseCode): boolean {
  return !!s && (s.stage === 'auction' || s.stage === 'completed') && myFranchise(s, seat) === code;
}

// ====================================================================== Stage 7: results

export type ResultStatus = 'retained' | 'purchased' | 'unsold';

export interface ResultRow {
  id: string;
  name: string;
  status: ResultStatus;
  franchise: FranchiseCode | null;
  /** Specialism key (BATTER, …) or null when not listed. */
  roleKey: Player['specialism'] | null;
  country: string | null;
  isOverseas: boolean;
  priceLakh: number | null;
  basePriceLakh: number | null;
  inPlayingXI: boolean;
}

export function resultRows(s: RoomSnapshot): ResultRow[] {
  const rows: ResultRow[] = [];
  for (const f of s.franchises) {
    const xi = new Set(f.playingXI);
    for (const p of squadOf(s, f.code)) {
      const c = catalogPlayer(p.id);
      rows.push({
        id: p.id, name: p.name, status: p.kind, franchise: f.code, roleKey: p.auction?.specialism ?? null, country: p.country,
        isOverseas: p.isOverseas, priceLakh: p.priceLakh, basePriceLakh: c?.basePriceLakh ?? null, inPlayingXI: xi.has(p.id),
      });
    }
  }
  for (const id of s.unsold) {
    const p = auctionPlayer(id);
    const c = catalogPlayer(id);
    rows.push({
      id, name: p?.fullName ?? c?.name ?? id, status: 'unsold', franchise: null, roleKey: p?.specialism ?? null, country: p?.country ?? null,
      isOverseas: c?.isOverseas ?? false, priceLakh: null, basePriceLakh: c?.basePriceLakh ?? null, inPlayingXI: false,
    });
  }
  return rows;
}

export interface ResultFilters {
  franchise: FranchiseCode | 'all';
  role: Player['specialism'] | 'unlisted' | 'all';
  nationality: string | 'unlisted' | 'all';
  status: ResultStatus | 'all';
}

export const NO_FILTERS: ResultFilters = { franchise: 'all', role: 'all', nationality: 'all', status: 'all' };

export function filterRows(rows: readonly ResultRow[], f: ResultFilters): ResultRow[] {
  return rows.filter((r) =>
    (f.franchise === 'all' || r.franchise === f.franchise)
    && (f.role === 'all' || (f.role === 'unlisted' ? r.roleKey === null : r.roleKey === f.role))
    && (f.nationality === 'all' || (f.nationality === 'unlisted' ? r.country === null : r.country === f.nationality))
    && (f.status === 'all' || r.status === f.status));
}

/** Nationalities present in the rows, alphabetical (unlisted is offered separately). */
export const nationalities = (rows: readonly ResultRow[]) =>
  [...new Set(rows.map((r) => r.country).filter((c): c is string => c !== null))].sort((a, b) => a.localeCompare(b));
