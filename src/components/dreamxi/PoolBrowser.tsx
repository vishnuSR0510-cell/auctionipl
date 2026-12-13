import { Fragment, useMemo, useState, forwardRef } from 'react';
import { Search, Plus, X, Info } from 'lucide-react';
import type { FranchiseCode } from '../../types';
import { auctionPool, retainedPoolFor, type PoolPlayer } from '../../lib/dreamXi';
import { PoolAvatar, SourceBadge, Origin, WatchButton } from './Bits';
import { roleText, priceText } from './text';

type Source = 'all' | 'retained' | 'auction';
type Role = '' | 'BATTER' | 'ALL-ROUNDER' | 'WICKETKEEPER' | 'BOWLER' | 'FAST' | 'SPIN';
type Status = '' | 'Capped' | 'Uncapped';
type OriginF = '' | 'IN' | 'OS';
type Sort = 'default' | 'price' | 'name';

const ROLE_OPTS: [Role, string][] = [['', 'Any role'], ['BATTER', 'Batter'], ['ALL-ROUNDER', 'All-Rounder'], ['WICKETKEEPER', 'Wicketkeeper'], ['BOWLER', 'Bowler'], ['FAST', 'Fast Bowler'], ['SPIN', 'Spin Bowler']];
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const PAGE = 40;

