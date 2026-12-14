import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, Copy, Crown, Link2, Loader2, LogOut, PlayCircle, RefreshCw, Share2, ShieldCheck, Users } from 'lucide-react';
import { normaliseRoomId, type RoomSnapshot } from '../../../shared/protocol';
import type { ConnectionState, RoomConnection } from '../../multiplayer/connection';
import { connectionLabel, invitationLink, lobbyCounts, seatCards, startControl, type SeatCard } from '../../multiplayer/lobbyModel';
import { useRoomConnection } from '../../multiplayer/useRoomConnection';
import { useMultiplayer } from './services';
import RoomStage from './RoomStage';
import { Card, ConnectionBadge, Notice } from './ui';

// Development only: "Add 9 Demo Participants". `import.meta.env.DEV` is false in `npm run build`, so the bundler
// drops this import and the panel (with src/multiplayer/demoParticipants.ts) never reaches production.
const DemoParticipantsPanel = import.meta.env.DEV ? lazy(() => import('./DemoParticipantsPanel')) : null;

// ====================================================================== page (wiring)

export default function Lobby() {
  const { roomId: raw } = useParams();
  const roomId = normaliseRoomId(raw);
  const { sessions, origin } = useMultiplayer();
  const [session, setSession] = useState(() => (roomId ? sessions.load(roomId) : null));
  const { state, connection } = useRoomConnection(session?.roomId ?? null, session?.token ?? null, { origin });

  // Keep the saved auction name current for the "Your rooms" list (joiners may not know it yet).
  const auctionName = state.snapshot?.auctionName;
  // Only storage changes: nothing on this screen renders the saved name.
  useEffect(() => {
    if (!roomId || !auctionName) return;
    const saved = sessions.load(roomId);
    if (saved && saved.auctionName !== auctionName) sessions.save({ ...saved, auctionName });
  }, [auctionName, roomId, sessions]);

  if (!roomId) return <NoSeat roomId={null} />;
  if (!session) return <NoSeat roomId={roomId} />;
  return <LobbyScreen roomId={roomId} token={session.token} state={state} connection={connection} onForget={() => { sessions.forget(roomId); setSession(null); }} />;
}

function NoSeat({ roomId }: { roomId: string | null }) {
  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <h1 className="font-display text-2xl font-extrabold text-slate-900">{roomId ? 'No seat on this device' : 'Room not found'}</h1>
        <p className="mt-2 text-[14px] text-slate-500">
          {roomId
            ? <>This device has no saved seat for room <span className="font-mono font-semibold text-slate-700">{roomId}</span>. If you have not joined yet, join it now.</>
            : 'That link does not contain a valid room ID.'}
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {roomId && <Link to={`/multiplayer/join/${roomId}`} className="btn-primary">Join this room</Link>}
          <Link to="/multiplayer" className="btn-secondary">Mini Auction home</Link>
        </div>
      </Card>
    </div>
  );
}

function LobbyScreen({ roomId, token, state, connection, onForget }: { roomId: string; token: string; state: ConnectionState; connection: RoomConnection | null; onForget: () => void }) {
  const { confirm, pageHref } = useMultiplayer();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function start() {
    if (!connection || pending) return;
    setPending(true);
    setActionError(null);
    const r = await connection.request({ type: 'start_selection' });
    setPending(false);
    if (!r.ok) setActionError(r.error.message);
  }

  function leave() {
    if (confirm('Leave the lobby? You keep your seat and can come back from this device at any time.')) navigate('/multiplayer');
  }

  if (state.phase === 'ended') {
    return <EndedPanel roomId={roomId} state={state} onRetry={() => connection?.retryNow()} onForget={() => { onForget(); navigate(`/multiplayer/join/${roomId}`); }} />;
  }

  const withDemoPanel = (page: ReactNode) => !DemoParticipantsPanel ? page : (
    <div className="space-y-6">
      {page}
      <Suspense fallback={null}><DemoParticipantsPanel roomId={roomId} snapshot={state.snapshot} seat={state.seat} /></Suspense>
    </div>
  );

  // After the lobby closes, the room moves through numbers → franchises → auction → results (Stages 4–7).
  if (state.snapshot && state.snapshot.stage !== 'waiting') {
    return withDemoPanel(<RoomStage roomId={roomId} token={token} state={state} connection={connection} onLeave={leave} />);
  }

  return withDemoPanel(
    <LobbyView
      roomId={roomId}
      snapshot={state.snapshot}
      state={state}
      pending={pending}
      actionError={actionError}
      invite={invitationLink(pageHref(), roomId)}
      onStart={start}
      onLeave={leave}
      onRetry={() => connection?.retryNow()}
    />,
  );
}

