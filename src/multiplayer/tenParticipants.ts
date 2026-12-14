// Development-only check that one room works with 10 real participants, using the same client code as the app
// (RoomApi + RoomConnection) against a running Worker. Imported by the automated test and by the manual harness
// in tools/sim; nothing in the app imports it, so it is never part of the site bundle.
//
// It uses only the public API, exactly like 10 browsers would: no backdoor, no weakened authentication.

import { ErrorCode } from '../../shared/errors';
import type { SeatGrant } from '../../shared/protocol';
import { RoomApi } from './api';
import { RoomConnection, roomSocketUrl, type ConnectionState } from './connection';

export const SIM_NAMES = ['Aarav', 'Diya', 'Kabir', 'Meera', 'Rohan', 'Sana', 'Vikram', 'Anaya', 'Ishaan', 'Zoya'] as const;

export interface CheckResult { name: string; ok: boolean; detail: string }

export interface TenParticipantReport {
  roomId: string;
  checks: CheckResult[];
  ok: boolean;
  /** Open connections, so a caller can keep them alive (manual mode) or stop them. */
  connections: RoomConnection[];
  grants: SeatGrant[];
}

export function waitFor(c: RoomConnection, pred: (s: ConnectionState) => boolean, timeoutMs: number): Promise<ConnectionState> {
  return new Promise((resolve, reject) => {
    if (pred(c.getState())) return resolve(c.getState());
    const t = setTimeout(() => { off(); reject(new Error(`timed out in phase ${c.getState().phase}`)); }, timeoutMs);
    const off = c.subscribe((s) => { if (pred(s)) { clearTimeout(t); off(); resolve(s); } });
  });
}

/**
 * Fill a room with participants and run the lobby checks.
 * - With no `roomId`, creates a room (seat 1 = SIM_NAMES[0]) and joins the other nine.
 * - With `roomId`, joins participants into an existing room (e.g. one you created in the browser) until it is full;
 *   in that case the start-selection check is skipped, because the host is you.
 */
export async function runTenParticipants(opts: { origin: string; roomId?: string; startSelection?: boolean; timeoutMs?: number; log?: (m: string) => void }): Promise<TenParticipantReport> {
  const log = opts.log ?? (() => {});
  const timeout = opts.timeoutMs ?? 15_000;
  const api = new RoomApi({ baseUrl: opts.origin });
  const checks: CheckResult[] = [];
  const check = (name: string, ok: boolean, detail = '') => { checks.push({ name, ok, detail }); log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`); };

  // ---- seats
  const grants: SeatGrant[] = [];
  let roomId = opts.roomId ?? '';
  if (!roomId) {
    const created = await api.createRoom({ auctionName: 'Local 10-player test', participantName: SIM_NAMES[0] });
    if (!created.ok) throw new Error(`create failed: ${created.error.message}`);
    roomId = created.value.roomId;
    grants.push(created.value);
    log(`Created room ${roomId} (seat 1: ${SIM_NAMES[0]})`);
  }
  const summary = await api.getRoom(roomId);
  if (!summary.ok) throw new Error(`room ${roomId}: ${summary.error.message}`);
  const toJoin = summary.value.capacity - summary.value.seatsTaken;
  let n = 0;
  for (const name of SIM_NAMES) {
    if (n >= toJoin) break;
    if (grants.some((g) => g.seat === 1) && name === SIM_NAMES[0]) continue;
    const j = await api.joinRoom(roomId, opts.roomId ? `${name} (test)` : name);
    if (!j.ok) throw new Error(`join as ${name} failed: ${j.error.message}`);
    grants.push(j.value);
    n++;
    log(`Joined seat ${j.value.seat}: ${name}`);
  }

  const eleventh = await api.joinRoom(roomId, 'Eleventh Person');
  check('11th participant is rejected', !eleventh.ok && eleventh.error.code === ErrorCode.ROOM_FULL, eleventh.ok ? 'was accepted!' : eleventh.error.code);

  // ---- ten (or as many as we hold) independent WebSocket connections
  const connections = grants.map((g) => new RoomConnection({ url: roomSocketUrl(opts.origin, roomId), token: g.token }));
  connections.forEach((c) => c.start());
  const states = await Promise.all(connections.map((c) => waitFor(c, (s) => s.phase === 'connected', timeout)));
  check(`${connections.length} WebSocket connections authenticated`, states.every((s) => s.phase === 'connected'));
  check('each connection got its own seat', new Set(states.map((s) => s.seat)).size === connections.length,
    states.map((s) => s.seat).join(','));

  const last = connections[connections.length - 1];
  const full = await waitFor(last, (s) => (s.snapshot?.participants.length ?? 0) === 10 && s.snapshot!.participants.filter((p) => p.connected).length >= connections.length, timeout);
  const snap = full.snapshot!;
  check('all ten seats appear', snap.participants.map((p) => p.seat).join(',') === '1,2,3,4,5,6,7,8,9,10');
  check('participant count is 10/10', snap.participants.length === 10 && snap.capacity === 10);
  check('original host is seat 1 and holds host control', snap.originalHostSeat === 1 && snap.participants[0].isOriginalHost && (opts.roomId ? true : snap.hostSeat === 1));

  // ---- host-only start
  const nonHosts = connections.filter((c) => c.getState().seat !== 1);
  const rejections = await Promise.all(nonHosts.map((c) => c.request({ type: 'start_selection' })));
  check(`${nonHosts.length} non-host participants cannot start selection`,
    rejections.every((r) => !r.ok && r.error.code === ErrorCode.NOT_ORIGINAL_HOST),
    rejections.map((r) => (r.ok ? 'ACCEPTED' : r.error.code)).filter((c, i, a) => a.indexOf(c) === i).join(','));

  const hostConn = connections.find((c) => c.getState().seat === 1);
  if (hostConn && opts.startSelection !== false) {
    const r = await hostConn.request({ type: 'start_selection' });
    check('original host can start selection', r.ok, r.ok ? '' : r.error.message);
    if (r.ok) {
      const after = await Promise.all(connections.map((c) => waitFor(c, (s) => s.snapshot?.stage === 'selecting', timeout)));
      check('every participant sees the room move to selection', after.length === connections.length);
    }
  } else if (!hostConn) {
    log('INFO  host is not simulated (you are the host) — start selection from the browser');
  }

  return { roomId, checks, ok: checks.every((c) => c.ok), connections, grants };
}
