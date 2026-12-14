// LOCAL DEVELOPMENT ONLY. Lobby.tsx loads this lazily behind `import.meta.env.DEV`, so `npm run build` leaves it
// (and src/multiplayer/demoParticipants.ts) out of the production bundle. It also renders nothing unless the page is
// served from this machine (localhost) and the viewer is the room's original host.
import { useEffect, useState } from 'react';
import { Bot, Loader2, PlugZap, Power, UserPlus } from 'lucide-react';
import type { RoomSnapshot } from '../../../shared/protocol';
import { demoParticipantsFor, isLocalDevHost, type DemoStatus } from '../../multiplayer/demoParticipants';
import { useMultiplayer } from './services';

export interface DemoParticipantsPanelProps {
  roomId: string;
  snapshot: RoomSnapshot | null;
  /** The viewer's own seat (from the server's welcome). */
  seat: number | null;
}

export default function DemoParticipantsPanel({ roomId, snapshot, seat }: DemoParticipantsPanelProps) {
  const { api, origin } = useMultiplayer();
  const local = typeof location !== 'undefined' && isLocalDevHost(location.hostname);
  // One controller per room for the life of the page (no connections are opened until you add or reconnect).
  const [demo] = useState(() => demoParticipantsFor({ roomId, api, origin: origin ?? (typeof location !== 'undefined' ? location.origin : 'http://localhost') }));
  const [status, setStatus] = useState<DemoStatus>(() => demo.status());
  useEffect(() => demo.subscribe(setStatus), [demo]);

  if (!local || !snapshot || seat === null || seat !== snapshot.originalHostSeat) return null;

  const free = snapshot.capacity - snapshot.participants.length;
  const saved = demo.savedCount();
  const connected = status.participants.filter((p) => p.state.phase === 'connected').length;
  const hasDemos = status.participants.length > 0;
  if (snapshot.stage !== 'waiting' && !hasDemos && saved === 0) return null;
  const toAdd = Math.min(free, 9);

  return (
    <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-5" aria-label="Demo participants (development only)" data-testid="demo-panel">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
            <Bot className="h-5 w-5 text-sky-500" aria-hidden />Demo participants
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">Local dev only</span>
          </h2>
          <p className="mt-1 text-[13px] text-slate-500">
            Real seats that join through the room API with their own connections. They pick lucky numbers 2–10 by
            themselves; they only bid when you switch bidding on. The server checks everything they do.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {snapshot.stage === 'waiting' && toAdd > 0 && (
            <button type="button" className="btn-secondary" disabled={status.busy} onClick={() => void demo.add(toAdd)} data-testid="add-demo-participants">
              {status.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
              Add {toAdd} Demo Participant{toAdd === 1 ? '' : 's'}
            </button>
          )}
          {saved > 0 && (
            <button type="button" className="btn-secondary" onClick={() => demo.reconnectSaved()} data-testid="reconnect-demo-participants">
              <PlugZap className="h-4 w-4" aria-hidden />Reconnect {saved} demo participant{saved === 1 ? '' : 's'}
            </button>
          )}
          {hasDemos && (
            <button type="button" className="btn-ghost" onClick={() => demo.stop()} data-testid="stop-demo-participants">
              <Power className="h-4 w-4" aria-hidden />Disconnect demos
            </button>
          )}
        </div>
      </div>

      {hasDemos && (
        <div className="mt-4 space-y-3">
          <p className="text-[13px] text-slate-600" data-testid="demo-status">{connected} of {status.participants.length} demo participants connected</p>
          <ul className="flex flex-wrap gap-1.5">
            {status.participants.map((p) => (
              <li key={p.seat} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1 text-[12.5px] text-slate-700">
                <span className={`h-2 w-2 rounded-full ${p.state.phase === 'connected' ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-hidden />
                Seat {p.seat} · {p.name}
              </li>
            ))}
          </ul>
          {(snapshot.stage === 'auction' || snapshot.stage === 'allocated') && (
            <label className="flex items-center gap-2 text-[13.5px] font-semibold text-slate-700">
              <input type="checkbox" checked={status.autoBid} onChange={(e) => demo.setAutoBid(e.target.checked)} data-testid="demo-auto-bid" />
              Demo participants bid automatically
              <span className="font-normal text-slate-500" data-testid="demo-bid-count">({status.bidsPlaced} accepted so far)</span>
            </label>
          )}
        </div>
      )}
      {status.error && <p className="mt-3 text-[13px] text-red-600" data-testid="demo-error">{status.error}</p>}
    </section>
  );
}