function EndedPanel({ roomId, state, onRetry, onForget }: { roomId: string; state: ConnectionState; onRetry: () => void; onForget: () => void }) {
  const { confirm } = useMultiplayer();
  const content = {
    'invalid-session': {
      title: 'Your saved seat was not accepted',
      body: 'The server did not recognise this device’s pass for the room. It may belong to a room that was reset. Remove it to join again with a new seat (if the room is still open).',
    },
    replaced: {
      title: 'This room is open in another tab or window',
      body: 'Only one connection per seat is allowed, so the newer one took over. You can use this tab instead.',
    },
    'version-mismatch': {
      title: 'This page is out of date',
      body: 'The auction server is running a newer version. Reload the page to continue — your seat is kept.',
    },
    'room-gone': { title: 'This room no longer exists', body: 'The server has no record of this room.' },
  }[state.endReason ?? 'room-gone'];
  return (
    <div className="mx-auto max-w-xl" data-testid="ended-panel">
      <Card>
        <h1 className="font-display text-2xl font-extrabold text-slate-900">{content.title}</h1>
        <p className="mt-2 text-[14px] text-slate-500">{content.body}</p>
        {state.lastError && <p className="mt-2 text-[13px] text-slate-500">Server message: {state.lastError.message}</p>}
        <div className="mt-5 flex flex-wrap gap-2">
          {state.endReason === 'replaced' && <button type="button" className="btn-primary" onClick={onRetry}>Use this tab</button>}
          {state.endReason === 'version-mismatch' && <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Reload page</button>}
          {(state.endReason === 'invalid-session' || state.endReason === 'room-gone') && (
            <button type="button" className="btn-primary" onClick={() => { if (confirm(`Remove the saved seat for room ${roomId} from this device?`)) onForget(); }}>Remove saved seat</button>
          )}
          <Link to="/multiplayer" className="btn-secondary">Mini Auction home</Link>
        </div>
      </Card>
    </div>
  );
}

// ====================================================================== view (presentational, tested directly)

export interface LobbyViewProps {
  roomId: string;
  snapshot: RoomSnapshot | null;
  state: Pick<ConnectionState, 'phase' | 'seat' | 'attempt' | 'retryAt' | 'lastError'>;
  pending: boolean;
  actionError: string | null;
  invite: string;
  onStart: () => void;
  onLeave: () => void;
  onRetry: () => void;
}

export function LobbyView({ roomId, snapshot, state, pending, actionError, invite, onStart, onLeave, onRetry }: LobbyViewProps) {
  const conn = connectionLabel(state.phase);
  const control = startControl(snapshot, state.seat, state.phase, pending);
  const [copied, setCopied] = useState<'id' | 'link' | null>(null);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  async function copy(text: string, what: 'id' | 'link') {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied((c) => (c === what ? null : c)), 2000);
    } catch { /* clipboard blocked: the ID is visible and selectable */ }
  }

  async function share() {
    try {
      await navigator.share({ title: snapshot ? `Join "${snapshot.auctionName}"` : 'Join my IPL auction', text: `Join my IPL 2027 Mini Auction. Room ID: ${roomId}`, url: invite });
    } catch { /* cancelled */ }
  }

  return (
    <div className="space-y-6">
      {/* ---------- header */}
      <header className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-blue-600">Waiting lobby</div>
          <h1 className="truncate font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl" data-testid="auction-name">
            {snapshot?.auctionName ?? 'Connecting to room…'}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[13.5px] text-slate-500">
            <span>Room ID</span>
            <span className="select-all rounded-lg bg-slate-100 px-2.5 py-1 font-mono text-[15px] font-bold tracking-wider text-slate-900" data-testid="room-id">{roomId}</span>
            <button type="button" className="btn-ghost py-1.5" onClick={() => copy(roomId, 'id')}>
              {copied === 'id' ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}{copied === 'id' ? 'Copied' : 'Copy ID'}
            </button>
            <button type="button" className="btn-ghost py-1.5" onClick={() => copy(invite, 'link')}>
              {copied === 'link' ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}{copied === 'link' ? 'Link copied' : 'Copy invite link'}
            </button>
            {canShare && <button type="button" className="btn-ghost py-1.5" onClick={share}><Share2 className="h-4 w-4" aria-hidden />Share</button>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionBadge label={conn.label} tone={conn.tone} />
          <button type="button" className="btn-secondary" onClick={onLeave}><LogOut className="h-4 w-4" aria-hidden />Leave lobby</button>
        </div>
      </header>

      {state.phase === 'reconnecting' && (
        <Notice tone="error" title="Connection lost" testId="reconnecting">
          Trying again{state.retryAt ? ` in about ${Math.max(1, Math.round((state.retryAt - Date.now()) / 1000))}s` : ''} (attempt {state.attempt}). Your seat is kept.
          <button type="button" onClick={onRetry} className="ml-2 inline-flex items-center gap-1 font-semibold underline"><RefreshCw className="h-3.5 w-3.5" aria-hidden />Retry now</button>
        </Notice>
      )}

      {!snapshot ? (
        <Card><div className="flex items-center gap-3 text-slate-500"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Connecting to the room…</div></Card>
      ) : (
        <>
          <Progress snapshot={snapshot} />

          {snapshot.stage !== 'waiting' && (
            <Notice tone="success" title="Number selection has started" testId="stage-notice">The host has closed the lobby. No more participants can join.</Notice>
          )}

          {/* ---------- seats */}
          <section aria-label="Participants">
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="seats">
              {seatCards(snapshot, state.seat).map((c) => <SeatCardView key={c.seat} card={c} />)}
            </ul>
          </section>

          {/* ---------- host controls */}
          {control.visible ? (
            <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-slate-900"><ShieldCheck className="h-5 w-5 text-blue-600" aria-hidden />Host controls</h2>
                <p className="mt-0.5 text-[13.5px] text-slate-500" data-testid="start-reason">
                  {control.reason ?? 'All participants have joined. Start lucky-number selection when everyone is ready.'}
                </p>
              </div>
              <button type="button" className="btn-primary px-5 py-2.5" disabled={!control.enabled} onClick={onStart} data-testid="start-selection">
                {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <PlayCircle className="h-4 w-4" aria-hidden />}Start number selection
              </button>
            </Card>
          ) : (
            snapshot.stage === 'waiting' && (
              <p className="text-center text-[13.5px] text-slate-500" data-testid="waiting-for-host">
                {lobbyCounts(snapshot).remaining > 0 ? 'Waiting for everyone to join. ' : ''}The host will start number selection once all {snapshot.capacity} seats are filled.
              </p>
            )
          )}
          {actionError && <Notice tone="error" title="The server did not accept that" testId="action-error">{actionError}</Notice>}
          {state.lastError && !actionError && <Notice tone="error" testId="server-error">{state.lastError.message}</Notice>}
        </>
      )}
    </div>
  );
}

