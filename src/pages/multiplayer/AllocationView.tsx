// Stage 4: the franchise behind each lucky number, revealed one by one, then the final allocation.
// The allocation itself came from the server; the reveal is only a presentation of it.
import { useEffect, useState } from 'react';
import { FastForward, Gavel, Loader2, Sparkles } from 'lucide-react';
import type { RoomSnapshot } from '../../../shared/protocol';
import TeamLogo from '../../components/TeamLogo';
import type { ConnectionPhase } from '../../multiplayer/connection';
import { allocationRows, continueControl, franchiseName, me } from '../../multiplayer/roomModel';
import type { RoomAction } from './RoomStage';
import { Card } from './ui';

const STEP_MS = 650;
/** Rooms allocated longer ago than this (e.g. someone refreshing later) show the allocation straight away. */
const REPLAY_WINDOW_MS = 15_000;

const prefersReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export default function AllocationView({ snapshot: s, seat, phase, action }: { snapshot: RoomSnapshot; seat: number | null; phase: ConnectionPhase; action: RoomAction }) {
  const rows = allocationRows(s);
  const self = me(s, seat);
  const fresh = s.allocatedAt !== null && s.serverNow - s.allocatedAt < REPLAY_WINDOW_MS;
  const [revealed, setRevealed] = useState(() => (fresh && !prefersReducedMotion() ? 0 : rows.length));
  const done = revealed >= rows.length;
  const control = continueControl(s, seat, phase, action.pending === 'start-auction');

  useEffect(() => {
    if (done) return;
    const t = setInterval(() => setRevealed((n) => Math.min(rows.length, n + 1)), STEP_MS);
    return () => clearInterval(t);
  }, [done, rows.length]);

  const mine = self?.franchise ?? null;

  return (
    <div className="space-y-6">
      <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-bold text-slate-900"><Sparkles className="h-5 w-5 text-blue-600" aria-hidden />Franchise allocation</h2>
          <p className="mt-1 text-[13.5px] text-slate-500">The ten franchises were shuffled once by the server and matched to the lucky numbers. Everyone sees the same result.</p>
        </div>
        {!done && <button type="button" className="btn-ghost" onClick={() => setRevealed(rows.length)} data-testid="skip-reveal"><FastForward className="h-4 w-4" aria-hidden />Show all</button>}
      </Card>

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="allocation">
        {rows.map((r, i) => {
          const shown = i < revealed;
          const isMine = r.participant?.seat === seat;
          return (
            <li key={r.number} data-testid={`allocation-${r.number}`} data-revealed={shown}
              className={`glass flex min-h-[168px] flex-col items-center justify-between rounded-2xl p-4 text-center transition-all duration-500 ${shown ? 'opacity-100' : 'opacity-70'} ${isMine && shown ? 'ring-2 ring-blue-500' : ''}`}>
              <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-display text-[13px] font-bold text-slate-700">Number {r.number}</span>
              {shown ? (
                <>
                  <TeamLogo code={r.franchise} className="h-14 w-14" />
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-bold text-slate-900" data-testid={`allocation-${r.number}-franchise`}>{franchiseName(r.franchise)}</div>
                    <div className="truncate text-[12.5px] text-slate-500" data-testid={`allocation-${r.number}-owner`}>{r.participant?.name ?? '—'}{isMine ? ' (you)' : ''}</div>
                  </div>
                </>
              ) : (
                <>
                  <span className="grid h-14 w-14 place-items-center rounded-full bg-slate-100 font-display text-2xl font-extrabold text-slate-300" aria-hidden>?</span>
                  <div className="text-[12.5px] text-slate-400">{r.participant?.name ?? '—'}</div>
                </>
              )}
            </li>
          );
        })}
      </ul>

      {done && mine && (
        <Card className="flex items-center gap-4" >
          <TeamLogo code={mine} className="h-16 w-16" />
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-blue-600">Your franchise</div>
            <div className="font-display text-2xl font-extrabold text-slate-900" data-testid="my-franchise">{franchiseName(mine)}</div>
            <div className="text-[13px] text-slate-500">From lucky number {self?.luckyNumber}. This is fixed for the rest of the auction.</div>
          </div>
        </Card>
      )}

      {control.visible ? (
        <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13.5px] text-slate-500" data-testid="continue-reason">{control.reason ?? 'Everyone has a franchise. Start the live auction when the room is ready.'}</p>
          <button type="button" className="btn-primary px-5 py-2.5" disabled={!control.enabled || !done} data-testid="continue-auction"
            onClick={() => action.run('start-auction', { type: 'start_auction' })}>
            {action.pending === 'start-auction' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Gavel className="h-4 w-4" aria-hidden />}Continue to auction
          </button>
        </Card>
      ) : (
        <p className="text-center text-[13.5px] text-slate-500" data-testid="waiting-for-auction">Waiting for the host to start the auction…</p>
      )}
    </div>
  );
}
