import type { Player } from '../types';
import { TEAMS } from '../lib/format';

export function StatusBadge({ status, size = 'sm' }: { status: Player['status']; size?: 'sm' | 'md' }) {
  const cls = status === 'Capped' ? 'bg-blue-50 text-blue-700 ring-blue-200'
    : status === 'Associate' ? 'bg-teal-50 text-teal-700 ring-teal-200'
    : 'bg-slate-100 text-slate-700 ring-slate-200';
  return <span className={`inline-flex items-center rounded-full font-semibold ring-1 ${cls} ${size === 'md' ? 'px-3 py-1 text-xs' : 'px-2 py-0.5 text-[10.5px]'}`}>{status}</span>;
}

export function SetBadge({ code }: { code: string }) {
  return <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-700 ring-1 ring-slate-200">{code}</span>;
}

export function TeamBadge({ team, long = false }: { team: string | null; long?: boolean }) {
  if (!team) return null;
  const t = TEAMS[team];
  return (
    <span className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] font-bold" style={{ background: t?.color ?? '#334155', color: t?.text ?? '#fff' }} title={t?.name ?? team}>
      {long && t ? t.name : team}
    </span>
  );
}

export function FeaturedBadge({ tier }: { tier: 1 | 2 }) {
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10.5px] font-bold ring-1 ${tier === 1 ? 'bg-amber-100 text-amber-700 ring-amber-300' : 'bg-amber-50 text-amber-700 ring-amber-200'}`}
      title="Auction Hub featured selection — not an official IPL marquee designation">
      ★ {tier === 1 ? 'Headliner' : 'Featured'}
    </span>
  );
}
