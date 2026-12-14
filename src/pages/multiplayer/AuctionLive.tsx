// Stage 5: the live auction. Everything on screen comes from the server snapshot; the countdown follows the
// server's deadline (corrected for this browser's clock offset), and the Bid button sends only the amount the
// server published as the next bid. The server decides whether it is accepted.
import { memo, useState } from 'react';
import { Clock, Gavel, Hand, History, ListOrdered, Loader2, PauseCircle, Play, SkipForward, Trophy } from 'lucide-react';
import { catalogPlayer, catalogSets, FRANCHISE_CODES } from '../../../shared/catalog';
import type { FranchiseView, LotView, RoomSnapshot } from '../../../shared/protocol';
import { MAX_OVERSEAS, MAX_SQUAD } from '../../../shared/rules';
import Flag from '../../components/Flag';
import PlayerAvatar from '../../components/PlayerAvatar';
import TeamLogo from '../../components/TeamLogo';
import { priceLabel, roleLabel } from '../../lib/format';
import type { ConnectionPhase } from '../../multiplayer/connection';
import {
  advanceControl, allSquadsFull, auctionPlayer, bidControl, currentSetCode, franchiseName, holdControl, lotRemainingMs, myFranchise, ownerOf,
  secondsLabel, setByCode, setEntries, teamStats, type SetEntry,
} from '../../multiplayer/roomModel';
import { useNow } from '../../multiplayer/useRoomAction';
import type { RoomAction } from './RoomStage';
import { Card } from './ui';