function Chip({ on, children, onClick }: { on: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold ring-1 transition ${on ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-slate-600 ring-slate-200 hover:bg-blue-50 hover:text-blue-700'}`}>{children}</button>
  );
}

/**
 * Searchable player selection panel: the selected franchise's retained players + the 282 registered auction players.
 * Role and capped filters use PDF fields, which only auction players have — retained players are hidden by them (and the
 * panel says so) rather than guessed.
 */
const PoolBrowser = forwardRef<HTMLInputElement, {
  franchise: FranchiseCode; used: Map<string, string>; targetLabel: string; onPick: (p: PoolPlayer) => void; onClose?: () => void;
  watching: (id: string) => boolean; onWatch: (id: string) => void;
}>(function PoolBrowser({ franchise, used, targetLabel, onPick, onClose, watching, onWatch }, ref) {
  const [q, setQ] = useState('');
  const [source, setSource] = useState<Source>('all');
  const [role, setRole] = useState<Role>('');
  const [status, setStatus] = useState<Status>('');
  const [origin, setOrigin] = useState<OriginF>('');
  const [sort, setSort] = useState<Sort>('default');
  const [limit, setLimit] = useState(PAGE);
  const retained = useMemo(() => retainedPoolFor(franchise), [franchise]);
  const pdfFilter = role !== '' || status !== '';

  const list = useMemo(() => {
    const terms = norm(q.trim()).split(/\s+/).filter(Boolean);
    const base = source === 'retained' ? retained : source === 'auction' ? auctionPool : [...retained, ...auctionPool];
    const out = base.filter((p) => {
      if (terms.length && !terms.every((t) => norm(`${p.name} ${p.country ?? ''} ${p.auction?.setCode ?? ''}`).includes(t))) return false;
      if (origin === 'IN' && p.overseas) return false;
      if (origin === 'OS' && !p.overseas) return false;
      if (pdfFilter && !p.auction) return false; // retained list has no role / capped data
      const a = p.auction;
      if (a && role) {
        if (role === 'FAST' ? !(a.specialism === 'BOWLER' && a.bowlingType === 'Pace')
          : role === 'SPIN' ? !(a.specialism === 'BOWLER' && a.bowlingType === 'Spin')
          : a.specialism !== role) return false;
      }
      if (a && status && a.status !== status) return false;
      return true;
    });
    if (sort === 'name') out.sort((x, y) => x.name.localeCompare(y.name));
    if (sort === 'price') out.sort((x, y) => (y.basePriceLakh ?? y.salaryLakh ?? 0) - (x.basePriceLakh ?? x.salaryLakh ?? 0));
    return out;
  }, [q, source, role, status, origin, sort, retained, pdfFilter]);

  const reset = () => { setQ(''); setSource('all'); setRole(''); setStatus(''); setOrigin(''); setSort('default'); setLimit(PAGE); };
  const sel = 'rounded-lg bg-white px-2 py-1.5 text-[12.5px] text-slate-700 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-blue-500';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-slate-100 p-4">
        <div className="mb-2 flex items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">Player selection</h2>
            <p className="text-[12.5px] text-slate-500">Adding to: <b className="text-blue-700">{targetLabel}</b></p>
          </div>
          {onClose && <button type="button" onClick={onClose} className="btn-ghost !p-2" aria-label="Close player selection"><X className="h-4 w-4" /></button>}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input ref={ref} value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder="Search name, country or set…" aria-label="Search players"
            className="w-full rounded-xl bg-white py-2 pl-9 pr-3 text-[14px] text-slate-900 outline-none ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500" />
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Source">
          <Chip on={source === 'all'} onClick={() => setSource('all')}>All</Chip>
          <Chip on={source === 'retained'} onClick={() => setSource('retained')}>Retained ({retained.length})</Chip>
          <Chip on={source === 'auction'} onClick={() => setSource('auction')}>In Auction ({auctionPool.length})</Chip>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <select className={sel} value={role} onChange={(e) => { setRole(e.target.value as Role); setLimit(PAGE); }} aria-label="Role filter">
            {ROLE_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className={sel} value={status} onChange={(e) => { setStatus(e.target.value as Status); setLimit(PAGE); }} aria-label="Capped filter">
            <option value="">Capped & uncapped</option><option value="Capped">Capped</option><option value="Uncapped">Uncapped</option>
          </select>
          <select className={sel} value={origin} onChange={(e) => { setOrigin(e.target.value as OriginF); setLimit(PAGE); }} aria-label="Overseas filter">
            <option value="">Indian & overseas</option><option value="IN">Indian</option><option value="OS">Overseas</option>
          </select>
          <select className={sel} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
            <option value="default">Retained first, PDF order</option><option value="price">Price (high → low)</option><option value="name">Name (A–Z)</option>
          </select>
        </div>
        {pdfFilter && source !== 'auction' && (
          <p className="mt-2 flex gap-1.5 rounded-lg bg-slate-50 p-2 text-[11.5px] text-slate-500"><Info className="mt-px h-3.5 w-3.5 shrink-0" />Role and capped filters show auction players only — the official retained list has no role or capped data.</p>
        )}
        <div className="mt-2 flex items-center justify-between text-[12px] text-slate-500">
          <span aria-live="polite">{list.length} player{list.length === 1 ? '' : 's'}</span>
          <button type="button" onClick={reset} className="font-semibold text-blue-700 hover:underline">Reset filters</button>
        </div>
      </div>

      <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
        {list.length === 0 && <li className="p-6 text-center text-[13px] text-slate-500">No players match these filters.</li>}
        {list.slice(0, limit).map((p, i, arr) => {
          const where = used.get(p.key);
          const groupHead = sort === 'default' && (i === 0 || arr[i - 1].kind !== p.kind);
          return (
            <Fragment key={p.key}>
            {groupHead && (
              <li className="sticky top-0 z-10 bg-slate-50/95 px-4 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 backdrop-blur">
                {p.kind === 'retained' ? `A · Retained by ${franchise} (${list.filter((x) => x.kind === 'retained').length})` : `B · Registered auction players (${list.filter((x) => x.kind === 'auction').length})`}
              </li>
            )}
            <li className="flex items-center gap-2.5 px-4 py-2.5">
              <PoolAvatar p={p} className="h-10 w-10" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-semibold text-slate-900">{p.name}</div>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <SourceBadge kind={p.kind} />
                  <span className="text-[11.5px] text-slate-500">{roleText(p)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2"><Origin p={p} compact /><span className="text-[11.5px] font-semibold text-slate-600">{priceText(p)}</span></div>
              </div>
              {p.kind === 'auction' && <WatchButton on={watching(p.key)} onClick={() => onWatch(p.key)} />}
              {where
                ? <span className="w-16 shrink-0 text-center text-[11px] font-semibold text-slate-400">{where}</span>
                : <button type="button" onClick={() => onPick(p)} className="btn-primary w-16 shrink-0 !px-2 !py-1.5 !text-[12px]" aria-label={`Add ${p.name} to ${targetLabel}`}><Plus className="h-3.5 w-3.5" />Add</button>}
            </li>
            </Fragment>
          );
        })}
        {list.length > limit && (
          <li className="p-3 text-center"><button type="button" className="btn-ghost" onClick={() => setLimit((n) => n + PAGE)}>Show more ({list.length - limit} left)</button></li>
        )}
      </ul>
    </div>
  );
});
export default PoolBrowser;
