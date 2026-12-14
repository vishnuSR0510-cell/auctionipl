// LOCAL DEVELOPMENT ONLY: up to nine demo participants that fill a room you host, so the whole multiplayer flow can
// be tried in the real UI without nine other people.
//
// Only the dev panel (DemoParticipantsPanel, loaded behind `import.meta.env.DEV`) and tests import this file, so it
// is not part of a production build. It adds no endpoint and changes no server rule: each demo participant joins
// through the normal join API, gets a normal session token and holds a normal authenticated WebSocket
// (RoomConnection), exactly like a second browser would. The server decides everything, as for anyone else.
//
// Behaviour:
// - Lucky numbers: during selection each demo picks its own seat number (seats 2-10 → 2-10), or the lowest free
//   number if that one is taken. Number 1 is never a demo's first choice, so it stays free for the host.
// - Bidding: OFF until switched on. When on, each demo now and then bids the server's next amount on the current
//   player, up to a personal ceiling chosen per player, and only when the shared rules say its franchise could
//   buy. The server still validates every bid; refusals are simply ignored.
// - Tokens are kept in memory and, so a page refresh can reconnect the demos, in this tab's sessionStorage under a
//   separate development key. They are never written to the host's seat storage, logged or shown.

import { catalogPlayer } from '../../shared/catalog';
import { ErrorCode } from '../../shared/errors';
import type { RoomSnapshot, SeatGrant } from '../../shared/protocol';
import { checkTeamCanBuy } from '../../shared/rules';
import type { RoomApi } from './api';
import { RoomConnection, roomSocketUrl, type ConnectionState } from './connection';
import { SIM_NAMES } from './tenParticipants';

/** Demo names, in join order (the simulator's names after its host). */
export const DEMO_NAMES: readonly string[] = SIM_NAMES.slice(1);

export interface DemoParticipant {
  seat: number;
  name: string;
  state: ConnectionState;
}

export interface DemoStatus {
  roomId: string;
  participants: DemoParticipant[];
  autoBid: boolean;
  busy: boolean;
  /** Latest problem (join refused, etc.), for the panel. */
  error: string | null;
  /** Accepted bids placed by demo participants since the page loaded. */
  bidsPlaced: number;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
interface SavedDemo { seat: number; name: string; token: string }

const storageKey = (roomId: string) => `ipl27.dev.demo.${roomId}`;

/** True on this machine only: localhost / 127.0.0.1 / ::1. The panel is also compiled out of production builds. */
export function isLocalDevHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}

export interface DemoOptions {
  roomId: string;
  api: RoomApi;
  /** Origin for WebSockets (the page origin in the app; the Worker URL in tests). */
  origin: string;
  storage?: Store | null;
  random?: () => number;
  /** How often demo participants consider an action (ms). */
  tickMs?: number;
  /** Chance per tick that an eligible demo bids while auto-bid is on. */
  bidChance?: number;
  /** Gap between demo lucky-number picks, so the lobby visibly fills in (ms). */
  pickGapMs?: number;
}

export class DemoParticipants {
  private readonly opts: Required<Omit<DemoOptions, 'storage'>> & { storage: Store | null };
  private readonly demos: { seat: number; name: string; token: string; conn: RoomConnection; off: () => void }[] = [];
  private readonly listeners = new Set<(s: DemoStatus) => void>();
  private readonly ceilings = new Map<string, number>(); // `${seat}:${playerId}` → highest amount that demo will bid
  private timer: ReturnType<typeof setInterval> | null = null;
  private autoBid = false;
  private busy = false;
  private error: string | null = null;
  private bidsPlaced = 0;
  private picking = false;
  private inFlight = new Set<number>();

  constructor(opts: DemoOptions) {
    this.opts = {
      random: Math.random, tickMs: 900, bidChance: 0.25, pickGapMs: 250, ...opts,
      storage: opts.storage === undefined ? defaultStore() : opts.storage,
    };
  }

