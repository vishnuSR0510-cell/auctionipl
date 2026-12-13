import type { ReactNode } from 'react';
import { AlertTriangle, ArrowLeftRight, ExternalLink, LogOut } from 'lucide-react';
import type { DataDiscrepancy, DataSource, RosterChange } from '../types';
import { dataSources } from '../data/franchises';
import { dateLabel, priceCrore } from '../lib/format';

export function StatTile({ label, value, sub, warn }: { label: string; value: ReactNode; sub?: ReactNode; warn?: boolean }) {
  return (
    <div className={`glass rounded-xl p-4 ${warn ? 'ring-1 ring-amber-300' : ''}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</div>
      <div className="mt-1 flex items-center gap-1.5 font-display text-xl font-extrabold text-slate-900">{value}{warn && <AlertTriangle className="h-4 w-4 text-amber-600" />}</div>
      {sub && <div className="mt-0.5 text-[11.5px] text-slate-500">{sub}</div>}
    </div>
  );
}

export function OverseasBadge() {
  return <span className="inline-flex items-center rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-semibold text-sky-700 ring-1 ring-sky-200" title="Marked * (overseas) in the official retention PDF">Overseas</span>;
}

export function TradedBadge() {
  return <span className="inline-flex items-center rounded-full bg-fuchsia-50 px-2 py-0.5 text-[10.5px] font-semibold text-fuchsia-700 ring-1 ring-fuchsia-200" title="Marked (T) in the official retention PDF. The previous franchise is not printed.">Traded</span>;
}

export function SourceLink({ source }: { source: DataSource }) {
  return (
    <a href={source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-700 hover:underline">
      {source.label}<ExternalLink className="h-3 w-3" />
    </a>
  );
}

/** "Source · retrieved 4 Dec 2026" line. */
export function SourceNote({ source }: { source: DataSource }) {
  return (
    <span className="text-[12px] text-slate-500">
      <SourceLink source={source} />
      {source.publishedOn && <> · published {dateLabel(source.publishedOn)}</>} · retrieved {dateLabel(source.retrievedOn)}
    </span>
  );
}

/** One post-retention squad change (trade or retirement) and what it does to the purses. */
export function RosterChangeCallout({ c }: { c: RosterChange }) {
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-[13.5px] text-blue-900">
      <div className="mb-1 flex items-center gap-2 font-bold text-blue-700">
        {c.type === 'trade' ? <ArrowLeftRight className="h-4 w-4" /> : <LogOut className="h-4 w-4" />}{c.title}
      </div>
      <ul className="ml-6 list-disc space-y-0.5 text-[13px]">
        {c.type === 'retirement'
          ? <li>{c.name} removed from {c.franchise}; <b>{priceCrore(c.salaryLakh)}</b> added back to the {c.franchise} purse{c.effectiveOn && <> · effective {dateLabel(c.effectiveOn)}</>}</li>
          : c.moves.map((m) => <li key={m.playerId}>{m.name}: {m.from} → {m.to} at <b>{priceCrore(m.newSalaryLakh)}</b>{m.newSalaryLakh !== m.oldSalaryLakh && <> (was {priceCrore(m.oldSalaryLakh)})</>}</li>)}
      </ul>
      <p className="mt-2 text-[12.5px] text-blue-800">{c.note} Source: {c.evidence} Recorded {dateLabel(c.recordedOn)}.</p>
    </div>
  );
}

export function DiscrepancyCallout({ d }: { d: DataDiscrepancy }) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-[13.5px] text-amber-900">
      <div className="mb-1 flex items-center gap-2 font-bold text-amber-700"><AlertTriangle className="h-4 w-4" />{d.title}</div>
      <ul className="ml-6 list-disc space-y-0.5 text-[13px]">
        <li><b>Active: {priceCrore(d.activeValueLakh)}</b> — {dataSources[d.activeSource].label} (retrieved {dateLabel(dataSources[d.activeSource].retrievedOn)})</li>
        <li>Conflicting: {priceCrore(d.conflictingValueLakh)} — {d.conflictingSources.map((s) => dataSources[s].label).join('; ')}</li>
        <li>Difference: {priceCrore(d.conflictingValueLakh - d.activeValueLakh)}</li>
      </ul>
      <p className="mt-2 text-[12.5px] text-amber-800">{d.resolution} {d.note}</p>
    </div>
  );
}
