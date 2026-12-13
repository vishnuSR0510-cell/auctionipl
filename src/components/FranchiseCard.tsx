import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import type { FranchiseSummary } from '../lib/retentions';
import { priceCrore, TEAMS } from '../lib/format';
import { TeamBadge } from './Badges';
import TeamLogo from './TeamLogo';

export default function FranchiseCard({ f }: { f: FranchiseSummary }) {
  const flagged = f.discrepancies.length > 0;
  return (
    <Link to={`/franchises/${f.code}`} className="glass group @container relative flex flex-col overflow-hidden rounded-xl p-4 pt-5 transition hover:border-blue-300 hover:shadow-md">
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: TEAMS[f.code]?.color ?? '#334155' }} />
      <div className="flex items-center gap-3">
        <TeamLogo code={f.code} className="h-14 w-14 transition group-hover:scale-105" />
        <div className="min-w-0">
          <TeamBadge team={f.code} />
          <div className="mt-1 font-display text-[15px] font-bold leading-tight text-slate-900">{f.name}</div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-2">
        <div className="flex items-center gap-1 whitespace-nowrap font-display text-2xl font-extrabold text-slate-900">
          {flagged && <AlertTriangle className="h-4 w-4 text-amber-600" aria-label="Purse figures differ between official sources" />}
          {priceCrore(f.purseLakh)}
        </div>
        <div className="text-[11px] text-slate-500">remaining purse</div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-1.5 text-center @[15rem]:grid-cols-4">
        {[['Retained', f.retainedCount], ['Overseas', f.overseasCount], ['Slots', f.availableSlots], ['OS slots', f.availableOverseasSlots]].map(([l, v]) => (
          <div key={l} className="min-w-0 rounded-lg border border-slate-100 bg-slate-50 px-0.5 py-2">
            <dd className="font-display text-lg font-extrabold text-slate-900">{v}</dd>
            <dt className="whitespace-nowrap text-[10px] uppercase tracking-wide text-slate-500">{l}</dt>
          </div>
        ))}
      </dl>
      <div className="flex-1" aria-hidden />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 border-t border-slate-200 pt-2.5 text-[12px] text-slate-500">
        <span className="whitespace-nowrap">Player salaries {priceCrore(f.playerSalaryLakh)}</span>
        {f.retentionDeductionLakh > 0 && <span className="whitespace-nowrap">+ deduction {priceCrore(f.retentionDeductionLakh)}</span>}
      </div>
    </Link>
  );
}