function Progress({ snapshot }: { snapshot: RoomSnapshot }) {
  const c = lobbyCounts(snapshot);
  return (
    <Card className="py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-slate-900">
          <Users className="h-5 w-5 text-blue-600" aria-hidden />
          <span data-testid="participant-count">Participants joined: {c.joined}/{c.capacity}</span>
        </div>
        <span className="text-[13px] text-slate-500" data-testid="remaining">
          {c.remaining > 0 ? `Waiting for ${c.remaining} more participant${c.remaining === 1 ? '' : 's'}` : 'All seats filled'} · {c.connected} online
        </span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Seats filled" aria-valuemin={0} aria-valuemax={c.capacity} aria-valuenow={c.joined}>
        <div className="h-full rounded-full bg-blue-600 transition-[width] duration-300" style={{ width: `${c.percent}%` }} />
      </div>
    </Card>
  );
}

function SeatCardView({ card }: { card: SeatCard }) {
  const p = card.participant;
  if (!p) {
    return (
      <li data-testid={`seat-${card.seat}`} data-status="empty" className="flex min-h-[104px] flex-col justify-between rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-4">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Seat {card.seat}</span>
        <span className="text-[13.5px] font-medium text-slate-400">Waiting…</span>
      </li>
    );
  }
  const online = card.status === 'connected';
  return (
    <li data-testid={`seat-${card.seat}`} data-status={card.status}
      className={`glass flex min-h-[104px] flex-col justify-between rounded-2xl p-4 ${card.isMe ? 'ring-2 ring-blue-500' : ''} ${online ? '' : 'opacity-75'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">Seat {card.seat}</span>
        <span className="flex items-center gap-1.5 text-[12px] font-medium text-slate-500" data-testid={`seat-${card.seat}-status`}>
          <span className={`h-2 w-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-hidden />{online ? 'Online' : 'Offline'}
        </span>
      </div>
      <div className="mt-2 min-w-0">
        <div className="truncate font-semibold text-slate-900" data-testid={`seat-${card.seat}-name`} title={p.name}>{p.name}</div>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {card.isOriginalHost && <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-bold text-blue-700" data-testid={`seat-${card.seat}-host`}><Crown className="h-3 w-3" aria-hidden />Host</span>}
          {card.isTemporaryHost && <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] font-bold text-sky-700" data-testid={`seat-${card.seat}-acting-host`}>Acting host</span>}
          {card.isMe && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-700">You</span>}
        </div>
      </div>
    </li>
  );
}
