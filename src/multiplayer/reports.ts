// The five downloadable PDF reports. Built only from server data: the room snapshot (squads, purses, Playing XI,
// unsold list) and the server's history record (every lot, every accepted bid, the final result).

import { catalogPlayer, FRANCHISE_CODES, type FranchiseCode } from '../../shared/catalog';
import type { HistoryResponse, RoomSnapshot } from '../../shared/protocol';
import { MAX_SQUAD } from '../../shared/rules';
import { TAG_LABEL } from '../lib/dreamXi';
import { priceLabel, ROLE_LABEL } from '../lib/format';
import { Report, type Column, type PdfImage } from './pdf';
import { auctionPlayer, franchiseName, ownerOf, squadOf, teamStats, type SquadPlayer } from './roomModel';

export interface ReportInput {
  snapshot: RoomSnapshot;
  history: HistoryResponse | null;
  logos?: Partial<Record<FranchiseCode, PdfImage>>;
  generatedAt?: Date;
}

export interface ReportFile { filename: string; title: string; bytes: Uint8Array }

const NOT_LISTED = 'Not listed';
const money = (lakh: number | null) => (lakh === null ? '-' : priceLabel(lakh));

function subtitle(s: RoomSnapshot): string {
  const status = s.stage === 'completed' ? 'Final result' : `In progress (${s.resolvedLots} of ${s.totalLots} players done)`;
  return `${s.auctionName}  |  Room ${s.roomId}  |  ${status}`;
}

function teamHeader(r: Report, s: RoomSnapshot, code: FranchiseCode): void {
  const t = teamStats(s, code)!;
  const owner = ownerOf(s, code);
  r.paragraph(`Franchise owner: ${owner?.name ?? 'Unassigned'}`, { size: 10 });
  r.stats([
    { label: 'Purse remaining', value: money(t.purseLakh) },
    { label: 'Spent in auction', value: money(t.spentLakh) },
    { label: 'Squad', value: `${t.squadCount} / ${MAX_SQUAD}` },
    { label: 'Overseas', value: `${t.overseasCount} / 8` },
    { label: 'Retained / new', value: `${t.retainedCount} / ${t.purchasedCount}` },
  ]);
}

const squadColumns: Column<SquadPlayer & { n: number }>[] = [
  { header: '#', width: 4, align: 'right', value: (p) => String(p.n) },
  { header: 'Player', width: 26, value: (p) => p.name, bold: () => true },
  { header: 'Status', width: 8, value: (p) => (p.kind === 'retained' ? 'R' : 'NEW') },
  { header: 'Role', width: 13, value: (p) => p.role ?? NOT_LISTED },
  { header: 'Nationality', width: 14, value: (p) => p.country ?? NOT_LISTED },
  { header: 'Overseas', width: 9, align: 'center', value: (p) => (p.isOverseas ? 'Yes' : 'No') },
  { header: 'Price', width: 12, align: 'right', value: (p) => money(p.priceLakh) },
];

const numbered = <T,>(xs: readonly T[]) => xs.map((x, i) => ({ ...x, n: i + 1 }));

export function playingXIReport(input: ReportInput, code: FranchiseCode): ReportFile {
  const s = input.snapshot;
  const title = `${franchiseName(code)} - Playing XI`;
  const r = new Report(title, subtitle(s), input.logos?.[code]);
  teamHeader(r, s, code);
  const squad = squadOf(s, code);
  const view = s.franchises.find((f) => f.code === code);
  const xi = (view?.playingXI ?? []).flatMap((id, i) => {
    const p = squad.find((x) => x.id === id);
    if (!p) return [];
    const tag = view?.xiRoles?.[i] ?? null;
    const leader = id === view?.captain ? ' (C)' : id === view?.viceCaptain ? ' (VC)' : '';
    return [{ ...p, name: `${p.name}${leader}`, role: tag ? TAG_LABEL[tag] : p.role }];
  });
  r.heading(`Playing XI (${xi.length} of 11 picked, ${xi.filter((p) => p.isOverseas).length} overseas)`);
  r.table(squadColumns, numbered(xi), { empty: 'The owner has not picked a Playing XI yet.' });
  r.paragraph('C = captain, VC = vice-captain. R = retained player, NEW = bought in this auction. Role is the one the owner set for the XI, otherwise the auction list role. Roles and nationalities that the official retention list does not give are shown as "Not listed".');
  return { filename: `ipl2027-${s.roomId}-${code.toLowerCase()}-playing-xi.pdf`, title, bytes: r.toBytes(input.generatedAt ?? new Date()) };
}

