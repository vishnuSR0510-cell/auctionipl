import type { Player } from '../types';

export function countBy<T extends string | number>(list: Player[], key: (p: Player) => T | null): { key: T; count: number }[] {
  const m = new Map<T, number>();
  for (const p of list) {
    const k = key(p);
    if (k === null) continue;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([key, count]) => ({ key, count }));
}

export const uniqueSorted = <T extends string | number>(arr: T[]) =>
  [...new Set(arr)].sort((a, b) => (typeof a === 'number' ? (a as number) - (b as number) : String(a).localeCompare(String(b))));
