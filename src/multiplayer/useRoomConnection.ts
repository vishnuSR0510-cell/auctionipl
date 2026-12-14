import { useEffect, useState } from 'react';
import { RoomConnection, roomSocketUrl, type ConnectionState } from './connection';

const IDLE: ConnectionState = {
  phase: 'idle', snapshot: null, seat: null, isOriginalHost: false, attempt: 0, retryAt: null, endReason: null, lastError: null, clockOffsetMs: 0,
};

export interface UseRoomConnectionOptions {
  /** Origin of the Worker; defaults to the page origin (the Vite dev proxy forwards /api). */
  origin?: string;
}

/**
 * Owns one RoomConnection for (roomId, token) while the component is mounted.
 * - start() is deferred by a tick and cancelled on cleanup, so React StrictMode's mount→unmount→mount in
 *   development does not open (and immediately kill) a throwaway socket.
 * - Unmount stops the connection: socket closed, timers and listeners removed, no reconnect.
 * - Coming back online retries immediately instead of waiting for the backoff timer.
 */
export function useRoomConnection(roomId: string | null, token: string | null, opts: UseRoomConnectionOptions = {}) {
  const [connection, setConnection] = useState<RoomConnection | null>(null);
  const [state, setState] = useState<ConnectionState>(IDLE);
  const origin = opts.origin ?? (typeof location !== 'undefined' ? location.origin : 'http://localhost');

  useEffect(() => {
    if (!roomId || !token) return;
    const conn = new RoomConnection({ url: roomSocketUrl(origin, roomId), token });
    const unsubscribe = conn.subscribe(setState);
    setConnection(conn);
    setState(conn.getState());
    const startTimer = setTimeout(() => conn.start(), 0);
    const online = () => conn.retryNow();
    window.addEventListener('online', online);
    return () => {
      clearTimeout(startTimer);
      window.removeEventListener('online', online);
      unsubscribe();
      conn.stop();
      setConnection((c) => (c === conn ? null : c));
    };
  }, [roomId, token, origin]);

  return { state, connection };
}
