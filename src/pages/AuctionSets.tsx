import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Layers, ChevronLeft, ChevronRight, MonitorPlay, Download } from 'lucide-react';
import { auctionSets, setByCode } from '../lib/sets';
import AuctionSetCard from '../components/AuctionSetCard';
import PlayerGrid from '../components/PlayerGrid';
import { PageHeader } from '../components/Layout';
import { priceLabel } from '../lib/format';
import { downloadCSV } from '../lib/csv';
import { countBy } from '../lib/stats';
import NotFound from './NotFound';

export function AuctionSetsPage() {
  const [group, setGroup] = useState<'order' | 'category'>('order');
  const groups = useMemo(() => {
    if (group === 'order') return [{ title: 'All sets in auction order', sets: auctionSets }];
    const m = new Map<string, typeof auctionSets>();
    for (const s of auctionSets) m.set(s.category, [...(m.get(s.category) ?? []), s]);
    return [...m.entries()].map(([title, sets]) => ({ title, sets }));
  }, [group]);
  return (
    <div>
      <PageHeader kicker="Auction" title="Auction Sets" icon={<Layers className="h-8 w-8 text-violet-700" />}
        subtitle={<>The PDF groups players into <b className="text-slate-700">{auctionSets.length}</b> sets (Set No. 1–{auctionSets[auctionSets.length - 1].setNo}). Codes are exactly as printed; category names are read from the code prefix — <b>BA</b> batters, <b>AL</b> all-rounders, <b>WK</b> wicketkeepers, <b>FA</b> fast bowlers, <b>SP</b> spin bowlers, with a leading <b>U</b> for uncapped.</>}
        actions={
          <div className="inline-flex rounded-xl bg-slate-50 p-1 ring-1 ring-slate-200">
            {(['order', 'category'] as const).map((g) => (
              <button key={g} type="button" onClick={() => setGroup(g)} aria-pressed={group === g} className={`rounded-lg px-3 py-1.5 text-[13px] font-semibold ${group === g ? 'bg-blue-100 text-slate-900' : 'text-slate-600'}`}>{g === 'order' ? 'PDF order' : 'By category'}</button>
            ))}
          </div>
        } />
      {groups.map((g) => (
        <section key={g.title} className="mb-7">
          <h2 className="mb-3 font-display text-lg font-bold text-slate-900">{g.title} <span className="text-[13px] font-normal text-slate-500">· {g.sets.length} set{g.sets.length > 1 ? 's' : ''} · {g.sets.reduce((s, x) => s + x.players.length, 0)} players</span></h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">{g.sets.map((s) => <AuctionSetCard key={s.code} set={s} />)}</div>
        </section>
      ))}
    </div>
  );
}

export function AuctionSetDetail() {
  const { code = '' } = useParams();
  const set = setByCode(code);
  if (!set) return <NotFound what={`Auction set “${code}”`} />;
  const i = auctionSets.indexOf(set);
  const prev = auctionSets[i - 1], next = auctionSets[i + 1];
  const capped = set.players.filter((p) => p.status === 'Capped').length;
  const uncapped = set.players.filter((p) => p.status === 'Uncapped').length;
  const assoc = set.players.filter((p) => p.status === 'Associate').length;
  const prices = countBy(set.players, (p) => p.basePriceLakh).sort((a, b) => b.key - a.key);
  const total = set.players.reduce((s, p) => s + p.basePriceLakh, 0);
  return (
    <div>
      <div className="mb-4 flex items-center justify-between text-[13px] no-print">
        <Link to="/sets" className="text-slate-500 hover:text-slate-900">← All sets</Link>
        <div className="flex gap-2">
          {prev && <Link to={`/sets/${prev.code}`} className="btn-ghost"><ChevronLeft className="h-4 w-4" />{prev.code}</Link>}
          {next && <Link to={`/sets/${next.code}`} className="btn-ghost">{next.code}<ChevronRight className="h-4 w-4" /></Link>}
        </div>
      </div>
      <PageHeader kicker={`Set ${set.setNo} of ${auctionSets.length}`} title={set.code}
        subtitle={<>{set.description}</>}
        actions={<>
          <Link to={`/present/set/${set.code}`} className="btn-secondary"><MonitorPlay className="h-4 w-4" /> Present</Link>
          <button type="button" className="btn-ghost" onClick={() => downloadCSV(set.players, `ipl2027-set-${set.code}`)}><Download className="h-4 w-4" /> CSV</button>
        </>} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ['Set code', set.code], ['Set number', set.setNo], ['Category', set.category], ['Players', set.players.length],
          ['Capped / Uncapped', `${capped} / ${uncapped}${assoc ? ` (+${assoc} assoc.)` : ''}`],
        ].map(([l, v]) => (
          <div key={l} className="glass rounded-xl p-4"><div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{l}</div><div className="mt-1 font-display text-xl font-extrabold text-slate-900">{v}</div></div>
        ))}
      </div>
      <div className="glass mb-6 rounded-xl p-4">
        <div className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-slate-500">Base prices in this set · combined reserve {priceLabel(total)}</div>
        <div className="flex flex-wrap gap-2">
          {prices.map((p) => <Link key={p.key} to={`/prices/${p.key}`} className="rounded-lg bg-amber-50 px-3 py-1.5 text-[13.5px] font-bold text-amber-700 ring-1 ring-amber-200 hover:bg-amber-100">{priceLabel(p.key)} × {p.count}</Link>)}
        </div>
      </div>
      <PlayerGrid players={set.players} storageKey="set" />
    </div>
  );
}
