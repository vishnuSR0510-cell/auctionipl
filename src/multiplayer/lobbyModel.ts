// Pure view model for the waiting lobby, derived only from the server snapshot and the server-confirmed seat.
// The start button's state is a convenience for the person; the server re-checks every request.

import type { ParticipantView, RoomSnapshot } from '../../shared/protocol';
import type { ConnectionPhase } from './connection';

export type SeatStatus = 'empty' | 'connected' | 'disconnected';

export interface SeatCard {
  seat: number;
  participant: ParticipantView | null;
  status: SeatStatus;
  isMe: boolean;
  isOriginalHost: boolean;
  /** Holds host control temporarily because the original host is away. */
  isTemporaryHost: boolean;
}

/** Exactly `capacity` cards (10), seat 1 first, empty seats included. */
export function seatCards(snapshot: RoomSnapshot, mySeat: number | null): SeatCard[] {
  const bySeat = new Map(snapshot.participants.map((p) => [p.seat, p]));
  return Array.from({ length: snapshot.capacity }, (_, i) => {
    const seat = i + 1;
    const p = bySeat.get(seat) ?? null;
    return {
      seat,
      participant: p,
      status: !p ? 'empty' : p.connected ? 'connected' : 'disconnected',
      isMe: p !== null && seat === mySeat,
      isOriginalHost: p !== null && p.isOriginalHost,
      isTemporaryHost: p !== null && p.isHost && !p.isOriginalHost,
    };
  });
}

export interface LobbyCounts {
  joined: number;
  capacity: number;
  connected: number;
  remaining: number;
  percent: number;
}

export function lobbyCounts(snapshot: RoomSnapshot): LobbyCounts {
  const joined = snapshot.participants.length;
  const capacity = snapshot.capacity;
  return {
    joined,
    capacity,
    connected: snapshot.participants.filter((p) => p.connected).length,
    remaining: Math.max(0, capacity - joined),
    percent: capacity > 0 ? Math.round((joined / capacity) * 100) : 0,
  };
}

export interface StartControl {
  /** Shown only to the original host (as confirmed by the server). */
  visible: boolean;
  enabled: boolean;
  /** Why the button is disabled; null when enabled or hidden. */
  reason: string | null;
}

export function startControl(snapshot: RoomSnapshot | null, mySeat: number | null, phase: ConnectionPhase, pending: boolean): StartControl {
  if (!snapshot || mySeat === null) return { visible: false, enabled: false, reason: null };
  const me = snapshot.participants.find((p) => p.seat === mySeat);
  if (!me || !me.isOriginalHost || mySeat !== snapshot.originalHostSeat) return { visible: false, enabled: false, reason: null };
  const disabled = (reason: string): StartControl => ({ visible: true, enabled: false, reason });
  if (snapshot.stage !== 'waiting') return disabled('Number selection has already started.');
  if (phase !== 'connected') return disabled('Reconnecting to the auction server…');
  const { joined, capacity, remaining } = lobbyCounts(snapshot);
  if (joined < capacity) return disabled(`Waiting for ${remaining} more participant${remaining === 1 ? '' : 's'} (${joined}/${capacity} joined).`);
  if (pending) return disabled('Starting number selection…');
  return { visible: true, enabled: true, reason: null };
}

/** Short label + tone for the connection badge. */
export function connectionLabel(phase: ConnectionPhase): { label: string; tone: 'ok' | 'wait' | 'bad' } {
  switch (phase) {
    case 'connected': return { label: 'Connected', tone: 'ok' };
    case 'idle':
    case 'connecting': return { label: 'Connecting…', tone: 'wait' };
    case 'reconnecting': return { label: 'Disconnected — reconnecting', tone: 'bad' };
    case 'ended':
    case 'stopped': return { label: 'Disconnected', tone: 'bad' };
  }
}

/** Invitation link for HashRouter: <page origin + path>#/multiplayer/join/<ROOM ID>. Carries no token. */
export function invitationLink(pageHref: string, roomId: string): string {
  const u = new URL(pageHref);
  u.hash = `/multiplayer/join/${roomId}`;
  u.search = '';
  return u.toString();
}
