/**
 * Browser-only persistence for the Dream XI builder (localStorage; no backend, no login).
 * Everything read back is re-validated, so stale or hand-edited storage can never inject unknown players.
 */
import { useCallback, useEffect, useState } from 'react';
import type { FranchiseCode } from '../types';
import { players } from '../data/players';
import {
  emptyLineup, fixLeaders, isFranchiseCode, sanitizeLineupCore, FRANCHISE_CODES,
  type Lineup, type SavedLineup,
} from './dreamXi';

export const KEYS = {
  drafts: 'ipl27.dreamxi.drafts',
  saved: 'ipl27.dreamxi.saved',
  watchlist: 'ipl27.dreamxi.watchlist',
  team: 'ipl27.dreamxi.team',
} as const;

function readJSON(key: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null'); } catch { return null; }
}

/** useState mirrored to localStorage, with a sanitizer applied on load. */
function useLocalJSON<T>(key: string, sanitize: (raw: unknown) => T) {
  const [value, setValue] = useState<T>(() => sanitize(readJSON(key)));
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full / private mode */ }
  }, [key, value]);
  return [value, setValue] as const;
}

const isoOr = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : fallback);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/* ---------- working drafts: one per franchise ---------- */

export type Drafts = Record<FranchiseCode, Lineup>;

function sanitizeDrafts(raw: unknown): Drafts {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(FRANCHISE_CODES.map((code) => {
    const d = r[code] as { savedId?: unknown } | undefined;
    return [code, { ...emptyLineup(code), ...sanitizeLineupCore(d, code), savedId: typeof d?.savedId === 'string' ? d.savedId : null }];
  })) as Drafts;
}

export function useDrafts() {
  const [drafts, setDrafts] = useLocalJSON(KEYS.drafts, sanitizeDrafts);
  const update = useCallback((code: FranchiseCode, fn: (l: Lineup) => Lineup) =>
    setDrafts((d) => ({ ...d, [code]: fixLeaders(fn(d[code])) })), [setDrafts]);
  return { drafts, update };
}

/* ---------- saved XIs ---------- */

function sanitizeSaved(raw: unknown): SavedLineup[] {
  if (!Array.isArray(raw)) return [];
  const now = new Date().toISOString();
  const ids = new Set<string>();
  return raw.flatMap((x): SavedLineup[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    if (typeof o.id !== 'string' || ids.has(o.id) || !isFranchiseCode(o.franchise)) return [];
    ids.add(o.id);
    const created = isoOr(o.createdAt, now);
    return [{ id: o.id, name: str(o.name, 80) || 'Untitled XI', franchise: o.franchise, ...sanitizeLineupCore(o, o.franchise), createdAt: created, updatedAt: isoOr(o.updatedAt, created) }];
  });
}

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `xi-${Date.now()}-${Math.random().toString(36).slice(2)}`);

export function useSavedLineups() {
  const [saved, setSaved] = useLocalJSON(KEYS.saved, sanitizeSaved);
  /** Creates a new saved XI, or updates `id` when given. Returns the saved id. */
  const save = useCallback((l: Lineup, name: string, id?: string | null): string => {
    const now = new Date().toISOString();
    const finalId = id ?? newId();
    setSaved((list) => {
      const prev = id ? list.find((s) => s.id === id) : undefined;
      const rec: SavedLineup = { id: finalId, name: name.trim().slice(0, 80) || 'Untitled XI', franchise: l.franchise, slots: l.slots, impact: l.impact, captain: l.captain, viceCaptain: l.viceCaptain, createdAt: prev?.createdAt ?? now, updatedAt: now };
      return prev ? list.map((s) => (s.id === finalId ? rec : s)) : [rec, ...list];
    });
    return finalId;
  }, [setSaved]);
  const remove = useCallback((id: string) => setSaved((list) => list.filter((s) => s.id !== id)), [setSaved]);
  const rename = useCallback((id: string, name: string) => setSaved((list) => list.map((s) => (s.id === id ? { ...s, name: name.trim().slice(0, 80) || s.name, updatedAt: new Date().toISOString() } : s))), [setSaved]);
  return { saved, save, remove, rename };
}

/* ---------- watchlist (auction players only) ---------- */

export interface WatchItem { id: string; note: string; suits: FranchiseCode | null; addedAt: string; updatedAt: string }
const auctionIds = new Set(players.map((p) => p.id));

function sanitizeWatch(raw: unknown): WatchItem[] {
  if (!Array.isArray(raw)) return [];
  const now = new Date().toISOString();
  const seen = new Set<string>();
  return raw.flatMap((x): WatchItem[] => {
    if (!x || typeof x !== 'object') return [];
    const o = x as Record<string, unknown>;
    if (typeof o.id !== 'string' || !auctionIds.has(o.id) || seen.has(o.id)) return [];
    seen.add(o.id);
    const added = isoOr(o.addedAt, now);
    return [{ id: o.id, note: str(o.note, 1000), suits: isFranchiseCode(o.suits) ? o.suits : null, addedAt: added, updatedAt: isoOr(o.updatedAt, added) }];
  });
}

export function useWatchlist() {
  const [items, setItems] = useLocalJSON(KEYS.watchlist, sanitizeWatch);
  const has = useCallback((id: string) => items.some((w) => w.id === id), [items]);
  const toggle = useCallback((id: string, suits: FranchiseCode | null = null) => setItems((l) => {
    if (l.some((w) => w.id === id)) return l.filter((w) => w.id !== id);
    if (!auctionIds.has(id)) return l;
    const now = new Date().toISOString();
    return [{ id, note: '', suits, addedAt: now, updatedAt: now }, ...l];
  }), [setItems]);
  const patch = useCallback((id: string, p: Partial<Pick<WatchItem, 'note' | 'suits'>>) =>
    setItems((l) => l.map((w) => (w.id === id ? { ...w, ...p, note: (p.note ?? w.note).slice(0, 1000), updatedAt: new Date().toISOString() } : w))), [setItems]);
  const remove = useCallback((id: string) => setItems((l) => l.filter((w) => w.id !== id)), [setItems]);
  return { items, has, toggle, patch, remove };
}

/* ---------- last chosen franchise ---------- */
export function readLastTeam(): FranchiseCode {
  try { const v = localStorage.getItem(KEYS.team); return isFranchiseCode(v) ? v : 'CSK'; } catch { return 'CSK'; }
}
export function writeLastTeam(code: FranchiseCode) {
  try { localStorage.setItem(KEYS.team, code); } catch { /* ignore */ }
}