export default function AuctionLive({ snapshot: s, seat, phase, clockOffsetMs, action }: {
  snapshot: RoomSnapshot; seat: number | null; phase: ConnectionPhase; clockOffsetMs: number; action: RoomAction;
}) {
  const ticking = s.stage === 'auction' && s.lot?.status === 'open';
  const now = useNow(ticking);
  const remaining = lotRemainingMs(s.lot, clockOffsetMs, now);
  const bid = bidControl(s, seat, phase, action.pending === 'bid', remaining);
  const adv = advanceControl(s, seat, phase, action.pending === 'advance');
  const hold = holdControl(s, seat, phase, action.pending === 'hold');
  const mine = myFranchise(s, seat);
  const lot = s.lot;

  return (
    <div className="space-y-6">
      <Progress snapshot={s} />
      {s.stage === 'completed' || !lot ? (
        <Card>
          <h2 className="flex items-center gap-2 font-display text-xl font-bold text-slate-900"><Trophy className="h-5 w-5 text-blue-600" aria-hidden />Auction complete</h2>
          <p className="mt-1 text-[13.5px] text-slate-500" data-testid="auction-complete">
            {allSquadsFull(s)
              ? `Every franchise has a full squad of ${MAX_SQUAD}, so the auction has closed: ${s.franchises.reduce((n, f) => n + f.purchases.length, 0)} sold, ${s.unsold.length} unsold. See Results & reports for the full record.`
              : `All ${s.totalLots} players have been auctioned: ${s.franchises.reduce((n, f) => n + f.purchases.length, 0)} sold, ${s.unsold.length} unsold. See Results & reports for the full record.`}
          </p>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-6">
          <Card className="space-y-5" >
            {s.held && (
              <div className="flex items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-[13.5px] font-semibold text-amber-800" role="status" data-testid="hold-banner">
                <Hand className="h-4 w-4" aria-hidden />The host has put the auction on hold. The clock is stopped; bidding continues when the host resumes.
              </div>
            )}
            <LotHeader lot={lot} />
            <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
              <CurrentBid snapshot={s} lot={lot} />
              <Timer lot={lot} remainingMs={remaining} held={s.held} />
            </div>
            <ResultBanner lot={lot} />
            {bid.visible && (
              <div className="flex flex-col gap-3 rounded-2xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  {mine && <TeamLogo code={mine} className="h-9 w-9" />}
                  <p className="text-[13.5px] text-slate-600" data-testid="bid-reason">{bid.reason ?? `Bid for ${mine ? franchiseName(mine) : 'your franchise'}.`}</p>
                </div>
                <button type="button" className="btn-primary px-6 py-3 text-[15px]" disabled={!bid.enabled} data-testid="bid-button"
                  onClick={() => bid.amountLakh !== null && action.run('bid', { type: 'bid', playerId: lot.playerId, amountLakh: bid.amountLakh })}>
                  {action.pending === 'bid' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Gavel className="h-4 w-4" aria-hidden />}
                  {bid.amountLakh !== null ? `Bid ${priceLabel(bid.amountLakh)}` : 'Bid'}
                </button>
              </div>
            )}
            {adv.visible && (
              <div className="flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[12.5px] text-slate-500" data-testid="advance-reason">Host control{adv.reason ? ` · ${adv.reason}` : ''}</p>
                <div className="flex flex-wrap gap-2">
                  {hold.visible && (
                    <button type="button" className={hold.held ? 'btn-primary' : 'btn-secondary'} disabled={!hold.enabled} data-testid="hold-button" aria-pressed={hold.held}
                      onClick={() => action.run('hold', { type: hold.held ? 'resume' : 'hold' })}>
                      {action.pending === 'hold' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : hold.held ? <Play className="h-4 w-4" aria-hidden /> : <Hand className="h-4 w-4" aria-hidden />}{hold.label}
                    </button>
                  )}
                  <button type="button" className="btn-secondary" disabled={!adv.enabled} data-testid="advance-button"
                    onClick={() => action.run('advance', { type: 'advance', playerId: lot.playerId })}>
                    <SkipForward className="h-4 w-4" aria-hidden />{adv.label}
                  </button>
                </div>
              </div>
            )}
          </Card>
          <CurrentSet snapshot={s} />
          </div>
          <div className="space-y-6">
            <RecentBids lot={lot} />
            <RecentResults snapshot={s} />
          </div>
        </div>
      )}
      <section aria-label="Franchises">
        <h2 className="mb-3 font-display text-lg font-bold text-slate-900">Franchises</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="franchise-dashboards">
          {FRANCHISE_CODES.map((code) => (
            <FranchiseCard key={code} snapshot={s} franchise={s.franchises.find((f) => f.code === code)!} isMine={code === mine} isLeading={(lot?.status === 'open' || lot?.status === 'paused') && lot.highestBidder === code} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function Progress({ snapshot: s }: { snapshot: RoomSnapshot }) {
  const set = s.lot ? catalogSets.find((x) => x.code === catalogPlayer(s.lot!.playerId)?.setCode) : null;
  const pct = s.totalLots ? Math.round((s.resolvedLots / s.totalLots) * 100) : 0;
  return (
    <Card className="py-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
        <span className="font-semibold text-slate-900" data-testid="lot-progress">
          {s.lot ? `Player ${s.lot.index + 1} of ${s.totalLots}` : `${s.resolvedLots} of ${s.totalLots} players done`}
          {set && <span className="font-normal text-slate-500"> · Set {set.setNo} of {catalogSets.length}: {set.description}</span>}
        </span>
        <span className="text-slate-500">{s.resolvedLots} done · {s.franchises.reduce((n, f) => n + f.purchases.length, 0)} sold · {s.unsold.length} unsold</span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Auction progress" aria-valuemin={0} aria-valuemax={s.totalLots} aria-valuenow={s.resolvedLots}>
        <div className="h-full rounded-full bg-blue-600 transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </Card>
  );
}

function LotHeader({ lot }: { lot: LotView }) {
  const p = auctionPlayer(lot.playerId);
  const c = catalogPlayer(lot.playerId);
  return (
    <div className="flex items-start gap-4">
      {p ? <PlayerAvatar player={p} className="h-24 w-24 sm:h-28 sm:w-28" /> : <div className="h-24 w-24 rounded-xl bg-slate-100" />}
      <div className="min-w-0">
        <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-blue-600">On the block · Set {c?.setCode}</div>
        <h2 className="truncate font-display text-2xl font-extrabold text-slate-900 sm:text-3xl" data-testid="lot-player">{p?.fullName ?? c?.name ?? lot.playerId}</h2>
        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13.5px] text-slate-600">
          {p && <span>{roleLabel(p)}</span>}
          {c && <span className="inline-flex items-center gap-1.5"><Flag country={c.country} className="h-3.5 w-5" />{c.country}</span>}
          {c?.isOverseas && <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] font-bold text-sky-700">Overseas</span>}
          {c && <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">{c.status}</span>}
        </div>
        <div className="mt-1.5 text-[13.5px] text-slate-500">Base price <span className="font-bold text-slate-900" data-testid="lot-base">{priceLabel(lot.basePriceLakh)}</span></div>
      </div>
    </div>
  );
}

function CurrentBid({ snapshot: s, lot }: { snapshot: RoomSnapshot; lot: LotView }) {
  const owner = lot.highestBidder ? ownerOf(s, lot.highestBidder) : null;
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{lot.highestBidder ? 'Highest bid' : 'Opening bid'}</div>
      <div className="mt-1 font-display text-4xl font-extrabold text-slate-900" data-testid="current-bid">
        {lot.highestBidLakh !== null ? priceLabel(lot.highestBidLakh) : priceLabel(lot.basePriceLakh)}
      </div>
      <div className="mt-2 flex items-center gap-2 text-[13.5px]" data-testid="highest-bidder">
        {lot.highestBidder ? (
          <><TeamLogo code={lot.highestBidder} className="h-7 w-7" /><span className="font-semibold text-slate-900">{franchiseName(lot.highestBidder)}</span><span className="text-slate-500">{owner ? `· ${owner.name}` : ''}</span></>
        ) : <span className="text-slate-500">No bids yet</span>}
      </div>
      {lot.status === 'open' && <div className="mt-1 text-[12.5px] text-slate-500">Next bid: <span className="font-semibold text-slate-700">{priceLabel(lot.nextBidLakh)}</span> · {lot.bidCount} bid{lot.bidCount === 1 ? '' : 's'}</div>}
    </div>
  );
}

function Timer({ lot, remainingMs, held }: { lot: LotView; remainingMs: number; held: boolean }) {
  const secs = secondsLabel(remainingMs);
  const paused = lot.status === 'paused';
  const open = lot.status === 'open';
  const urgent = open && secs <= 5;
  return (
    <div className={`flex min-w-[140px] flex-col items-center justify-center rounded-2xl border p-4 ${urgent ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`} data-testid="timer" role="timer" aria-live="off">
      <div className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{paused ? <PauseCircle className="h-3.5 w-3.5" aria-hidden /> : <Clock className="h-3.5 w-3.5" aria-hidden />}{held ? 'On hold' : paused ? 'Paused' : 'Time left'}</div>
      <div className={`font-display text-5xl font-extrabold tabular-nums ${urgent ? 'text-amber-700' : 'text-slate-900'}`} data-testid="timer-seconds">{open || paused ? secs : 0}</div>
      <div className="text-[12px] text-slate-500">{held ? 'Host paused' : paused ? 'Waiting for participants' : open ? 'seconds' : 'closed'}</div>
    </div>
  );
}

function ResultBanner({ lot }: { lot: LotView }) {
  if (lot.status === 'sold') {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-emerald-800" role="status" data-testid="lot-result" data-outcome="sold">
        {lot.highestBidder && <TeamLogo code={lot.highestBidder} className="h-8 w-8" />}
        <span className="font-semibold">SOLD to {lot.highestBidder ? franchiseName(lot.highestBidder) : '—'} for {lot.highestBidLakh !== null ? priceLabel(lot.highestBidLakh) : '—'}</span>
      </div>
    );
  }
  if (lot.status === 'unsold') {
    return <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 font-semibold text-slate-700" role="status" data-testid="lot-result" data-outcome="unsold">UNSOLD{lot.reason === 'host' ? ' · passed by the host' : lot.reason === 'no-eligible-bidder' ? ' · no franchise could bid' : ''}</div>;
  }
  return null;
}

const STATUS_LABEL: Record<SetEntry['status'], string> = { sold: 'Sold', unsold: 'Unsold', 'on-block': 'On the block', upcoming: 'Yet to come' };

/** Every player of the set being auctioned (or any set picked from the list) with where they stand. */
function CurrentSet({ snapshot: s }: { snapshot: RoomSnapshot }) {
  const live = currentSetCode(s);
  // A set picked by hand is shown until the live set changes; then the panel follows the auction again.
  const [picked, setPicked] = useState<{ code: string; live: string | null } | null>(null);
  const code = picked && picked.live === live ? picked.code : live;
  const set = setByCode(code);
  if (!set) return null;
  const rows = setEntries(s, set.code);
  const count = (st: SetEntry['status']) => rows.filter((r) => r.status === st).length;
  return (
    <Card>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
          <ListOrdered className="h-4 w-4 text-blue-600" aria-hidden />
          <span data-testid="set-title">Set {set.setNo}: {set.description}</span>
          {set.code === live && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700 ring-1 ring-blue-200">Current</span>}
        </h3>
        <select value={set.code} aria-label="Show set" data-testid="set-select" onChange={(e) => setPicked({ code: e.target.value, live })}
          className="rounded-lg bg-white px-2 py-1.5 text-[12.5px] text-slate-700 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-blue-500">
          {catalogSets.map((x) => <option key={x.code} value={x.code}>Set {x.setNo}: {x.description}{x.code === live ? ' (current)' : ''}</option>)}
        </select>
      </div>
      <p className="mt-1 text-[12.5px] text-slate-500" data-testid="set-counts">
        {rows.length} players · {count('sold')} sold · {count('unsold')} unsold · {count('upcoming') + count('on-block')} to go
      </p>
      <ul className="mt-3 max-h-[420px] space-y-1.5 overflow-y-auto pr-1" data-testid="set-players">
        {rows.map((r) => (
          <li key={r.id} data-testid={`set-player-${r.id}`} data-status={r.status}
            className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[13px] ring-1 ${r.status === 'on-block' ? 'bg-blue-50 ring-blue-200' : r.status === 'sold' ? 'bg-emerald-50/60 ring-emerald-100' : 'bg-white ring-slate-100'}`}>
            <span className="flex min-w-0 items-center gap-2">
              {r.status === 'sold' && r.franchise ? <TeamLogo code={r.franchise} className="h-6 w-6 shrink-0" /> : <span className="h-6 w-6 shrink-0" aria-hidden />}
              <span className={`truncate font-medium ${r.status === 'unsold' ? 'text-slate-400' : 'text-slate-800'}`} title={r.name}>{r.name}</span>
              {r.isOverseas && <span className="shrink-0 rounded bg-sky-50 px-1 text-[10px] font-bold text-sky-700">OS</span>}
            </span>
            <span className="flex shrink-0 items-center gap-2 text-[12px]">
              {r.status === 'sold' && r.franchise
                ? <span className="font-semibold text-emerald-700">{STATUS_LABEL.sold} · {franchiseName(r.franchise)} · <span className="tabular-nums">{priceLabel(r.priceLakh)}</span></span>
                : <>
                    <span className="tabular-nums text-slate-400">Base {priceLabel(r.priceLakh)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${r.status === 'on-block' ? 'bg-blue-600 text-white' : r.status === 'unsold' ? 'bg-slate-100 text-slate-500' : 'bg-slate-50 text-slate-500 ring-1 ring-slate-200'}`}>{STATUS_LABEL[r.status]}</span>
                  </>}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function RecentBids({ lot }: { lot: LotView }) {
  const bids = [...lot.bids].reverse();
  return (
    <Card>
      <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900"><Gavel className="h-4 w-4 text-blue-600" aria-hidden />Bids on this player</h3>
      <ul className="mt-3 space-y-2" data-testid="recent-bids">
        {bids.length === 0 && <li className="text-[13px] text-slate-500">No bids yet.</li>}
        {bids.map((b, i) => (
          <li key={`${b.at}-${b.franchise}-${b.amountLakh}`} className={`flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[13px] ${i === 0 ? 'bg-blue-50' : ''}`}>
            <span className="flex min-w-0 items-center gap-2"><TeamLogo code={b.franchise} className="h-6 w-6" /><span className="truncate font-medium text-slate-800">{b.franchise}</span></span>
            <span className="font-semibold tabular-nums text-slate-900">{priceLabel(b.amountLakh)}</span>
          </li>
        ))}
      </ul>
      {lot.bidCount > lot.bids.length && <p className="mt-2 text-[12px] text-slate-500">Showing the latest {lot.bids.length} of {lot.bidCount} bids.</p>}
    </Card>
  );
}

function RecentResults({ snapshot: s }: { snapshot: RoomSnapshot }) {
  return (
    <Card>
      <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900"><History className="h-4 w-4 text-blue-600" aria-hidden />Recent results</h3>
      <ul className="mt-3 space-y-2" data-testid="recent-results">
        {s.recentResults.length === 0 && <li className="text-[13px] text-slate-500">No players auctioned yet.</li>}
        {s.recentResults.map((r) => (
          <li key={r.index} className="flex items-center justify-between gap-2 text-[13px]">
            <span className="min-w-0 truncate text-slate-800">{auctionPlayer(r.playerId)?.fullName ?? r.playerId}</span>
            {r.outcome === 'sold'
              ? <span className="flex shrink-0 items-center gap-1.5 font-semibold text-emerald-700">{r.franchise}<span className="tabular-nums">{r.priceLakh !== null ? priceLabel(r.priceLakh) : ''}</span></span>
              : <span className="shrink-0 font-semibold text-slate-400">Unsold</span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const FranchiseCard = memo(function FranchiseCard({ snapshot: s, franchise: f, isMine, isLeading }: { snapshot: RoomSnapshot; franchise: FranchiseView; isMine: boolean; isLeading: boolean }) {
  const t = teamStats(s, f.code)!;
  const owner = ownerOf(s, f.code);
  return (
    <li data-testid={`franchise-${f.code}`} className={`glass rounded-2xl p-3.5 ${isMine ? 'ring-2 ring-blue-500' : ''} ${isLeading ? 'bg-blue-50/60' : ''}`}>
      <div className="flex items-center gap-2.5">
        <TeamLogo code={f.code} className="h-9 w-9" />
        <div className="min-w-0">
          <div className="truncate text-[13px] font-bold text-slate-900">{f.code}{isMine ? ' · You' : ''}</div>
          <div className="flex items-center gap-1 truncate text-[12px] text-slate-500">
            {owner && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${owner.connected ? 'bg-emerald-500' : 'bg-slate-300'}`} aria-hidden />}{owner?.name ?? '—'}
          </div>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1 text-[12px]">
        <dt className="text-slate-500">Purse</dt><dd className="text-right font-semibold tabular-nums text-slate-900" data-testid={`purse-${f.code}`}>{priceLabel(t.purseLakh)}</dd>
        <dt className="text-slate-500">Squad</dt><dd className="text-right font-semibold tabular-nums text-slate-900">{t.squadCount}/{MAX_SQUAD}</dd>
        <dt className="text-slate-500">Overseas</dt><dd className="text-right font-semibold tabular-nums text-slate-900">{t.overseasCount}/{MAX_OVERSEAS}</dd>
        <dt className="text-slate-500">Max bid</dt><dd className="text-right font-semibold tabular-nums text-slate-900">{t.openSlots > 0 ? priceLabel(t.maxBidLakh) : 'Full'}</dd>
      </dl>
      {isLeading && <div className="mt-2 text-[11.5px] font-bold text-blue-700">Highest bidder</div>}
    </li>
  );
});
