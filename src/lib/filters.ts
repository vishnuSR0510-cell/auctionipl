import type { Player } from '../types';
import { auctionSets } from './sets';

export type SortKey = 'sr' | 'name' | 'age-asc' | 'age-desc' | 'price-desc' | 'price-asc' | 'set';

export interface Filters {
  q: string;
  roles: string[]; // specialism values
  countries: string[];
  states: string[];
  setCodes: string[];
  prices: number[];
  statuses: string[];
  teams: string[]; // IPL 2026 team abbrev, or "__none"
  batting: string[];
  bowlingCats: string[]; // bowlingCategory or "__none"
  bowlingTypes: string[]; // Pace | Spin
  ageMin: number | null;
  ageMax: number | null;
  sort: SortKey;
}

export const emptyFilters = (): Filters => ({
  q: '', roles: [], countries: [], states: [], setCodes: [], prices: [], statuses: [], teams: [],
  batting: [], bowlingCats: [], bowlingTypes: [], ageMin: null, ageMax: null, sort: 'sr',
});

export function activeFilterCount(f: Filters): number {
  return (
    (f.q.trim() ? 1 : 0) + f.roles.length + f.countries.length + f.states.length + f.setCodes.length + f.prices.length +
    f.statuses.length + f.teams.length + f.batting.length + f.bowlingCats.length + f.bowlingTypes.length +
    (f.ageMin !== null ? 1 : 0) + (f.ageMax !== null ? 1 : 0)
  );
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function applyFilters(list: Player[], f: Filters): Player[] {
  const terms = norm(f.q.trim()).split(/\s+/).filter(Boolean);
  const out = list.filter((p) => {
    if (terms.length) {
      const hay = norm(`${p.fullName} ${p.country} ${p.setCode} ${p.stateAssociation ?? ''} ${p.ipl2026Team ?? ''}`);
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    if (f.roles.length && !f.roles.includes(p.specialism)) return false;
    if (f.countries.length && !f.countries.includes(p.country)) return false;
    if (f.states.length && !f.states.includes(p.stateAssociation ?? '__none')) return false;
    if (f.setCodes.length && !f.setCodes.includes(p.setCode)) return false;
    if (f.prices.length && !f.prices.includes(p.basePriceLakh)) return false;
    if (f.statuses.length && !f.statuses.includes(p.status)) return false;
    if (f.teams.length && !f.teams.includes(p.ipl2026Team ?? '__none')) return false;
    if (f.batting.length && !f.batting.includes(p.battingStyle)) return false;
    if (f.bowlingCats.length && !f.bowlingCats.includes(p.bowlingCategory ?? '__none')) return false;
    if (f.bowlingTypes.length && !f.bowlingTypes.includes(p.bowlingType ?? '__none')) return false;
    if (f.ageMin !== null && p.age < f.ageMin) return false;
    if (f.ageMax !== null && p.age > f.ageMax) return false;
    return true;
  });
  return sortPlayers(out, f.sort);
}

const setOrder = new Map(auctionSets.map((s, i) => [s.code, i]));

export function sortPlayers(list: Player[], sort: SortKey): Player[] {
  const a = [...list];
  switch (sort) {
    case 'name': return a.sort((x, y) => x.fullName.localeCompare(y.fullName));
    case 'age-asc': return a.sort((x, y) => x.age - y.age || x.dobISO.localeCompare(y.dobISO) * -1);
    case 'age-desc': return a.sort((x, y) => y.age - x.age || x.dobISO.localeCompare(y.dobISO));
    case 'price-desc': return a.sort((x, y) => y.basePriceLakh - x.basePriceLakh || x.sr - y.sr);
    case 'price-asc': return a.sort((x, y) => x.basePriceLakh - y.basePriceLakh || x.sr - y.sr);
    case 'set': return a.sort((x, y) => (setOrder.get(x.setCode)! - setOrder.get(y.setCode)!) || x.sr - y.sr);
    default: return a.sort((x, y) => x.sr - y.sr);
  }
}

export const SORT_LABEL: Record<SortKey, string> = {
  sr: 'PDF order (Sr. No.)', name: 'Name (A–Z)', 'age-asc': 'Age (youngest)', 'age-desc': 'Age (oldest)',
  'price-desc': 'Base price (high → low)', 'price-asc': 'Base price (low → high)', set: 'Auction set',
};
