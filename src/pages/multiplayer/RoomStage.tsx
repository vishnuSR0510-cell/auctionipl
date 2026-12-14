// The room after the lobby: lucky numbers → franchise allocation → live auction → results.
// Which screen shows is decided by the server's snapshot (its stage), never by this browser.
import { useState } from 'react';
import { Check, Gavel, LogOut, RefreshCw, Trophy, Users } from 'lucide-react';
import type { RoomStage as Stage } from '../../../shared/lifecycle';
import type { ConnectionState, RoomConnection } from '../../multiplayer/connection';
import { connectionLabel } from '../../multiplayer/lobbyModel';
import { useRoomAction } from '../../multiplayer/useRoomAction';
import AllocationView from './AllocationView';
import AuctionLive from './AuctionLive';
import NumberSelection from './NumberSelection';
import ResultsView from './ResultsView';
import TeamsView from './TeamsView';
import { ConnectionBadge, Notice } from './ui';

const STEPS: { stage: Stage; label: string }[] = [
  { stage: 'waiting', label: 'Lobby' },
  { stage: 'selecting', label: 'Lucky numbers' },
  { stage: 'allocated', label: 'Franchises' },
  { stage: 'auction', label: 'Auction' },
  { stage: 'completed', label: 'Results' },
];

type Tab = 'auction' | 'teams' | 'results';

export interface RoomStageProps {
  roomId: string;
  token: string;
  state: ConnectionState;
  connection: RoomConnection | null;
  onLeave: () => void;
}

export default function RoomStage({ roomId, token, state, connection, onLeave }: RoomStageProps) {
  const s = state.snapshot!;
  const action = useRoomAction(connection);
  // A tab picked by hand holds while the stage stays the same; when the auction completes, everyone lands on Results.
  const [choice, setChoice] = useState<{ tab: Tab; stage: Stage } | null>(null);
  const active: Tab = choice && choice.stage === s.stage ? choice.tab : s.stage === 'completed' ? 'results' : 'auction';
  const setTab = (t: Tab) => setChoice({ tab: t, stage: s.stage });
  const conn = connectionLabel(state.phase);
  const stepIndex = STEPS.findIndex((x) => x.stage === s.stage);

  return (
    <div className="space-y-6" data-testid="room-stage" data-stage={s.stage}>
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-blue-600">{STEPS[stepIndex]?.label}</div>
          <h1 className="truncate font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl" data-testid="auction-name">{s.auctionName}</h1>
          <div className="mt-2 text-[13.5px] text-slate-500">
            Room <span className="select-all rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[14px] font-bold tracking-wider text-slate-900" data-testid="room-id">{roomId}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionBadge label={conn.label} tone={conn.tone} />
          <button type="button" className="btn-secondary" onClick={onLeave}><LogOut className="h-4 w-4" aria-hidden />Leave room</button>
        </div>
      </header>

      <ol className="flex flex-wrap gap-2" aria-label="Auction progress">
        {STEPS.map((x, i) => {
          const done = i < stepIndex;
          const current = i === stepIndex;
          return (
            <li key={x.stage} aria-current={current ? 'step' : undefined}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-semibold ring-1 ${current ? 'bg-blue-600 text-white ring-blue-600' : done ? 'bg-blue-50 text-blue-700 ring-blue-200' : 'bg-white text-slate-400 ring-slate-200'}`}>
              {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : <span className="text-[11px]">{i + 1}</span>}{x.label}
            </li>
          );
        })}
      </ol>

      {state.phase === 'reconnecting' && (
        <Notice tone="error" title="Connection lost" testId="reconnecting">
          Reconnecting (attempt {state.attempt}). Your seat, number and franchise are kept by the server.
          <button type="button" onClick={() => connection?.retryNow()} className="ml-2 inline-flex items-center gap-1 font-semibold underline"><RefreshCw className="h-3.5 w-3.5" aria-hidden />Retry now</button>
        </Notice>
      )}

      {s.stage === 'selecting' && <NumberSelection snapshot={s} seat={state.seat} phase={state.phase} action={action} />}
      {s.stage === 'allocated' && <AllocationView snapshot={s} seat={state.seat} phase={state.phase} action={action} />}
      {(s.stage === 'auction' || s.stage === 'completed') && (
        <>
          <div role="tablist" aria-label="Auction sections" className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
            {([['auction', s.stage === 'completed' ? 'Auction summary' : 'Live auction', Gavel], ['teams', 'Teams & Playing XI', Users], ['results', 'Results & reports', Trophy]] as const).map(([key, label, Icon]) => (
              <button key={key} type="button" role="tab" aria-selected={active === key} data-testid={`tab-${key}`} onClick={() => setTab(key)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[13.5px] font-semibold transition ${active === key ? 'bg-blue-600 text-white shadow-sm' : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-blue-50'}`}>
                <Icon className="h-4 w-4" aria-hidden />{label}
              </button>
            ))}
          </div>
          {active === 'auction' && <AuctionLive snapshot={s} seat={state.seat} phase={state.phase} clockOffsetMs={state.clockOffsetMs} action={action} />}
          {active === 'teams' && <TeamsView snapshot={s} seat={state.seat} phase={state.phase} action={action} />}
          {active === 'results' && <ResultsView snapshot={s} roomId={roomId} token={token} seat={state.seat} />}
        </>
      )}
      {action.error && <Notice tone="error" title="The server did not accept that" testId="action-error">{action.error}</Notice>}
      {state.lastError && !action.error && <Notice tone="error" testId="server-error">{state.lastError.message}</Notice>}
    </div>
  );
}

export type RoomAction = ReturnType<typeof useRoomAction>;
