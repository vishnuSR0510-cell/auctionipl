// Server policies that are plain data or pure functions, kept out of room.ts so tests can import them
// without the Workers runtime: room retention, per-socket rate limit and the test-only clock settings.

import { DEFAULT_TIMING } from './auctionState';
import type { AuctionTiming, StoredRoom } from './roomState';

const DAY_MS = 24 * 60 * 60 * 1000;
/**
 * Abandoned rooms are deleted after this long without activity (joins, picks, bids, connections), and only while
 * nobody is connected. Pre-auction rooms go after 7 days, a stalled auction after 30, a finished one 90 days after it
 * finished. Active rooms are never removed: any activity moves the date forward.
 */
export const ROOM_TTL_MS = { preAuction: 7 * DAY_MS, auction: 30 * DAY_MS, completed: 90 * DAY_MS } as const;

/**
 * Messages one socket may send per window before they are refused with RATE_LIMITED: 12 a second on average,
 * well above a person bidding or a host moving through players, far below a flood.
 */
export const RATE_LIMIT = { windowMs: 10_000, maxMessages: 120 } as const;

/** When an untouched room may be deleted (see ROOM_TTL_MS). */
export function expiryAt(room: StoredRoom): number {
  if (room.stage === 'completed') return (room.completedAt ?? room.lastActivityAt) + ROOM_TTL_MS.completed;
  return room.lastActivityAt + (room.stage === 'auction' ? ROOM_TTL_MS.auction : ROOM_TTL_MS.preAuction);
}

/**
 * Auction clock settings. Production always uses the rules (20 s lots). The DEV_* variables exist only so automated
 * tests and the local simulation can run a whole auction quickly; wrangler.jsonc does not define them, and values
 * outside the allowed ranges are ignored.
 */
export function timingFromEnv(env: unknown): AuctionTiming {
  const e = (env ?? {}) as Record<string, unknown>;
  const ms = (v: unknown, min: number, max: number): number | null => {
    if (typeof v !== 'string' || !/^\d{1,6}$/.test(v)) return null;
    const n = Number(v);
    return n >= min && n <= max ? n : null;
  };
  return {
    lotMs: ms(e.DEV_LOT_TIMER_MS, 200, DEFAULT_TIMING.lotMs) ?? DEFAULT_TIMING.lotMs,
    pauseMs: ms(e.DEV_RESULT_PAUSE_MS, 0, DEFAULT_TIMING.pauseMs) ?? DEFAULT_TIMING.pauseMs,
    resumeGraceMs: ms(e.DEV_RESUME_GRACE_MS, 0, DEFAULT_TIMING.resumeGraceMs) ?? DEFAULT_TIMING.resumeGraceMs,
  };
}
