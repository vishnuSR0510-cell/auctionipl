/**
 * Dream Playing XI & Squad Builder — pure logic (no React).
 *
 * Data rules:
 * - Auction players (src/data/players.ts) carry role, bowling type, capped status, country and base price from the PDF.
 * - Retained players (src/data/retentions.ts) carry ONLY name, overseas flag, traded flag and salary. Their role is
 *   never inferred: in a lineup it stays "not assigned" until the visitor tags it, and unassigned players are reported
 *   as not assessed by the score.
 * - Nothing here changes either dataset.
 */
import type { FranchiseCode, Player, PlayerStatus, RetainedPlayer, Specialism } from '../types';
import { players } from '../data/players';
import { retainedPlayers } from '../data/retentions';
import { franchiseByCode, type FranchiseSummary } from './retentions';
import { intlCaps, priceLabel } from './format';

/* ---------------- roles ---------------- */

/** Role of a player inside a visitor's XI. For auction players the default comes from the PDF. */
export type RoleTag = 'BAT' | 'WK' | 'AR_PACE' | 'AR_SPIN' | 'PACE' | 'SPIN';

export const ROLE_TAGS: { tag: RoleTag; label: string; short: string }[] = [
  { tag: 'BAT', label: 'Batter', short: 'BAT' },
  { tag: 'WK', label: 'Wicketkeeper', short: 'WK' },
  { tag: 'AR_PACE', label: 'All-Rounder (pace)', short: 'AR·P' },
  { tag: 'AR_SPIN', label: 'All-Rounder (spin)', short: 'AR·S' },
  { tag: 'PACE', label: 'Fast Bowler', short: 'PACE' },
  { tag: 'SPIN', label: 'Spin Bowler', short: 'SPIN' },
];
export const TAG_LABEL = Object.fromEntries(ROLE_TAGS.map((r) => [r.tag, r.label])) as Record<RoleTag, string>;
const TAG_SET = new Set<string>(ROLE_TAGS.map((r) => r.tag));
export const isRoleTag = (v: unknown): v is RoleTag => typeof v === 'string' && TAG_SET.has(v);

const isAR = (t: RoleTag | null) => t === 'AR_PACE' || t === 'AR_SPIN';
const isBowler = (t: RoleTag | null) => t === 'PACE' || t === 'SPIN';
const isBat = (t: RoleTag | null) => t === 'BAT' || t === 'WK';

/** Role straight from the PDF fields: specialism + bowling type. Null when the PDF does not say. */
export function datasetTag(p: Player): RoleTag | null {
  switch (p.specialism) {
    case 'BATTER': return 'BAT';
    case 'WICKETKEEPER': return 'WK';
    case 'ALL-ROUNDER': return p.bowlingType === 'Pace' ? 'AR_PACE' : p.bowlingType === 'Spin' ? 'AR_SPIN' : null;
    case 'BOWLER': return p.bowlingType === 'Pace' ? 'PACE' : p.bowlingType === 'Spin' ? 'SPIN' : null;
    default: return null;
  }
}

/* ---------------- unified player pool ---------------- */

export interface PoolPlayer {
  key: string; // the dataset id (auction "001-…" or retained "ret27-…" — the two never collide)
  kind: 'retained' | 'auction';
  name: string;
  overseas: boolean; // auction: country ≠ India; retained: "*" in the retention PDF
  country: string | null; // retained list prints no country
  specialism: Specialism | null; // retained list prints no role
  bowlingType: 'Pace' | 'Spin' | null;
  status: PlayerStatus | null; // retained list prints no capped status
  basePriceLakh: number | null; // auction only
  salaryLakh: number | null; // retained only
  franchise: FranchiseCode | null; // retaining franchise (retained only)
  tag: RoleTag | null; // dataset role, null for retained players
  auction?: Player;
  retained?: RetainedPlayer;
}

