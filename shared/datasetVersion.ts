// Dataset version: a fingerprint of everything the auction depends on (players, sets, base prices,
// overseas flags, retained squads, opening purses). A room stores the version it was created with;
// if the deployed data changes, the server can refuse to resume a room built on different data.
//
// The fingerprint is computed from the data at load time, so it can never drift from the data.
// The test suite pins the expected value: if the data changes on purpose, update the pinned value there.

import { catalogPlayers, catalogSets, openingFranchiseStates } from './catalog';

export const DATASET_SEASON = 2027;

/** FNV-1a 32-bit over UTF-16 code units. Not cryptographic: it detects change, it does not protect against tampering. */
export function fnv1a32(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Canonical text of the auction-relevant data. Field order is fixed by these literals, not by the source objects. */
export function datasetFingerprintSource(): string {
  return JSON.stringify({
    players: catalogPlayers.map((p) => [p.id, p.sr, p.name, p.country, p.isOverseas, p.specialism, p.setCode, p.setNo, p.basePriceLakh]),
    sets: catalogSets.map((s) => [s.code, s.setNo, s.playerIds]),
    franchises: openingFranchiseStates.map((f) => [
      f.code, f.purseLakh, f.squadCount, f.overseasCount,
      f.retained.map((r) => [r.id, r.name, r.isOverseas, r.salaryLakh]),
    ]),
  });
}

export const DATASET_HASH = fnv1a32(datasetFingerprintSource());

/** e.g. "ipl2027-282p-184r-1a2b3c4d" */
export const DATASET_VERSION = `ipl${DATASET_SEASON}-${catalogPlayers.length}p-${openingFranchiseStates.reduce((n, f) => n + f.retained.length, 0)}r-${DATASET_HASH}`;
