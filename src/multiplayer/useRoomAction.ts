import { useCallback, useEffect, useState } from 'react';
import type { ClientMessage } from '../../shared/protocol';
import type { RoomConnection } from './connection';

/**
 * Sends one action at a time over the room connection and tracks which one is waiting for the server.
 * The result shown is the server's: an ack, or the error message it returned.
 */
export function useRoomAction(connection: RoomConnection | null) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (key: string, message: Exclude<ClientMessage, { type: 'hello' }>): Promise<boolean> => {
    if (!connection) return false;
    setPending(key);
    setError(null);
    const r = await connection.request(message);
    setPending((p) => (p === key ? null : p));
    if (!r.ok) setError(r.error.message);
    return r.ok;
  }, [connection]);

  const clearError = useCallback(() => setError(null), []);
  return { pending, error, run, clearError };
}

/** Current time, refreshed every `intervalMs` while `active` (for countdowns; keeps Date.now() out of render). */
export function useNow(active: boolean, intervalMs = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [active, intervalMs]);
  return now;
}