const fromAuction = (p: Player): PoolPlayer => ({
  key: p.id, kind: 'auction', name: p.fullName, overseas: p.country !== 'India', country: p.country,
  specialism: p.specialism, bowlingType: p.bowlingType, status: p.status, basePriceLakh: p.basePriceLakh,
  salaryLakh: null, franchise: null, tag: datasetTag(p), auction: p,
});
const fromRetained = (r: RetainedPlayer): PoolPlayer => ({
  key: r.id, kind: 'retained', name: r.name, overseas: r.isOverseas, country: null, specialism: null,
  bowlingType: null, status: null, basePriceLakh: null, salaryLakh: r.salaryLakh, franchise: r.franchise,
  tag: null, retained: r,
});

export const auctionPool: PoolPlayer[] = players.map(fromAuction);
const retainedPool: PoolPlayer[] = retainedPlayers.map(fromRetained);
export const poolByKey = new Map<string, PoolPlayer>([...auctionPool, ...retainedPool].map((p) => [p.key, p]));
export const retainedPoolFor = (code: FranchiseCode) => retainedPool.filter((p) => p.franchise === code);

/** A key is valid for a franchise's lineup if it is an auction player or one of that franchise's retained players. */
export function keyAllowed(key: string, code: FranchiseCode): boolean {
  const p = poolByKey.get(key);
  return !!p && (p.kind === 'auction' || p.franchise === code);
}

export const FRANCHISE_CODES: FranchiseCode[] = ['CSK', 'MI', 'RCB', 'KKR', 'DC', 'RR', 'SRH', 'PBKS', 'GT', 'LSG'];
export const isFranchiseCode = (v: unknown): v is FranchiseCode => typeof v === 'string' && (FRANCHISE_CODES as string[]).includes(v);

/* ---------------- slots & lineups ---------------- */

export interface SlotDef { label: string; short: string; zone: 'top' | 'bottom' }
/** Default position labels — not restrictions: any player may go in any slot. */
export const SLOTS: SlotDef[] = [
  { label: 'Opening Batter 1', short: 'Opener', zone: 'top' },
  { label: 'Opening Batter 2', short: 'Opener', zone: 'top' },
  { label: 'Middle Order 1', short: 'No. 3', zone: 'top' },
  { label: 'Middle Order 2', short: 'No. 4', zone: 'top' },
  { label: 'Middle Order 3', short: 'No. 5', zone: 'top' },
  { label: 'Finisher', short: 'No. 6', zone: 'top' },
  { label: 'Bowler 1', short: 'Bowler', zone: 'bottom' },
  { label: 'Bowler 2', short: 'Bowler', zone: 'bottom' },
  { label: 'Bowler 3', short: 'Bowler', zone: 'bottom' },
  { label: 'Bowler 4', short: 'Bowler', zone: 'bottom' },
  { label: 'Flexible Player / All-Rounder', short: 'Flex', zone: 'bottom' },
];
export const XI_SIZE = SLOTS.length; // 11

export interface LineupSlot { key: string; tag: RoleTag | null }
export interface Lineup {
  franchise: FranchiseCode;
  slots: (LineupSlot | null)[]; // always length 11; index = batting/bowling position
  impact: LineupSlot | null;
  captain: string | null; // key of a player in the XI
  viceCaptain: string | null; // key of a different player in the XI
  savedId: string | null; // the saved XI this draft was loaded from, if any
}
export interface SavedLineup extends Omit<Lineup, 'savedId'> { id: string; name: string; createdAt: string; updatedAt: string }

export const emptyLineup = (franchise: FranchiseCode): Lineup => ({ franchise, slots: Array(XI_SIZE).fill(null), impact: null, captain: null, viceCaptain: null, savedId: null });

/** Captain / vice-captain must be two different players who are in the XI; anything else is cleared. */
export function fixLeaders<T extends Pick<Lineup, 'slots' | 'captain' | 'viceCaptain'>>(l: T): T {
  const inXi = new Set(l.slots.filter((s): s is LineupSlot => !!s).map((s) => s.key));
  const captain = l.captain && inXi.has(l.captain) ? l.captain : null;
  const viceCaptain = l.viceCaptain && inXi.has(l.viceCaptain) && l.viceCaptain !== captain ? l.viceCaptain : null;
  return captain === l.captain && viceCaptain === l.viceCaptain ? l : { ...l, captain, viceCaptain };
}

