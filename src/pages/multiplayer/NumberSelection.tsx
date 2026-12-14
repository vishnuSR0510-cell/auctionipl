// Stage 4: every participant locks in one lucky number from 1 to 10. The server decides who got which.
import { Check, Loader2, Lock } from 'lucide-react';
import type { RoomSnapshot } from '../../../shared/protocol';
import type { ConnectionPhase } from '../../multiplayer/connection';
import { me, numberCards, selectControl, selectionCounts } from '../../multiplayer/roomModel';
import type { RoomAction } from './RoomStage';
import { useMultiplayer } from './services';
import { Card } from './ui';

export default function NumberSelection({ snapshot: s, seat, phase, action }: { snapshot: RoomSnapshot; seat: number | null; phase: ConnectionPhase; action: RoomAction }) {
  const { confirm } = useMultiplayer();
  const control = selectControl(s, seat, phase, action.pending === 'select');
  const counts = selectionCounts(s);
  const self = me(s, seat);

  async function pick(n: number) {
    if (!control.enabled) return;
    if (!confirm(`Lock in number ${n}? You cannot change it afterwards.`)) return;
    await action.run('select', { type: 'select_number', number: n });
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card>
        <h2 className="font-display text-xl font-bold text-slate-900">Pick your lucky number</h2>
        <p className="mt-1 text-[13.5px] text-slate-500" data-testid="select-reason">
          {control.reason ?? 'Each number hides one IPL franchise. Once all ten numbers are taken, the franchises are shuffled and revealed.'}
        </p>
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5" data-testid="numbers">
          {numberCards(s, seat).map((c) => {
            const taken = c.takenBy !== null;
            const state = c.mine ? 'mine' : taken ? 'taken' : 'free';
            return (
              <li key={c.number}>
                <button type="button" data-testid={`number-${c.number}`} data-state={state} disabled={taken || !control.enabled} onClick={() => pick(c.number)}
                  aria-label={taken ? `Number ${c.number}, taken by ${c.takenBy!.name}` : `Pick number ${c.number}`}
                  className={`flex h-28 w-full flex-col items-center justify-center gap-1 rounded-2xl border text-center transition ${
                    c.mine ? 'border-blue-500 bg-blue-600 text-white shadow-md'
                      : taken ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400'
                        : control.enabled ? 'border-slate-200 bg-white text-slate-900 shadow-sm hover:-translate-y-0.5 hover:border-blue-300 hover:bg-blue-50' : 'border-slate-200 bg-white text-slate-400'}`}>
                  <span className="font-display text-4xl font-extrabold">{c.number}</span>
                  <span className="flex max-w-full items-center gap-1 truncate px-2 text-[12px] font-semibold">
                    {c.mine ? <><Check className="h-3.5 w-3.5" aria-hidden />Yours</> : taken ? <><Lock className="h-3 w-3" aria-hidden /><span className="truncate">{c.takenBy!.name}</span></> : 'Available'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {action.pending === 'select' && <p className="mt-3 flex items-center gap-2 text-[13px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Locking in…</p>}
      </Card>

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-bold text-slate-900">Selections</h2>
          <span className="text-[13px] font-semibold text-slate-500" data-testid="picked-count">{counts.picked}/{counts.total} picked</span>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={counts.total} aria-valuenow={counts.picked} aria-label="Numbers picked">
          <div className="h-full rounded-full bg-blue-600 transition-[width] duration-300" style={{ width: `${(counts.picked / counts.total) * 100}%` }} />
        </div>
        <ul className="mt-4 divide-y divide-slate-100" data-testid="selection-status">
          {s.participants.map((p) => (
            <li key={p.seat} className="flex items-center justify-between gap-2 py-2 text-[13.5px]">
              <span className="flex min-w-0 items-center gap-2">
                <span className={`h-2 w-2 shrink-0 rounded-full ${p.connected ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-label={p.connected ? 'online' : 'offline'} />
                <span className={`truncate ${p.seat === self?.seat ? 'font-bold text-slate-900' : 'text-slate-700'}`}>{p.name}{p.seat === self?.seat ? ' (you)' : ''}</span>
              </span>
              {p.luckyNumber !== null
                ? <span className="rounded-lg bg-blue-50 px-2 py-0.5 font-display font-bold text-blue-700">#{p.luckyNumber}</span>
                : <span className="text-[12px] text-slate-400">Choosing…</span>}
            </li>
          ))}
        </ul>
        {counts.picked < counts.total && <p className="mt-3 text-[12.5px] text-slate-500">Franchises are allocated once all {counts.total} participants have picked.</p>}
      </Card>
    </div>
  );
}
