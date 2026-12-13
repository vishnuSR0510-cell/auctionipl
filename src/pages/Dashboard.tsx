import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Star, Layers, IndianRupee, AlertTriangle } from 'lucide-react';
import DashboardStats, { computeStats } from '../components/DashboardStats';
import AnalyticsCharts from '../components/AnalyticsCharts';
import { PresentToggle } from '../components/Layout';
import { featured } from '../lib/marquee';
import PlayerAvatar from '../components/PlayerAvatar';
import Flag from '../components/Flag';
import { priceCrore, priceLabel } from '../lib/format';
import { franchiseSummaries, retentionTotals as T } from '../lib/retentions';
import { auctionSets } from '../lib/sets';
import { players } from '../data/players';
import { useStore } from '../lib/store';

/** Compact hero panel. Every figure is computed from the existing franchise / player data — nothing hard-coded. */
function AuctionSnapshot({ topPrice }: { topPrice: number }) {
  const topCount = players.filter((p) => p.basePriceLakh === topPrice).length;
  const purseFlagged = T.purseGapLakh !== 0;
  const cells = [
    { label: 'Franchises', value: String(franchiseSummaries.length), to: '/franchises' },
    { label: 'Retained players', value: String(T.retained), to: '/retained' },
    { label: 'Slots to fill', value: String(T.availableSlots), sub: `${T.availableOverseasSlots} overseas`, to: '/franchises' },
    { label: 'Remaining purses', value: priceCrore(T.activePurseLakh), sub: 'combined', to: '/franchises', warn: purseFlagged },
  ];
  return (
    <aside aria-label="Auction snapshot" className="min-w-0 rounded-xl border border-slate-200 bg-white/90 p-3 shadow-sm sm:p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Auction snapshot</div>
        <div className="no-print"><PresentToggle className="!px-2.5 !py-1.5 !text-[12px]" /></div>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-2">
        {cells.map((c) => (
          <Link key={c.label} to={c.to} title={c.warn ? 'Purse figures differ between official sources — see Franchises' : undefined}
            className="min-w-0 rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2.5 transition hover:border-blue-200 hover:bg-blue-50 sm:px-3">
            <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500"><span className="truncate">{c.label}</span>{c.warn && <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600" aria-label="Figures differ between sources" />}</div>
            <div className="truncate font-display text-[17px] font-extrabold leading-tight text-slate-900 sm:text-[19px]">{c.value}</div>
            {c.sub && <div className="truncate text-[11px] text-slate-500">{c.sub}</div>}
          </Link>
        ))}
      </div>
      <Link to={`/prices/${topPrice}`} className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[12.5px] transition hover:border-blue-300">
        <span className="text-slate-600">Highest reserve</span>
        <span className="font-bold text-blue-700">{priceLabel(topPrice)} · {topCount} players <ArrowRight className="inline h-3.5 w-3.5" /></span>
      </Link>
    </aside>
  );
}

