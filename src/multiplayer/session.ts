// Where this device keeps its seat in each room.
//
// Storage choice: localStorage, one record per room (key "ipl27.mp.session.<ROOM ID>").
// - It survives refreshes, closed tabs and browser restarts, which reconnection needs.
// - The project has no server-side session or cookie infrastructure, and the approved Stage 2 contract
//   authenticates with the token in the WebSocket "hello" message, so an HttpOnly cookie would need a backend change.
// - Trade-off: any script running on this origin can read localStorage, so a cross-site-scripting bug could leak a
//   token. Mitigations: tokens are room-specific and only grant that one seat; they never appear in URLs, logs or the
//   UI; React escapes all rendered text; records are re-validated on every read.
//
// The token is only ever removed when the person asks to forget the room, or confirms after the server rejected it —
// never because of a network failure.

import { isRoomId, isSessionToken } from '../../shared/protocol';
import { PARTICIPANTS_PER_ROOM } from '../../shared/rules';

export interface StoredSession {
  roomId: string;
  token: string;
  /** Seat number the server granted. Display hint only: the live seat always comes from the server's welcome. */
  seat: number;
  participantName: string;
  auctionName: string;
  savedAt: number;
}

export type SessionStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const PREFIX = 'ipl27.mp.session.';

function defaultStorage(): SessionStorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // storage disabled (e.g. some private-browsing modes)
  }
}

function isStoredSession(v: unknown): v is StoredSession {
  const s = v as Partial<StoredSession> | null;
  return !!s && isRoomId(s.roomId) && isSessionToken(s.token) && Number.isInteger(s.seat)
    && (s.seat as number) >= 1 && (s.seat as number) <= PARTICIPANTS_PER_ROOM
    && typeof s.participantName === 'string' && typeof s.auctionName === 'string' && typeof s.savedAt === 'number';
}

export class SessionStore {
  private readonly storage: SessionStorageLike | null;

  constructor(storage: SessionStorageLike | null = defaultStorage()) {
    this.storage = storage;
  }

  /** True when the browser lets us persist sessions at all. */
  get available(): boolean {
    return this.storage !== null;
  }

  save(s: StoredSession): boolean {
    if (!this.storage || !isStoredSession(s)) return false;
    try {
      this.storage.setItem(PREFIX + s.roomId, JSON.stringify(s));
      return true;
    } catch {
      return false; // quota exceeded / storage blocked
    }
  }

  load(roomId: string): StoredSession | null {
    if (!this.storage || !isRoomId(roomId)) return null;
    let raw: string | null = null;
    try { raw = this.storage.getItem(PREFIX + roomId); } catch { return null; }
    if (raw === null) return null;
    try {
      const v: unknown = JSON.parse(raw);
      if (isStoredSession(v) && v.roomId === roomId) return v;
    } catch { /* corrupt */ }
    this.forget(roomId); // unreadable or tampered record: drop it rather than send it to the server
    return null;
  }

  forget(roomId: string): void {
    try { this.storage?.removeItem(PREFIX + roomId); } catch { /* ignore */ }
  }

  /** All rooms this device holds a seat in, most recent first. */
  list(): StoredSession[] {
    if (!this.storage) return [];
    const ids: string[] = [];
    try {
      for (let i = 0; i < this.storage.length; i++) {
        const k = this.storage.key(i);
        if (k?.startsWith(PREFIX)) ids.push(k.slice(PREFIX.length));
      }
    } catch { return []; }
    return ids.map((id) => this.load(id)).filter((s): s is StoredSession => s !== null).sort((a, b) => b.savedAt - a.savedAt);
  }
}

/** Minimal in-memory Storage, for tests and for browsers that block localStorage. */
export class MemoryStorage implements SessionStorageLike {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
}
