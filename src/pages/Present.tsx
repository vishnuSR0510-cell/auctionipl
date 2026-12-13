import { useEffect, useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Player } from '../types';
import { auctionSets, setByCode } from '../lib/sets';
import { players } from '../data/players';
import { featured } from '../lib/marquee';
import { priceLabel, roleLabel, bowlingLabel } from '../lib/format';
import { priceBrackets } from './PriceAnalysis';
import PlayerAvatar from '../components/PlayerAvatar';
import Flag from '../components/Flag';
import { StatusBadge, TeamBadge } from '../components/Badges';
import Logo from '../components/Logo';
import PlayerProfileModal from '../components/PlayerProfile';
import { useStore } from '../lib/store';
import NotFound from './NotFound';

function BigCard({ p, compact }: { p: Player; compact: boolean }) {
  const { openProfile } = useStore();
  return (
    <button type="button" onClick={() => openProfile(p.id)} className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white text-left transition hover:border-blue-300">
      <PlayerAvatar player={p} className={`${compact ? 'aspect-[16/9]' : 'aspect-[4/3]'} w-full`} rounded="rounded-none" textSize="text-6xl" />
      <div className="flex flex-1 flex-col p-4">
        <div className="font-display text-[clamp(16px,1.6vw,26px)] font-extrabold leading-tight text-slate-900">{p.fullName}</div>
        <div className="mt-1 flex items-center gap-2 text-[clamp(12px,1vw,16px)] text-slate-600"><Flag country={p.country} /> {p.country} · {p.age}</div>
        <div className="text-[clamp(11px,.9vw,14px)] text-slate-500">{roleLabel(p)} · {p.battingStyle}{p.bowlingStyle ? ` · ${bowlingLabel(p.bowlingStyle)}` : ''}</div>
        <div className="mt-auto flex items-center justify-between pt-3">
          <span className={`font-display text-[clamp(18px,1.8vw,30px)] font-black ${p.basePriceLakh >= 200 ? 'text-blue-700' : 'text-slate-900'}`}>{priceLabel(p.basePriceLakh)}</span>
          <span className="flex items-center gap-1.5"><TeamBadge team={p.ipl2026Team} /><StatusBadge status={p.status} /></span>
        </div>
      </div>
    </button>
  );
}

/** Clean full-screen layout for screen recording. ← / → step through sets or price brackets. */
export default function Present() {
  const { kind = '', key = '' } = useParams();
  const nav = useNavigate();
  const model = useMemo(() => {
    if (kind === 'set') {
      const s = setByCode(key); if (!s) return null;
      const i = auctionSets.indexOf(s);
      return { kicker: `Auction set ${s.setNo} of ${auctionSets.length}`, title: s.code, sub: s.description, list: s.players, prev: auctionSets[i - 1] && `/present/set/${auctionSets[i - 1].code}`, next: auctionSets[i + 1] && `/present/set/${auctionSets[i + 1].code}`, back: `/sets/${s.code}` };
    }
    if (kind === 'price') {
      const b = priceBrackets(); const v = Number(key); const i = b.indexOf(v); if (i < 0) return null;
      return { kicker: 'Base price bracket', title: priceLabel(v, true), sub: `${players.filter((p) => p.basePriceLakh === v).length} players registered at this reserve price`, list: players.filter((p) => p.basePriceLakh === v), prev: b[i - 1] !== undefined ? `/present/price/${b[i - 1]}` : undefined, next: b[i + 1] !== undefined ? `/present/price/${b[i + 1]}` : undefined, back: `/prices/${v}` };
    }
    if (kind === 'featured') {
      const tier = key === '2' ? 2 : 1;
      return { kicker: 'Auction Hub featured selection', title: tier === 1 ? 'Headliners' : 'Proven experience', sub: tier === 1 ? 'Capped · ₹2 Cr reserve · ≥50 intl caps or ≥25 IPL apps' : 'Capped · ≥150 intl caps or ≥100 IPL apps', list: featured.filter((f) => f.tier === tier).map((f) => f.player), prev: tier === 2 ? '/present/featured/1' : undefined, next: tier === 1 ? '/present/featured/2' : undefined, back: '/featured' };
    }
    return null;
  }, [kind, key]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!model || document.querySelector('[role="dialog"]')) return;
      if (e.key === 'ArrowRight' && model.next) nav(model.next);
      if (e.key === 'ArrowLeft' && model.prev) nav(model.prev);
      if (e.key === 'Escape') nav(model.back);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [model, nav]);

  if (!model) return <div className="p-10"><NotFound what="This presentation" /></div>;
  const n = model.list.length;
  const cols = n <= 4 ? n : n <= 6 ? 3 : n <= 8 ? 4 : n <= 10 ? 5 : 6;
  return (
    <div className="relative flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,#DBEAFE_0%,#F8FAFC_55%)] px-[3vw] py-[3vh]">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[clamp(11px,1vw,15px)] font-bold uppercase tracking-[0.2em] text-blue-600">{model.kicker}</div>
          <h1 className="font-display text-[clamp(34px,4.5vw,76px)] font-black leading-none text-slate-900">{model.title}</h1>
          <p className="mt-1 text-[clamp(13px,1.2vw,20px)] text-slate-600">{model.sub} · {n} players</p>
        </div>
        <div className="flex items-center gap-3">
          <Logo />
          <Link to={model.back} aria-label="Exit presentation" className="no-print grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-900 hover:bg-slate-200"><X className="h-5 w-5" /></Link>
        </div>
      </div>
      <div className="mt-[3vh] grid flex-1 content-start gap-[1.4vw]" style={{ gridTemplateColumns: `repeat(${Math.max(cols, 1)}, minmax(0, 1fr))` }}>
        {model.list.map((p) => <BigCard key={p.id} p={p} compact={n > 4} />)}
      </div>
      <div className="no-print mt-4 flex items-center justify-between text-[13px] text-slate-500">
        {model.prev ? <Link to={model.prev} className="btn-ghost"><ChevronLeft className="h-4 w-4" /> Previous</Link> : <span />}
        <span>← / → to navigate · Esc to exit · press F11 for browser full screen</span>
        {model.next ? <Link to={model.next} className="btn-ghost">Next <ChevronRight className="h-4 w-4" /></Link> : <span />}
      </div>
      <PlayerProfileModal />
    </div>
  );
}
