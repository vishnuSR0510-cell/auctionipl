import { memo } from 'react';
import { motion } from 'framer-motion';
import { Heart, GitCompareArrows } from 'lucide-react';
import type { Player } from '../types';
import PlayerAvatar from './PlayerAvatar';
import Flag from './Flag';
import { StatusBadge, SetBadge, TeamBadge, FeaturedBadge } from './Badges';
import { priceLabel, roleLabel, bowlingLabel } from '../lib/format';
import { tierOf } from '../lib/marquee';
import { useStore, MAX_COMPARE } from '../lib/store';

function CardActions({ p }: { p: Player }) {
  const { shortlist, toggleShortlist, compare, toggleCompare } = useStore();
  const inList = shortlist.includes(p.id);
  const inCmp = compare.includes(p.id);
  return (
    <div className="flex gap-1.5" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={() => toggleShortlist(p.id)} aria-pressed={inList}
        title={inList ? 'Remove from shortlist' : 'Add to shortlist'}
        className={`grid h-8 w-8 place-items-center rounded-lg ring-1 transition ${inList ? 'bg-rose-50 text-rose-600 ring-rose-200' : 'bg-white text-slate-500 ring-slate-200 hover:bg-blue-50 hover:text-blue-700 hover:ring-blue-200'}`}>
        <Heart className="h-4 w-4" fill={inList ? 'currentColor' : 'none'} />
      </button>
      <button type="button" onClick={() => toggleCompare(p.id)} aria-pressed={inCmp}
        title={inCmp ? 'Remove from comparison' : `Add to comparison (max ${MAX_COMPARE})`}
        className={`grid h-8 w-8 place-items-center rounded-lg ring-1 transition ${inCmp ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-slate-500 ring-slate-200 hover:bg-blue-50 hover:text-blue-700 hover:ring-blue-200'}`}>
        <GitCompareArrows className="h-4 w-4" />
      </button>
    </div>
  );
}

function PlayerCardImpl({ player: p, variant = 'standard' }: { player: Player; variant?: 'standard' | 'featured' }) {
  const { openProfile } = useStore();
  const tier = tierOf(p);
  const gold = variant === 'featured' || tier === 1;

  if (variant === 'featured') {
    return (
      <motion.article layout="position" transition={{ duration: 0.18 }}
        onClick={() => openProfile(p.id)} onKeyDown={(e) => e.key === 'Enter' && openProfile(p.id)} tabIndex={0} role="button" aria-label={`Open profile of ${p.fullName}`}
        className="group relative cursor-pointer overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition hover:border-blue-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
        <div className="absolute inset-x-0 top-0 h-1 bg-amber-500" aria-hidden />
        <div className="relative flex h-full flex-col gap-4 p-5 sm:flex-row">
          <PlayerAvatar player={p} className="h-40 w-full sm:h-44 sm:w-36" textSize="text-5xl" />
          <div className="relative flex min-w-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center gap-1.5">
              {tier && <FeaturedBadge tier={tier} />}<StatusBadge status={p.status} /><SetBadge code={p.setCode} />
            </div>
            <h3 className="mt-2 font-display text-2xl font-extrabold leading-tight text-slate-900">{p.fullName}</h3>
            <div className="mt-1 flex items-center gap-2 text-sm text-slate-600"><Flag country={p.country} /> {p.country} · Age {p.age}</div>
            <div className="mt-1 text-sm text-slate-500">{roleLabel(p)} · {p.battingStyle}{p.bowlingStyle ? ` · ${bowlingLabel(p.bowlingStyle)}` : ''}</div>
            <div className="mt-auto flex items-end justify-between gap-2 pt-4">
              <div>
                <div className="text-[10.5px] font-semibold uppercase tracking-widest text-slate-500">Reserve price</div>
                <div className="font-display text-3xl font-extrabold text-blue-700">{priceLabel(p.basePriceLakh)}</div>
              </div>
              <div className="flex flex-col items-end gap-2"><TeamBadge team={p.ipl2026Team} /><CardActions p={p} /></div>
            </div>
          </div>
        </div>
      </motion.article>
    );
  }

  return (
    <motion.article layout="position" transition={{ duration: 0.16 }}
      onClick={() => openProfile(p.id)} onKeyDown={(e) => e.key === 'Enter' && openProfile(p.id)} tabIndex={0} role="button" aria-label={`Open profile of ${p.fullName}`}
      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-white shadow-sm transition hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${gold ? 'border-amber-300 hover:border-amber-400' : 'border-slate-200 hover:border-blue-300'}`}>
      <div className="flex gap-3 p-3.5">
        <PlayerAvatar player={p} className="h-[84px] w-[72px]" rounded="rounded-xl" textSize="text-2xl" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <span className="font-mono text-[10.5px] text-slate-500">#{p.sr}</span>
            <SetBadge code={p.setCode} />
          </div>
          <h3 className="mt-0.5 truncate font-display text-[16px] font-bold leading-snug tracking-[-0.005em] text-slate-900 group-hover:text-blue-700" title={p.fullName}>{p.fullName}</h3>
          <div className="mt-0.5 flex items-center gap-1.5 truncate text-[12.5px] text-slate-600"><Flag country={p.country} className="h-3 w-[18px]" /><span className="truncate">{p.country}</span><span className="text-slate-500">·</span><span>{p.age}y</span></div>
          <div className="mt-0.5 truncate text-[12px] text-slate-500">{roleLabel(p)}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 px-3.5 text-[11px] text-slate-500">
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{p.battingStyle}</span>
        <span className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{bowlingLabel(p.bowlingStyle)}</span>
      </div>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-3.5 py-2.5 mt-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1">
          <span title="Reserve (base) price" className={`shrink-0 rounded-md px-1 py-px font-display text-[15px] font-extrabold leading-tight ring-1 ${p.basePriceLakh >= 200 ? 'bg-blue-600 text-white ring-blue-600' : 'bg-blue-50 text-blue-700 ring-blue-200'}`}>{priceLabel(p.basePriceLakh)}</span>
          <StatusBadge status={p.status} />
          {tier && <FeaturedBadge tier={tier} />}
          <TeamBadge team={p.ipl2026Team} />
        </div>
        <CardActions p={p} />
      </div>
    </motion.article>
  );
}

export default memo(PlayerCardImpl);