/** Every key currently used in the XI or as Impact Player. */
export const usedKeys = (l: Pick<Lineup, 'slots' | 'impact'>) =>
  [...l.slots.filter((s): s is LineupSlot => !!s).map((s) => s.key), ...(l.impact ? [l.impact.key] : [])];

/** Default role tag when a player is added: dataset role for auction players, unassigned for retained. */
export const defaultSlot = (p: PoolPlayer): LineupSlot => ({ key: p.key, tag: p.tag });

/** Re-validate anything read back from localStorage: unknown/duplicate/foreign players are dropped. */
export function sanitizeSlot(raw: unknown, code: FranchiseCode, seen: Set<string>): LineupSlot | null {
  if (!raw || typeof raw !== 'object') return null;
  const { key, tag } = raw as { key?: unknown; tag?: unknown };
  if (typeof key !== 'string' || seen.has(key) || !keyAllowed(key, code)) return null;
  seen.add(key);
  return { key, tag: isRoleTag(tag) ? tag : null };
}
export function sanitizeLineupCore(raw: unknown, code: FranchiseCode): Pick<Lineup, 'slots' | 'impact' | 'captain' | 'viceCaptain'> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { slots?: unknown; impact?: unknown; captain?: unknown; viceCaptain?: unknown };
  const seen = new Set<string>();
  const arr = Array.isArray(r.slots) ? r.slots : [];
  const slots = Array.from({ length: XI_SIZE }, (_, i) => sanitizeSlot(arr[i], code, seen));
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return fixLeaders({ slots, impact: sanitizeSlot(r.impact, code, seen), captain: str(r.captain), viceCaptain: str(r.viceCaptain) });
}

/* ---------------- squad balance score ---------------- */

