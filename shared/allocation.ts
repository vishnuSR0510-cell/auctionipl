// Lucky-number franchise allocation. Pure: the server passes cryptoRandomInt, tests pass a seeded generator.
//
// Once all ten lucky numbers are taken, the ten franchises are shuffled once and laid against the numbers
// 1–10: the participant who holds number n receives allocation[n - 1]. The client never sends a franchise.

import { FRANCHISE_CODES, shuffle, type FranchiseCode, type RandomInt } from './catalog';
import { FRANCHISE_COUNT, PARTICIPANTS_PER_ROOM } from './rules';

/** allocation[n - 1] is the franchise behind lucky number n. */
export type Allocation = readonly FranchiseCode[];

export function allocateFranchises(randomInt: RandomInt): FranchiseCode[] {
  return shuffle(FRANCHISE_CODES, randomInt);
}

/** Problems with an allocation; empty means it is a valid one-to-one assignment of all ten franchises. */
export function allocationProblems(allocation: readonly unknown[]): string[] {
  const p: string[] = [];
  if (allocation.length !== FRANCHISE_COUNT || FRANCHISE_COUNT !== PARTICIPANTS_PER_ROOM) p.push(`expected ${FRANCHISE_COUNT} franchises, got ${allocation.length}`);
  const known = new Set<unknown>(FRANCHISE_CODES);
  const seen = new Set<unknown>();
  for (const code of allocation) {
    if (!known.has(code)) p.push(`unknown franchise ${String(code)}`);
    if (seen.has(code)) p.push(`franchise ${String(code)} allocated twice`);
    seen.add(code);
  }
  return p;
}

/** Franchise behind a lucky number (1–10), or null. */
export function franchiseForNumber(allocation: Allocation | null, luckyNumber: number | null): FranchiseCode | null {
  if (!allocation || luckyNumber === null || !Number.isInteger(luckyNumber)) return null;
  return allocation[luckyNumber - 1] ?? null;
}
