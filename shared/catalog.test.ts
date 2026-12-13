import { describe, expect, it } from 'vitest';
import { players } from '../src/data/players';
import { retainedPlayers } from '../src/data/retentions';
import { franchises } from '../src/data/franchises';
import {
  auctionOrder, catalogPlayer, catalogPlayers, catalogProblems, catalogSets, cryptoRandomInt, FRANCHISE_CODES,
  openingFranchiseStates, shuffle, type RandomInt,
} from './catalog';
import { DATASET_HASH, DATASET_VERSION, datasetFingerprintSource, fnv1a32 } from './datasetVersion';
import { FRANCHISE_COUNT, MAX_OVERSEAS, MAX_SQUAD, standingProblems } from './rules';

/** Deterministic, seedable RandomInt for tests (the server uses cryptoRandomInt). */
const seeded = (seed: number): RandomInt => (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n);

// ======================================================================== catalogue
describe('auction catalogue', () => {
  it('contains all 282 players, each exactly once', () => {
    expect(catalogPlayers).toHaveLength(282);
    expect(new Set(catalogPlayers.map((p) => p.id)).size).toBe(282);
    expect(new Set(catalogPlayers.map((p) => p.id))).toEqual(new Set(players.map((p) => p.id)));
  });

  it('preserves every player record field it carries, unchanged', () => {
    for (const src of players) {
      const c = catalogPlayer(src.id)!;
      expect(c).toBeDefined();
      expect([c.sr, c.name, c.country, c.specialism, c.status, c.setCode, c.setNo, c.basePriceLakh])
        .toEqual([src.sr, src.fullName, src.country, src.specialism, src.status, src.setCode, src.setNo, src.basePriceLakh]);
    }
  });

  it('lists players in official order: set number, then list order (serial 1–282)', () => {
    expect(catalogPlayers.map((p) => p.sr)).toEqual(Array.from({ length: 282 }, (_, i) => i + 1));
  });

  it('keeps the 39 auction sets in set-number order, each holding only its own players', () => {
    expect(catalogSets).toHaveLength(39);
    expect(catalogSets.map((s) => s.setNo)).toEqual(Array.from({ length: 39 }, (_, i) => i + 1));
    expect(catalogSets[0].code).toBe('BA1');
    expect(catalogSets[38].code).toBe('UAL9');
    for (const s of catalogSets) for (const id of s.playerIds) expect(catalogPlayer(id)!.setCode).toBe(s.code);
    expect(catalogSets.reduce((n, s) => n + s.playerIds.length, 0)).toBe(282);
  });

  it('marks overseas players by country: 208 Indian, 74 overseas (USA and Zimbabwe included)', () => {
    expect(catalogPlayers.filter((p) => !p.isOverseas)).toHaveLength(208);
    expect(catalogPlayers.filter((p) => p.isOverseas)).toHaveLength(74);
    for (const p of catalogPlayers) expect(p.isOverseas).toBe(p.country !== 'India');
    expect(catalogPlayers.filter((p) => p.country === 'USA').every((p) => p.isOverseas)).toBe(true);
  });

  it('every base price is a whole number of lakh, at least ₹30 L', () => {
    for (const p of catalogPlayers) {
      expect(Number.isSafeInteger(p.basePriceLakh)).toBe(true);
      expect(p.basePriceLakh).toBeGreaterThanOrEqual(30);
    }
  });

  it('reports no catalogue problems', () => {
    expect(catalogProblems()).toEqual([]);
  });
});

// ======================================================================== per-room order
describe('auction order (randomised inside each set only)', () => {
  it('keeps every set contiguous and in order, and each set is a permutation of itself', () => {
    const order = auctionOrder(seeded(42));
    expect(order).toHaveLength(282);
    let i = 0;
    for (const s of catalogSets) {
      const chunk = order.slice(i, i + s.playerIds.length);
      expect([...chunk].sort()).toEqual([...s.playerIds].sort());
      i += s.playerIds.length;
    }
  });

  it('actually shuffles, and different seeds give different orders', () => {
    const official = catalogSets.flatMap((s) => s.playerIds);
    const a = auctionOrder(seeded(1));
    const b = auctionOrder(seeded(2));
    expect(a).not.toEqual(official);
    expect(a).not.toEqual(b);
  });

  it('works with the cryptographic random source', () => {
    const order = auctionOrder(cryptoRandomInt);
    expect(new Set(order).size).toBe(282);
  });

  it('cryptoRandomInt stays in range', () => {
    for (let i = 0; i < 2000; i++) {
      const v = cryptoRandomInt(10);
      expect(Number.isInteger(v) && v >= 0 && v < 10).toBe(true);
    }
    expect(cryptoRandomInt(1)).toBe(0);
    expect(() => cryptoRandomInt(0)).toThrow(RangeError);
  });

  it('shuffle rejects a broken random source instead of silently misbehaving', () => {
    expect(() => shuffle([1, 2, 3], () => 7)).toThrow(RangeError);
  });

  it('shuffle does not modify its input', () => {
    const input = [1, 2, 3, 4, 5];
    shuffle(input, seeded(9));
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });
});