export interface ScoreCategory { id: string; label: string; max: number; points: number; detail: string; rule: string }
export interface SquadScore {
  total: number; // 0–100, rounded
  categories: ScoreCategory[];
  filled: number;
  unassigned: string[]; // names of selected players with no role tag (not assessed)
  overseas: number;
  warnings: string[];
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Deterministic role-balance score. Uses only role tags (PDF role for auction players, visitor tag for retained
 * players) and the overseas flag from the datasets. It does not use form, statistics or quality.
 */
export function scoreLineup(l: Pick<Lineup, 'slots' | 'impact'>): SquadScore {
  const s = l.slots;
  const tags = s.map((x) => x?.tag ?? null);
  const picked = s.filter((x): x is LineupSlot => !!x);
  const pickedTags = picked.map((x) => x.tag);
  const unassigned = picked.filter((x) => !x.tag).map((x) => poolByKey.get(x.key)?.name ?? x.key);

  const batFit = (t: RoleTag | null) => (isBat(t) ? 1 : isAR(t) ? 0.5 : 0);
  const opening = [0, 1].reduce((a, i) => a + batFit(tags[i]) * 7.5, 0);
  const middle = [2, 3, 4].reduce((a, i) => a + batFit(tags[i]) * 5, 0);
  const finisher = isBat(tags[5]) || isAR(tags[5]) ? 10 : 0;

  const bowlers = pickedTags.filter(isBowler).length;
  const ars = pickedTags.filter(isAR).length;
  const options = bowlers + ars * 0.5;
  const hasPace = pickedTags.some((t) => t === 'PACE' || t === 'AR_PACE');
  const hasSpin = pickedTags.some((t) => t === 'SPIN' || t === 'AR_SPIN');
  const bowling = (Math.min(options, 5) / 5) * 20 + (hasPace ? 2.5 : 0) + (hasSpin ? 2.5 : 0);

  const arPts = [0, 8, 15, 15, 10][ars] ?? 5;
  const wks = pickedTags.filter((t) => t === 'WK').length;
  const overseas = picked.filter((x) => poolByKey.get(x.key)?.overseas).length;
  const osPts = picked.length === 0 ? 0 : overseas > 4 ? 0 : overseas >= 3 ? 10 : overseas >= 1 ? 6 : 4;

  const categories: ScoreCategory[] = [
    { id: 'opening', label: 'Opening strength', max: 15, points: opening,
      detail: `${[0, 1].filter((i) => isBat(tags[i])).length} of 2 opening slots hold a batter or wicketkeeper`,
      rule: 'Each opening slot: batter/wicketkeeper 7.5, all-rounder 3.75, bowler or no role 0.' },
    { id: 'middle', label: 'Middle-order strength', max: 15, points: middle,
      detail: `${[2, 3, 4].filter((i) => isBat(tags[i])).length} of 3 middle-order slots hold a batter or wicketkeeper`,
      rule: 'Each middle-order slot: batter/wicketkeeper 5, all-rounder 2.5, bowler or no role 0.' },
    { id: 'finisher', label: 'Finishing ability', max: 10, points: finisher,
      detail: tags[5] ? `Finisher slot: ${TAG_LABEL[tags[5]]}` : s[5] ? 'Finisher slot: role not assigned' : 'Finisher slot empty',
      rule: 'Finisher slot holds a batter, wicketkeeper or all-rounder: 10; otherwise 0.' },
    { id: 'bowling', label: 'Bowling depth', max: 25, points: bowling,
      detail: `${options} bowling options (${bowlers} bowlers + ${ars} all-rounders × 0.5) · pace ${hasPace ? '✓' : '✗'} · spin ${hasSpin ? '✓' : '✗'}`,
      rule: 'Bowling options = bowlers + half of each all-rounder; 4 points per option up to 5 options (20), plus 2.5 for any pace option and 2.5 for any spin option.' },
    { id: 'allrounders', label: 'All-rounder balance', max: 15, points: arPts,
      detail: `${ars} all-rounder${ars === 1 ? '' : 's'}`,
      rule: 'All-rounders in the XI: 0 → 0, 1 → 8, 2–3 → 15, 4 → 10, 5 or more → 5.' },
    { id: 'keeper', label: 'Wicketkeeping availability', max: 10, points: wks > 0 ? 10 : 0,
      detail: wks > 0 ? `${wks} wicketkeeper${wks === 1 ? '' : 's'} in the XI` : 'No wicketkeeper in the XI',
      rule: 'At least one wicketkeeper: 10; none: 0.' },
    { id: 'overseas', label: 'Overseas balance', max: 10, points: osPts,
      detail: `${overseas} overseas player${overseas === 1 ? '' : 's'} (limit 4)`,
      rule: 'IPL playing conditions allow at most 4 overseas players in an XI. 3–4 → 10, 1–2 → 6, 0 → 4, more than 4 → 0.' },
  ].map((c) => ({ ...c, points: round1(c.points) }));

  const warnings: string[] = [];
  if (overseas > 4) warnings.push(`${overseas} overseas players selected — IPL playing conditions allow at most 4 in an XI.`);
  const imp = l.impact ? poolByKey.get(l.impact.key) : null;
  if (imp?.overseas && overseas >= 4) warnings.push('Impact Player is overseas while the XI already has 4 overseas players — under IPL playing conditions the substitute would then have to be Indian.');
  if (picked.length > 0 && wks === 0) warnings.push('No wicketkeeper tagged in the XI.');

  return { total: Math.round(categories.reduce((a, c) => a + c.points, 0)), categories, filled: picked.length, unassigned, overseas, warnings };
}

/* ---------------- ranking & suggestions ---------------- */

/**
 * Deterministic ordering for suggestions, using only PDF fields: played for this franchise in IPL 2026 first, then
 * capped status, total international caps, IPL appearances, base price and finally PDF order. It is an ordering, not
 * a quality rating.
 */
export function rankAuction(list: Player[], code: FranchiseCode): Player[] {
  const statusRank = (s: PlayerStatus) => (s === 'Capped' ? 0 : s === 'Associate' ? 1 : 2);
  return [...list].sort((a, b) =>
    Number(b.ipl2026Team === code) - Number(a.ipl2026Team === code)
    || statusRank(a.status) - statusRank(b.status)
    || intlCaps(b) - intlCaps(a)
    || (b.iplAppearances ?? -1) - (a.iplAppearances ?? -1)
    || b.basePriceLakh - a.basePriceLakh
    || a.sr - b.sr);
}

export type NeedId = 'BAT' | 'WK' | 'AR_PACE' | 'AR_SPIN' | 'PACE' | 'SPIN';
export const NEEDS: { id: NeedId; label: string; match: (p: Player) => boolean }[] = [
  { id: 'BAT', label: 'Top & middle-order batters', match: (p) => p.specialism === 'BATTER' },
  { id: 'WK', label: 'Wicketkeepers', match: (p) => p.specialism === 'WICKETKEEPER' },
  { id: 'AR_PACE', label: 'Pace-bowling all-rounders', match: (p) => p.specialism === 'ALL-ROUNDER' && p.bowlingType === 'Pace' },
  { id: 'AR_SPIN', label: 'Spin-bowling all-rounders', match: (p) => p.specialism === 'ALL-ROUNDER' && p.bowlingType === 'Spin' },
  { id: 'PACE', label: 'Fast bowlers', match: (p) => p.specialism === 'BOWLER' && p.bowlingType === 'Pace' },
  { id: 'SPIN', label: 'Spin bowlers', match: (p) => p.specialism === 'BOWLER' && p.bowlingType === 'Spin' },
];
const NEED_BY_ID = Object.fromEntries(NEEDS.map((n) => [n.id, n])) as Record<NeedId, (typeof NEEDS)[number]>;

/** Role gaps of the visitor's own XI, from its role tags. Empty when nothing is tagged yet. */
export function lineupGaps(l: Pick<Lineup, 'slots'>): { id: NeedId; why: string }[] {
  const tags = l.slots.map((x) => x?.tag ?? null).filter((t): t is RoleTag => !!t);
  if (tags.length === 0) return [];
  const gaps: { id: NeedId; why: string }[] = [];
  const n = (f: (t: RoleTag) => boolean) => tags.filter(f).length;
  if (n((t) => t === 'WK') === 0) gaps.push({ id: 'WK', why: 'no wicketkeeper in your XI' });
  if (n((t) => t === 'SPIN' || t === 'AR_SPIN') === 0) gaps.push({ id: 'SPIN', why: 'no spin option in your XI' });
  if (n((t) => t === 'PACE' || t === 'AR_PACE') === 0) gaps.push({ id: 'PACE', why: 'no pace option in your XI' });
  const options = n(isBowler) + n(isAR) * 0.5;
  if (options < 5 && !gaps.some((g) => g.id === 'PACE' || g.id === 'SPIN')) gaps.push({ id: 'PACE', why: `only ${options} bowling options in your XI (5 is the full quota)` });
  const batting = n(isBat) + n(isAR) * 0.5;
  if (batting < 6) gaps.push({ id: 'BAT', why: `batting depth of ${batting} (batters + half of each all-rounder) is below 6` });
  if (n(isAR) < 2) gaps.push({ id: 'AR_PACE', why: `${n(isAR)} all-rounder${n(isAR) === 1 ? '' : 's'} in your XI` }, { id: 'AR_SPIN', why: `${n(isAR)} all-rounder${n(isAR) === 1 ? '' : 's'} in your XI` });
  return gaps;
}

export interface Suggestion { player: Player; need: NeedId; reasons: string[] }

/** Factual reasons only — every line comes from a dataset field. */
export function reasonsFor(p: Player, code: FranchiseCode, f: FranchiseSummary | undefined, needWhy?: string): string[] {
  const r: string[] = [];
  if (needWhy) r.push(`Fills a gap: ${needWhy}`);
  if (p.ipl2026Team === code) r.push(`Played for ${code} in IPL 2026${p.ipl2026Matches !== null ? ` (${p.ipl2026Matches} match${p.ipl2026Matches === 1 ? '' : 'es'})` : ''}`);
  const caps = intlCaps(p);
  if (caps > 0) r.push(`${caps} international caps (Test ${p.testCaps ?? 0} · ODI ${p.odiCaps ?? 0} · T20I ${p.t20iCaps ?? 0})`);
  if (p.iplAppearances) r.push(`${p.iplAppearances} IPL appearances`);
  if (f) {
    if (p.country !== 'India') r.push(`Overseas — ${code} has ${f.availableOverseasSlots} overseas slot${f.availableOverseasSlots === 1 ? '' : 's'} left`);
    r.push(`Base price ${priceLabel(p.basePriceLakh)} = ${((p.basePriceLakh / f.purseLakh) * 100).toFixed(1)}% of ${code}'s remaining purse`);
  }
  return r;
}

/** Impact Player suggestions from the auction pool, driven by the XI's gaps. */
export function impactSuggestions(l: Lineup, limit = 4): { suggestions: Suggestion[]; basis: string } {
  const f = franchiseByCode(l.franchise);
  const used = new Set(usedKeys(l));
  const xiOverseas = l.slots.filter((x) => x && poolByKey.get(x.key)?.overseas).length;
  let gaps = lineupGaps(l);
  let basis = gaps.length ? `Based on your XI: ${gaps.map((g) => g.why).filter((w, i, a) => a.indexOf(w) === i).join('; ')}.` : '';
  if (!gaps.length) {
    gaps = [{ id: 'AR_PACE', why: '' }, { id: 'AR_SPIN', why: '' }];
    basis = l.slots.some(Boolean)
      ? 'No role gap found in your tagged XI, so flexible all-rounders are suggested.'
      : 'Your XI is empty, so flexible all-rounders are suggested. Add players to get gap-based suggestions.';
  }
  const out: Suggestion[] = [];
  const seen = new Set<string>();
  for (let round = 0; out.length < limit && round < limit; round++) {
    for (const g of gaps) {
      if (out.length >= limit) break;
      const pool = players.filter((p) => NEED_BY_ID[g.id].match(p) && !used.has(p.id) && !seen.has(p.id) && (xiOverseas < 4 || p.country === 'India'));
      const pick = rankAuction(pool, l.franchise)[0];
      if (!pick) continue;
      seen.add(pick.id);
      out.push({ player: pick, need: g.id, reasons: reasonsFor(pick, l.franchise, f, g.why || undefined) });
    }
  }
  if (xiOverseas >= 4) basis += ` Only Indian players are suggested because the XI already has ${xiOverseas} overseas players (the limit is 4).`;
  return { suggestions: out, basis };
}

export interface TargetGroup { need: (typeof NEEDS)[number]; priority: string | null; rows: Suggestion[] }

/** Auction targets for a franchise: role groups from the 282-player list, filtered by its purse and overseas slots. */
export function auctionTargets(code: FranchiseCode, l: Lineup | null, perGroup = 3) {
  const f = franchiseByCode(code)!;
  const used = new Set(l ? usedKeys(l) : []);
  const gaps = l ? lineupGaps(l) : [];
  const gapWhy = new Map<NeedId, string>();
  for (const g of gaps) if (!gapWhy.has(g.id)) gapWhy.set(g.id, g.why);
  const osOpen = f.availableOverseasSlots > 0;
  const eligible = players.filter((p) => !used.has(p.id) && p.basePriceLakh <= f.purseLakh && (osOpen || p.country === 'India'));
  const groups: TargetGroup[] = NEEDS.map((need) => {
    const why = gapWhy.get(need.id) ?? null;
    const ranked = rankAuction(eligible.filter(need.match), code).slice(0, why ? perGroup + 1 : perGroup);
    return { need, priority: why, rows: ranked.map((p) => ({ player: p, need: need.id, reasons: reasonsFor(p, code, f, why ?? undefined) })) };
  });
  // Priority groups first, in the order their gaps were found (e.g. a missing wicketkeeper before batting depth).
  const gapOrder = [...gapWhy.keys()];
  const rank = (g: TargetGroup) => (g.priority ? gapOrder.indexOf(g.need.id) : gapOrder.length + NEEDS.indexOf(g.need));
  groups.sort((a, b) => rank(a) - rank(b));
  return { franchise: f, groups, gapsKnown: gaps.length > 0, osOpen, eligibleCount: eligible.length };
}