  get roomId(): string { return this.opts.roomId; }

  status(): DemoStatus {
    return {
      roomId: this.opts.roomId,
      participants: this.demos.map((d) => ({ seat: d.seat, name: d.name, state: d.conn.getState() })),
      autoBid: this.autoBid, busy: this.busy, error: this.error, bidsPlaced: this.bidsPlaced,
    };
  }

  subscribe(fn: (s: DemoStatus) => void): () => void {
    this.listeners.add(fn);
    fn(this.status());
    return () => this.listeners.delete(fn);
  }

  /** Demo seats saved earlier in this tab for this room (e.g. before a page refresh) that are not connected now. */
  savedCount(): number {
    return this.loadSaved().filter((s) => !this.demos.some((d) => d.seat === s.seat)).length;
  }

  /**
   * Join up to `count` demo participants through the normal join API and connect each one. Stops at the first
   * refusal (room full, lobby closed, rate limit) and reports it; seats already taken stay taken.
   */
  async add(count: number): Promise<void> {
    if (this.busy) return;
    this.setBusy(true);
    this.error = null;
    try {
      const used = new Set(this.demos.map((d) => d.name));
      let added = 0;
      for (const base of DEMO_NAMES) {
        if (added >= count) break;
        if (used.has(base) || used.has(`${base} (demo)`)) continue;
        let grant = await this.opts.api.joinRoom(this.opts.roomId, base);
        let name = base;
        if (!grant.ok && grant.error.code === ErrorCode.NAME_TAKEN) {
          name = `${base} (demo)`; // a real participant already uses this name
          grant = await this.opts.api.joinRoom(this.opts.roomId, name);
        }
        if (!grant.ok) { this.error = grant.error.message; break; }
        this.attach(grant.value, name);
        added++;
      }
      this.save();
    } finally {
      this.setBusy(false);
    }
  }

  /** Reconnect demo seats saved in this tab (after a page refresh). */
  reconnectSaved(): void {
    for (const s of this.loadSaved()) {
      if (!this.demos.some((d) => d.seat === s.seat)) this.attach({ roomId: this.opts.roomId, token: s.token, seat: s.seat }, s.name);
    }
  }

  setAutoBid(on: boolean): void {
    this.autoBid = on;
    this.emit();
  }