export function squadReport(input: ReportInput, code: FranchiseCode): ReportFile {
  const s = input.snapshot;
  const title = `${franchiseName(code)} - Full squad`;
  const r = new Report(title, subtitle(s), input.logos?.[code]);
  teamHeader(r, s, code);
  const squad = squadOf(s, code);
  r.heading(`Retained players (${squad.filter((p) => p.kind === 'retained').length})`);
  r.table(squadColumns, numbered(squad.filter((p) => p.kind === 'retained')));
  r.heading(`Bought in this auction (${squad.filter((p) => p.kind === 'purchased').length})`);
  r.table(squadColumns, numbered(squad.filter((p) => p.kind === 'purchased')), { empty: 'No players bought yet.' });
  r.paragraph('R = retained player (price is the retention salary), NEW = bought in this auction (price is the accepted bid).');
  return { filename: `ipl2027-${s.roomId}-${code.toLowerCase()}-squad.pdf`, title, bytes: r.toBytes(input.generatedAt ?? new Date()) };
}

export function resultsReport(input: ReportInput): ReportFile {
  const s = input.snapshot;
  const title = 'Complete auction results';
  const r = new Report(title, subtitle(s));
  const sold = s.franchises.reduce((n, f) => n + f.purchases.length, 0);
  r.stats([
    { label: 'Players auctioned', value: `${s.resolvedLots} / ${s.totalLots}` },
    { label: 'Sold', value: String(sold) },
    { label: 'Unsold', value: String(s.unsold.length) },
    { label: 'Total spent', value: money(s.franchises.reduce((n, f) => n + (teamStats(s, f.code)?.spentLakh ?? 0), 0)) },
  ]);
  r.heading('Franchises');
  const rows = FRANCHISE_CODES.map((code) => ({ code, t: teamStats(s, code)!, owner: ownerOf(s, code)?.name ?? '-' }));
  r.table<(typeof rows)[number]>([
    { header: 'Franchise', width: 22, value: (x) => franchiseName(x.code), bold: () => true },
    { header: 'Owner', width: 14, value: (x) => x.owner },
    { header: 'Squad', width: 7, align: 'right', value: (x) => String(x.t.squadCount) },
    { header: 'Overseas', width: 8, align: 'right', value: (x) => String(x.t.overseasCount) },
    { header: 'Retained', width: 8, align: 'right', value: (x) => String(x.t.retainedCount) },
    { header: 'Bought', width: 7, align: 'right', value: (x) => String(x.t.purchasedCount) },
    { header: 'Spent', width: 11, align: 'right', value: (x) => money(x.t.spentLakh) },
    { header: 'Purse left', width: 11, align: 'right', value: (x) => money(x.t.purseLakh) },
  ], rows);
  for (const code of FRANCHISE_CODES) {
    const squad = squadOf(s, code);
    const xi = new Set(s.franchises.find((f) => f.code === code)?.playingXI ?? []);
    r.heading(`${franchiseName(code)} - bought in this auction`);
    r.table(squadColumns, numbered(squad.filter((p) => p.kind === 'purchased')), { empty: 'No players bought.' });
    const xiNames = squad.filter((p) => xi.has(p.id)).map((p) => p.name);
    r.paragraph(`Playing XI: ${xiNames.length ? xiNames.join(', ') : 'not picked'}`);
  }
  return { filename: `ipl2027-${s.roomId}-results.pdf`, title, bytes: r.toBytes(input.generatedAt ?? new Date()) };
}