export default function Dashboard() {
  const s = computeStats();
  const { openProfile } = useStore();
  const top = featured.filter((f) => f.tier === 1);
  const prices = [...new Set(players.map((p) => p.basePriceLakh))].sort((a, b) => b - a);
  return (
    <div>
      <section className="glass relative mb-6 overflow-hidden rounded-xl p-5 sm:p-9">
        <div className="pitch-lines pointer-events-none absolute inset-0" aria-hidden />
        <div className="absolute inset-x-0 top-0 h-1 bg-blue-600" aria-hidden />
        <div className="relative grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-center xl:gap-10">
          <motion.div className="min-w-0" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <div className="inline-flex max-w-full items-center gap-2 rounded-lg bg-blue-50 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-blue-700 ring-1 ring-blue-200 sm:rounded-full sm:text-[11.5px] sm:tracking-[0.18em]">TATA IPL 2027 · Mini Auction · List of 3 Dec 2026</div>
            <h1 className="mt-4 font-display text-4xl font-black leading-[1.05] tracking-tight text-slate-900 sm:text-6xl">IPL 2027 <span className="text-blue-600 max-sm:block xl:block">Auction Hub</span></h1>
            <p className="mt-3 max-w-2xl text-[15.5px] text-slate-600">Complete Player Database & Auction Analysis — all {s.total} registered players across {s.sets} auction sets and {s.countries} countries, straight from the official auction list.</p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link to="/players" className="btn-primary">Explore all players <ArrowRight className="h-4 w-4" /></Link>
              <Link to="/sets" className="btn-secondary"><Layers className="h-4 w-4" /> Auction sets</Link>
              <Link to="/prices" className="btn-secondary"><IndianRupee className="h-4 w-4" /> Base prices</Link>
            </div>
          </motion.div>
          <AuctionSnapshot topPrice={prices[0]} />
        </div>
      </section>

      <DashboardStats />

      <section className="mt-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <h2 className="flex items-center gap-2 font-display text-xl font-bold text-slate-900"><Star className="h-5 w-5 text-amber-600" /> Headliners at ₹2 Crore <span className="text-[13px] font-semibold text-slate-400">{top.length}</span></h2>
          <Link to="/featured" className="text-[13px] font-semibold text-blue-600 hover:text-blue-700 hover:underline">All featured players →</Link>
        </div>
        <div className="relative">
          <div className="scroll-strip -mx-1 flex snap-x scroll-px-1 gap-3 overflow-x-auto overscroll-x-contain px-1 pb-3 pr-10">
            {top.map(({ player: p }) => (
              <button key={p.id} type="button" onClick={() => openProfile(p.id)} aria-label={`Open profile of ${p.fullName}`}
                className="group flex w-40 shrink-0 snap-start flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-2.5 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                <PlayerAvatar player={p} className="h-36 w-full" rounded="rounded-lg" textSize="text-4xl" />
                <div className="mt-2 line-clamp-2 min-h-[2.5rem] font-display text-[15px] font-bold leading-5 text-slate-900 group-hover:text-blue-700" title={p.fullName}>{p.fullName}</div>
                <div className="mt-1.5 flex items-center justify-between gap-1 text-[12px] text-slate-500">
                  <span className="inline-flex min-w-0 items-center gap-1"><Flag country={p.country} className="h-3 w-[18px]" /><span className="truncate">{p.setCode}</span></span>
                  <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 text-[12.5px] font-extrabold text-blue-700 ring-1 ring-blue-200">{priceLabel(p.basePriceLakh)}</span>
                </div>
              </button>
            ))}
          </div>
          {/* Right-edge fade hints that the row scrolls; trailing padding lets the last card clear it. */}
          <div className="pointer-events-none absolute bottom-3 right-0 top-0 w-10 bg-gradient-to-l from-[#F8FAFC] to-transparent" aria-hidden />
        </div>
      </section>

      <section className="mt-8">
        <h2 className="mb-3 font-display text-xl font-bold text-slate-900">Auction at a glance</h2>
        <AnalyticsCharts />
      </section>

      <section className="mt-8 grid gap-4 lg:grid-cols-2">
        <div className="glass rounded-xl p-5">
          <h3 className="font-display text-[16px] font-bold text-slate-900">Auction order</h3>
          <p className="text-[12.5px] text-slate-500">{auctionSets.length} sets, in the order printed in the PDF</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {auctionSets.map((x) => (
              <Link key={x.code} to={`/sets/${x.code}`} className={`rounded-lg px-2 py-1 font-mono text-[12px] font-bold ring-1 transition hover:ring-blue-400 ${x.uncapped ? 'bg-sky-50 text-sky-700 ring-sky-200' : 'bg-blue-50 text-blue-700 ring-blue-200'}`}>{x.code}</Link>
            ))}
          </div>
        </div>
        <div className="glass rounded-xl p-5">
          <h3 className="font-display text-[16px] font-bold text-slate-900">Reserve price brackets</h3>
          <p className="text-[12.5px] text-slate-500">{prices.length} distinct base prices found in the PDF</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {prices.map((l) => (
              <Link key={l} to={`/prices/${l}`} className={`rounded-lg px-2.5 py-1 text-[13px] font-bold ring-1 transition hover:ring-blue-400 ${l >= 200 ? 'bg-amber-50 text-amber-700 ring-amber-300' : 'bg-slate-50 text-slate-700 ring-slate-200'}`}>
                {priceLabel(l)} <span className="font-normal text-slate-500">· {players.filter((p) => p.basePriceLakh === l).length}</span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