  /** Close every demo connection. Their seats stay in the room (as for anyone who closes their browser). */
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const d of this.demos.splice(0)) { d.off(); d.conn.stop(); }
    this.emit();
  }

  // ------------------------------------------------------------------ internals

  private attach(grant: SeatGrant, name: string): void {
    const conn = new RoomConnection({ url: roomSocketUrl(this.opts.origin, this.opts.roomId), token: grant.token });
    const off = conn.subscribe(() => this.emit());
    this.demos.push({ seat: grant.seat, name, token: grant.token, conn, off });
    this.demos.sort((a, b) => a.seat - b.seat);
    conn.start();
    if (!this.timer) this.timer = setInterval(() => void this.tick(), this.opts.tickMs);
  }

  private async tick(): Promise<void> {
    const s = this.latestSnapshot();
    if (!s) return;
    if (s.stage === 'selecting') await this.pickNumbers();
    else if (s.stage === 'auction' && this.autoBid) await this.maybeBid();
  }

  private latestSnapshot(): RoomSnapshot | null {
    let best: RoomSnapshot | null = null;
    for (const d of this.demos) {
      const s = d.conn.getState().snapshot;
      if (s && (!best || s.revision > best.revision)) best = s;
    }
    return best;
  }

  private async pickNumbers(): Promise<void> {
    if (this.picking) return;
    this.picking = true;
    try {
      for (const d of this.demos) {
        const s = d.conn.getState().snapshot;
        if (d.conn.getState().phase !== 'connected' || !s || s.stage !== 'selecting') continue;
        if (s.participants.find((p) => p.seat === d.seat)?.luckyNumber != null) continue;
        const taken = new Set(s.participants.map((p) => p.luckyNumber).filter((n): n is number => n !== null));
        const free = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((n) => !taken.has(n));
        // Never take number 1 while the host (seat 1) still has to pick, unless it is the only number left.
        const hostPicked = s.participants.find((p) => p.seat === 1)?.luckyNumber != null;
        const choices = hostPicked || free.length === 1 ? free : free.filter((n) => n !== 1);
        const pick = choices.includes(d.seat) ? d.seat : choices[0];
        if (pick === undefined) continue;
        await d.conn.request({ type: 'select_number', number: pick }); // a refusal (NUMBER_TAKEN) is retried next tick
        if (this.opts.pickGapMs > 0) await new Promise((r) => setTimeout(r, this.opts.pickGapMs));
      }
    } finally {
      this.picking = false;
    }
  }

  private async maybeBid(): Promise<void> {
    for (const d of this.demos) {
      if (this.inFlight.has(d.seat)) continue;
      const st = d.conn.getState();
      const s = st.snapshot;
      const lot = s?.lot;
      if (st.phase !== 'connected' || !s || !lot || lot.status !== 'open' || lot.endsAt === null) continue;
      const code = s.participants.find((p) => p.seat === d.seat)?.franchise;
      if (!code || lot.highestBidder === code) continue;
      const team = s.franchises.find((f) => f.code === code);
      const overseas = catalogPlayer(lot.playerId)?.isOverseas ?? false;
      if (!team || !checkTeamCanBuy(team, overseas, lot.nextBidLakh).ok) continue;
      const key = `${d.seat}:${lot.playerId}`;
      if (!this.ceilings.has(key)) {
        // Some demos sit a player out; the others stop somewhere between the base price and 3× it.
        this.ceilings.set(key, this.opts.random() < 0.35 ? 0 : Math.round(lot.basePriceLakh * (1 + 2 * this.opts.random())));
      }
      if (lot.nextBidLakh > this.ceilings.get(key)! || this.opts.random() >= this.opts.bidChance) continue;
      this.inFlight.add(d.seat);
      const r = await d.conn.request({ type: 'bid', playerId: lot.playerId, amountLakh: lot.nextBidLakh });
      this.inFlight.delete(d.seat);
      if (r.ok) { this.bidsPlaced++; this.emit(); }
      return; // at most one demo bid per tick, so a person can still get a word in
    }
  }

  private setBusy(b: boolean): void { this.busy = b; this.emit(); }

  private emit(): void {
    const s = this.status();
    for (const fn of this.listeners) fn(s);
  }

  private loadSaved(): SavedDemo[] {
    try {
      const raw = this.opts.storage?.getItem(storageKey(this.opts.roomId));
      const v = raw ? (JSON.parse(raw) as unknown) : [];
      return Array.isArray(v) ? v.filter((x): x is SavedDemo => typeof x?.seat === 'number' && typeof x?.name === 'string' && typeof x?.token === 'string') : [];
    } catch {
      return [];
    }
  }

  private save(): void {
    const known = new Map(this.loadSaved().map((s) => [s.seat, s]));
    for (const d of this.demos) known.set(d.seat, { seat: d.seat, name: d.name, token: d.token });
    try { this.opts.storage?.setItem(storageKey(this.opts.roomId), JSON.stringify([...known.values()])); } catch { /* storage full or blocked */ }
  }
}

function defaultStore(): Store | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
}

// One controller per room for the life of the page, so the demos stay connected while the host moves between
// the lobby, the auction and the results screens.
const registry = new Map<string, DemoParticipants>();

export function demoParticipantsFor(opts: DemoOptions): DemoParticipants {
  let d = registry.get(opts.roomId);
  if (!d) { d = new DemoParticipants(opts); registry.set(opts.roomId, d); }
  return d;
}

/** Existing controller for a room, if demos were added in this page. */
export const existingDemoParticipants = (roomId: string): DemoParticipants | undefined => registry.get(roomId);