export function unsoldReport(input: ReportInput): ReportFile {
  const s = input.snapshot;
  const title = 'Unsold players';
  const r = new Report(title, subtitle(s));
  const rows = s.unsold.map((id, i) => {
    const p = auctionPlayer(id);
    const c = catalogPlayer(id);
    return { n: i + 1, name: p?.fullName ?? c?.name ?? id, set: c?.setCode ?? '-', role: p ? ROLE_LABEL[p.specialism] : NOT_LISTED, country: p?.country ?? NOT_LISTED, overseas: c?.isOverseas ?? false, base: c?.basePriceLakh ?? null };
  });
  r.paragraph(`${rows.length} player${rows.length === 1 ? '' : 's'} went unsold.`, { size: 10 });
  r.table<(typeof rows)[number]>([
    { header: '#', width: 5, align: 'right', value: (x) => String(x.n) },
    { header: 'Player', width: 28, value: (x) => x.name, bold: () => true },
    { header: 'Set', width: 8, value: (x) => x.set },
    { header: 'Role', width: 14, value: (x) => x.role },
    { header: 'Nationality', width: 16, value: (x) => x.country },
    { header: 'Overseas', width: 9, align: 'center', value: (x) => (x.overseas ? 'Yes' : 'No') },
    { header: 'Base price', width: 12, align: 'right', value: (x) => money(x.base) },
  ], rows, { empty: 'No unsold players.' });
  return { filename: `ipl2027-${s.roomId}-unsold.pdf`, title, bytes: r.toBytes(input.generatedAt ?? new Date()) };
}

const REASON: Record<string, string> = { timer: 'Clock', host: 'Passed by host', 'no-eligible-bidder': 'No eligible bidder' };

export function historyReport(input: ReportInput): ReportFile {
  const s = input.snapshot;
  const h = input.history;
  const title = 'Full auction history';
  const r = new Report(title, subtitle(s));
  const lots = h?.lots ?? [];
  r.paragraph(`Every player put up in this room, in auction order, with each accepted bid. ${lots.length} of ${s.totalLots} players recorded.`, { size: 10 });
  const rows = lots.map((l) => ({ ...l, name: auctionPlayer(l.playerId)?.fullName ?? catalogPlayer(l.playerId)?.name ?? l.playerId, set: catalogPlayer(l.playerId)?.setCode ?? '-' }));
  r.table<(typeof rows)[number]>([
    { header: 'Lot', width: 5, align: 'right', value: (x) => String(x.index + 1) },
    { header: 'Player', width: 25, value: (x) => x.name, bold: () => true },
    { header: 'Set', width: 7, value: (x) => x.set },
    { header: 'Base', width: 10, align: 'right', value: (x) => money(x.basePriceLakh) },
    { header: 'Bids', width: 6, align: 'right', value: (x) => String(x.bids.length) },
    { header: 'Result', width: 9, value: (x) => (x.outcome === 'sold' ? 'SOLD' : 'UNSOLD'), bold: (x) => x.outcome === 'sold' },
    { header: 'Winner', width: 8, value: (x) => x.franchise ?? '-' },
    { header: 'Price', width: 10, align: 'right', value: (x) => money(x.priceLakh) },
    { header: 'Closed by', width: 13, value: (x) => REASON[x.reason] ?? x.reason },
  ], rows, { empty: 'No players have been auctioned yet.' });

  const bids = rows.flatMap((l) => l.bids.map((b, i) => ({ lot: l.index + 1, name: l.name, n: i + 1, franchise: b.franchise, amount: b.amountLakh, secs: Math.max(0, Math.round((b.at - l.openedAt) / 1000)) })));
  r.heading(`Bid-by-bid record (${bids.length} accepted bid${bids.length === 1 ? '' : 's'})`);
  r.table<(typeof bids)[number]>([
    { header: 'Lot', width: 6, align: 'right', value: (x) => String(x.lot) },
    { header: 'Player', width: 30, value: (x) => x.name },
    { header: 'Bid #', width: 7, align: 'right', value: (x) => String(x.n) },
    { header: 'Franchise', width: 22, value: (x) => franchiseName(x.franchise) },
    { header: 'Amount', width: 12, align: 'right', value: (x) => money(x.amount), bold: () => true },
    { header: 'After', width: 9, align: 'right', value: (x) => `${x.secs}s` },
  ], bids, { empty: 'No bids were placed.' });
  if (h?.final) r.paragraph(`Final result recorded by the server on ${new Date(h.final.completedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC (fingerprint ${h.final.fingerprint}).`);
  return { filename: `ipl2027-${s.roomId}-history.pdf`, title, bytes: r.toBytes(input.generatedAt ?? new Date()) };
}
