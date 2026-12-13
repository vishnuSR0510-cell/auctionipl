// Auction catalogue and opening franchise states, built from the project's existing datasets.
// Nothing here is copied: players come from src/data/players.ts (via the set grouping in src/lib/sets.ts),
// squads and purses come from the retention calculations in src/lib/retentions.ts (roster changes applied).

import { auctionSets } from '../src/lib/sets';
import { franchiseSummaries } from '../src/lib/retentions';
import type { FranchiseCode, PlayerStatus, Specialism } from '../src/types';
import { isOverseasCountry, MIN_BASE_PRICE_LAKH, standingProblems, type TeamStanding } from './rules';

export type { FranchiseCode };

export const FRANCHISE_CODES: readonly FranchiseCode[] = ['CSK', 'DC', 'GT', 'KKR', 'LSG', 'MI', 'PBKS', 'RR', 'RCB', 'SRH'];

/** The fields the auction needs. Photos and full details stay in the existing player record, looked up by id. */
export interface CatalogPlayer {
  id: string;
  sr: number;
  name: string;
  country: string;
  isOverseas: boolean;
  specialism: Specialism;
  status: PlayerStatus;
  setCode: string;
  setNo: number;
  basePriceLakh: number;
}

export interface CatalogSet {
  code: string;
  setNo: number;
  description: string;
  /** Player ids in official list order (before any per-room shuffle). */
  playerIds: string[];
}

export interface RetainedEntry {
  id: string;
  name: string;
  isOverseas: boolean;
  isTraded: boolean;
  salaryLakh: number;
}

export interface OpeningFranchiseState extends TeamStanding {
  code: FranchiseCode;
  name: string;
  retained: RetainedEntry[];
}

// ---------------------------------------------------------------- catalogue

export const catalogSets: readonly CatalogSet[] = auctionSets.map((s) => ({
  code: s.code,
  setNo: s.setNo,
  description: s.description,
  playerIds: s.players.map((p) => p.id),
}));

/** All 282 players in official set order (set number, then list order inside the set). */
export const catalogPlayers: readonly CatalogPlayer[] = auctionSets.flatMap((s) =>
  s.players.map((p) => ({
    id: p.id,
    sr: p.sr,
    name: p.fullName,
    country: p.country,
    isOverseas: isOverseasCountry(p.country),
    specialism: p.specialism,
    status: p.status,
    setCode: p.setCode,
    setNo: p.setNo,
    basePriceLakh: p.basePriceLakh,
  })),
);

const byId = new Map(catalogPlayers.map((p) => [p.id, p]));
export const catalogPlayer = (id: string): CatalogPlayer | undefined => byId.get(id);

// ---------------------------------------------------------------- opening franchise states

export const openingFranchiseStates: readonly OpeningFranchiseState[] = FRANCHISE_CODES.map((code) => {
  const f = franchiseSummaries.find((s) => s.code === code);
  if (!f) throw new Error(`Franchise ${code} missing from the retention data`);
  return {
    code,
    name: f.name,
    purseLakh: f.purseLakh,
    squadCount: f.retainedCount,
    overseasCount: f.overseasCount,
    retained: f.players.map((p) => ({ id: p.id, name: p.name, isOverseas: p.isOverseas, isTraded: p.isTraded, salaryLakh: p.salaryLakh })),
  };
});

export const openingState = (code: FranchiseCode): OpeningFranchiseState | undefined => openingFranchiseStates.find((f) => f.code === code);

/** Problems with the catalogue or opening states. Empty = fit to run an auction. */
export function catalogProblems(): string[] {
  const p: string[] = [];
  const ids = new Set(catalogPlayers.map((x) => x.id));
  if (ids.size !== catalogPlayers.length) p.push('duplicate auction player ids');
  for (const x of catalogPlayers) {
    if (!Number.isSafeInteger(x.basePriceLakh) || x.basePriceLakh < MIN_BASE_PRICE_LAKH) p.push(`${x.id}: invalid base price ${x.basePriceLakh}`);
  }
  for (let i = 1; i < catalogSets.length; i++) {
    if (catalogSets[i].setNo <= catalogSets[i - 1].setNo) p.push(`set ${catalogSets[i].code} is out of order`);
  }
  const retainedIds = new Set<string>();
  for (const f of openingFranchiseStates) {
    for (const msg of standingProblems(f)) p.push(`${f.code}: ${msg}`);
    if (f.retained.length !== f.squadCount) p.push(`${f.code}: retained list and squad count differ`);
    for (const r of f.retained) {
      if (ids.has(r.id)) p.push(`${f.code}: retained id ${r.id} is also an auction id`);
      if (retainedIds.has(r.id)) p.push(`${r.id} is retained by two franchises`);
      retainedIds.add(r.id);
    }
  }
  return p;
}

// ---------------------------------------------------------------- per-room order

/** Returns an integer in [0, maxExclusive). Must be unbiased; the server passes cryptoRandomInt. */
export type RandomInt = (maxExclusive: number) => number;

/** shared/ is compiled without DOM typings (it also runs in a Worker), so declare the one Web Crypto call used. */
const webCrypto = () => (globalThis as unknown as { crypto: { getRandomValues(a: Uint32Array): Uint32Array } }).crypto;

/** Unbiased random integer from the Web Crypto API (available in Workers, browsers and Node 20+). */
export const cryptoRandomInt: RandomInt = (maxExclusive) => {
  if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > 2 ** 32) throw new RangeError(`bad range ${maxExclusive}`);
  const limit = Math.floor(2 ** 32 / maxExclusive) * maxExclusive; // reject the tail to avoid modulo bias
  const buf = new Uint32Array(1);
  for (;;) {
    webCrypto().getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % maxExclusive;
  }
};

/** Fisher–Yates shuffle on a copy. */
export function shuffle<T>(items: readonly T[], randomInt: RandomInt): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) throw new RangeError(`randomInt(${i + 1}) returned ${j}`);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The auction order for one room: sets stay in official order, players are shuffled only within their own set. */
export function auctionOrder(randomInt: RandomInt): string[] {
  return catalogSets.flatMap((s) => shuffle(s.playerIds, randomInt));
}