// ======================================================================== opening franchise states
describe('opening franchise states', () => {
  // Independent expectations: official purse (iplt20.com auction overview) + documented roster changes
  // (Marco Jansen retirement: PBKS +₹7 Cr; Shedge ⇄ Brar trade: GT +₹0.30 Cr, PBKS −₹1 Cr).
  const EXPECTED: Record<string, [purseLakh: number, squad: number, overseas: number]> = {
    CSK: [2805, 19, 6],
    DC: [3950, 16, 4],
    GT: [875 + 30, 22, 6],
    KKR: [4165, 17, 5],
    LSG: [4745, 18, 5],
    MI: [3025, 16, 6],
    PBKS: [1860 + 700 - 100, 18, 5],
    RR: [2705, 19, 5],
    RCB: [1415, 20, 7],
    SRH: [4015, 18, 5],
  };

  it('has exactly the ten franchises', () => {
    expect(openingFranchiseStates).toHaveLength(FRANCHISE_COUNT);
    expect(openingFranchiseStates.map((f) => f.code)).toEqual([...FRANCHISE_CODES]);
    expect(new Set(franchises.map((f) => f.code))).toEqual(new Set(FRANCHISE_CODES));
  });

  it.each(Object.entries(EXPECTED))('%s opens with the correct purse, squad and overseas count', (c, [purse, squad, overseas]) => {
    const f = openingFranchiseStates.find((x) => x.code === c)!;
    expect(f.purseLakh).toBe(purse);
    expect(f.squadCount).toBe(squad);
    expect(f.overseasCount).toBe(overseas);
    expect(f.retained).toHaveLength(squad);
    expect(f.retained.filter((r) => r.isOverseas)).toHaveLength(overseas);
    expect(f.name).toBe(franchises.find((x) => x.code === c)!.name);
  });

  it('counts come from the current retained squads (184 listed − 1 retired = 183)', () => {
    expect(openingFranchiseStates.reduce((n, f) => n + f.squadCount, 0)).toBe(183);
    expect(openingFranchiseStates.reduce((n, f) => n + f.squadCount, 0)).toBe(retainedPlayers.length);
    expect(openingFranchiseStates.flatMap((f) => f.retained).some((r) => r.id === 'ret27-pbks-marco-jansen')).toBe(false);
  });

  it('opening slots total 67 (66 announced + 1 freed by the retirement), 26 overseas', () => {
    expect(openingFranchiseStates.reduce((n, f) => n + (MAX_SQUAD - f.squadCount), 0)).toBe(67);
    expect(openingFranchiseStates.reduce((n, f) => n + (MAX_OVERSEAS - f.overseasCount), 0)).toBe(26);
  });

  it('every team starts in a legal state (limits, non-negative purse, minimum-squad reserve)', () => {
    for (const f of openingFranchiseStates) expect(standingProblems(f), f.code).toEqual([]);
  });

  it('no retained player is also in the auction catalogue', () => {
    const auctionIds = new Set(catalogPlayers.map((p) => p.id));
    for (const f of openingFranchiseStates) for (const r of f.retained) expect(auctionIds.has(r.id)).toBe(false);
  });
});

// ======================================================================== dataset version
describe('dataset version', () => {
  it('is deterministic and describes the data', () => {
    expect(DATASET_HASH).toBe(fnv1a32(datasetFingerprintSource()));
    expect(DATASET_VERSION).toMatch(/^ipl2027-282p-183r-[0-9a-f]{8}$/);
  });

  it('is pinned — if this fails the auction data changed; confirm the change is intended, then update the pin', () => {
    expect(DATASET_VERSION).toBe('ipl2027-282p-183r-b2edc114');
  });

  it('the hash reacts to a one-character change', () => {
    const src = datasetFingerprintSource();
    expect(fnv1a32(src.replace('"001-bevon-jacobs",1,', '"001-bevon-jacobs",2,'))).not.toBe(DATASET_HASH);
    expect(fnv1a32('')).toBe('811c9dc5'); // FNV-1a offset basis
    expect(fnv1a32('a')).toBe('e40c292c'); // published FNV-1a 32 test vector
  });
});
