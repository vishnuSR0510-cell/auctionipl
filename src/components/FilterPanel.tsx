import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Search, SlidersHorizontal, X, Download, Printer } from 'lucide-react';
import type { Player } from '../types';
import { activeFilterCount, emptyFilters, SORT_LABEL, type Filters, type SortKey } from '../lib/filters';
import { countBy } from '../lib/stats';
import { priceLabel, ROLE_LABEL, TEAMS } from '../lib/format';
import { auctionSets } from '../lib/sets';
import { downloadCSV } from '../lib/csv';

interface Opt { value: string; label: string; count: number }

function MultiSelect({ label, options, selected, onChange }: { label: string; options: Opt[]; selected: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  if (options.length <= 1 && selected.length === 0) return null;
  const shown = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium ring-1 transition ${selected.length ? 'bg-blue-50 text-blue-700 ring-blue-300' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50 hover:ring-slate-300'}`}>
        {label}{selected.length > 0 && <span className="rounded-full bg-blue-600 px-1.5 text-[10.5px] font-bold text-white">{selected.length}</span>}
        <ChevronDown className={`h-3.5 w-3.5 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute left-0 z-40 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg shadow-slate-900/10">
          {options.length > 8 && (
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find ${label.toLowerCase()}…`}
              className="mb-2 w-full rounded-lg bg-white px-2.5 py-1.5 text-[13px] text-slate-900 outline-none ring-1 ring-slate-200 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500" />
          )}
          <div className="max-h-64 overflow-y-auto pr-1">
            {shown.map((o) => {
              const on = selected.includes(o.value);
              return (
                <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-slate-700 hover:bg-blue-50">
                  <input type="checkbox" checked={on} onChange={() => onChange(on ? selected.filter((s) => s !== o.value) : [...selected, o.value])} className="accent-blue-600" />
                  <span className="flex-1 truncate">{o.label}</span><span className="text-[11px] text-slate-500">{o.count}</span>
                </label>
              );
            })}
            {shown.length === 0 && <div className="px-2 py-3 text-center text-xs text-slate-500">No options</div>}
          </div>
          {selected.length > 0 && <button type="button" onClick={() => onChange([])} className="mt-1 w-full rounded-lg px-2 py-1.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-900">Clear {label.toLowerCase()}</button>}
        </div>
      )}
    </div>
  );
}

function opts(list: Player[], key: (p: Player) => string | number | null, label: (k: string) => string = (k) => k, sort?: (a: Opt, b: Opt) => number): Opt[] {
  const o = countBy(list, key).map(({ key, count }) => ({ value: String(key), label: label(String(key)), count }));
  return o.sort(sort ?? ((a, b) => a.label.localeCompare(b.label)));
}

export default function FilterPanel({ base, filters, setFilters, results, exportName, extra }: {
  base: Player[]; filters: Filters; setFilters: (f: Filters) => void; results: Player[]; exportName: string; extra?: ReactNode;
}) {
  const resultCount = results.length;
  const f = filters;
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters({ ...f, [k]: v });
  const setOrder = useMemo(() => new Map(auctionSets.map((s, i) => [s.code, i])), []);
  const o = useMemo(() => ({
    roles: opts(base, (p) => p.specialism, (k) => ROLE_LABEL[k as Player['specialism']] ?? k),
    countries: opts(base, (p) => p.country, undefined, (a, b) => b.count - a.count),
    states: opts(base, (p) => p.stateAssociation ?? '__none', (k) => (k === '__none' ? 'Not listed (overseas)' : k)),
    sets: opts(base, (p) => p.setCode, undefined, (a, b) => setOrder.get(a.value)! - setOrder.get(b.value)!),
    prices: opts(base, (p) => p.basePriceLakh, (k) => priceLabel(Number(k)), (a, b) => Number(b.value) - Number(a.value)),
    statuses: opts(base, (p) => p.status),
    teams: opts(base, (p) => p.ipl2026Team ?? '__none', (k) => (k === '__none' ? 'Not listed' : `${k} — ${TEAMS[k]?.name ?? ''}`)),
    batting: opts(base, (p) => p.battingStyle, (k) => (k === 'LHB' ? 'Left-hand (LHB)' : 'Right-hand (RHB)')),
    bowlTypes: opts(base, (p) => p.bowlingType ?? '__none', (k) => (k === '__none' ? 'Not listed' : k)),
    bowlCats: opts(base, (p) => p.bowlingCategory ?? '__none', (k) => (k === '__none' ? 'Not listed' : k)),
  }), [base, setOrder]);
  const ages = useMemo(() => base.map((p) => p.age), [base]);
  const minAge = Math.min(...ages), maxAge = Math.max(...ages);
  const active = activeFilterCount(f);
  const [showMore, setShowMore] = useState(false);

  return (
    <div className="glass relative z-30 -mx-1 mb-5 lg:sticky lg:top-0 rounded-xl p-3 sm:p-4 no-print">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={f.q} onChange={(e) => set('q', e.target.value)} placeholder="Search player, country, set code, state, team…" aria-label="Search players"
            className="w-full rounded-lg bg-white py-2.5 pl-9 pr-9 text-[14px] text-slate-900 outline-none ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500" />
          {f.q && <button type="button" onClick={() => set('q', '')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-900"><X className="h-4 w-4" /></button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={f.sort} onChange={(e) => set('sort', e.target.value as SortKey)} aria-label="Sort players"
            className="rounded-lg bg-white px-3 py-2 text-[13px] text-slate-700 ring-1 ring-slate-300 outline-none focus:ring-2 focus:ring-blue-500">
            {Object.entries(SORT_LABEL).map(([k, v]) => <option key={k} value={k}>Sort: {v}</option>)}
          </select>
          <button type="button" onClick={() => setShowMore((s) => !s)} className="btn-ghost lg:hidden"><SlidersHorizontal className="h-4 w-4" /> Filters{active ? ` (${active})` : ''}</button>
          {extra}
        </div>
      </div>
      <div className={`${showMore ? 'flex' : 'hidden'} mt-3 flex-wrap items-center gap-2 lg:flex`}>
        <MultiSelect label="Role" options={o.roles} selected={f.roles} onChange={(v) => set('roles', v)} />
        <MultiSelect label="Bowling type" options={o.bowlTypes} selected={f.bowlingTypes} onChange={(v) => set('bowlingTypes', v)} />
        <MultiSelect label="Bowling style" options={o.bowlCats} selected={f.bowlingCats} onChange={(v) => set('bowlingCats', v)} />
        <MultiSelect label="Batting" options={o.batting} selected={f.batting} onChange={(v) => set('batting', v)} />
        <MultiSelect label="Country" options={o.countries} selected={f.countries} onChange={(v) => set('countries', v)} />
        <MultiSelect label="State" options={o.states} selected={f.states} onChange={(v) => set('states', v)} />
        <MultiSelect label="Set" options={o.sets} selected={f.setCodes} onChange={(v) => set('setCodes', v)} />
        <MultiSelect label="Base price" options={o.prices} selected={f.prices.map(String)} onChange={(v) => set('prices', v.map(Number))} />
        <MultiSelect label="Status" options={o.statuses} selected={f.statuses} onChange={(v) => set('statuses', v)} />
        <MultiSelect label="IPL 2026 team" options={o.teams} selected={f.teams} onChange={(v) => set('teams', v)} />
        <div className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-[13px] text-slate-600 ring-1 ring-slate-200">
          Age
          <input type="number" min={minAge} max={maxAge} value={f.ageMin ?? ''} placeholder={String(minAge)} aria-label="Minimum age"
            onChange={(e) => set('ageMin', e.target.value === '' ? null : Number(e.target.value))}
            className="w-12 rounded bg-white px-1.5 py-0.5 text-center text-slate-900 outline-none ring-1 ring-slate-200" />
          –
          <input type="number" min={minAge} max={maxAge} value={f.ageMax ?? ''} placeholder={String(maxAge)} aria-label="Maximum age"
            onChange={(e) => set('ageMax', e.target.value === '' ? null : Number(e.target.value))}
            className="w-12 rounded bg-white px-1.5 py-0.5 text-center text-slate-900 outline-none ring-1 ring-slate-200" />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
        <div className="text-[13px] text-slate-600" aria-live="polite">
          <span className="font-display text-lg font-extrabold text-slate-900">{resultCount}</span> of {base.length} players
          {active > 0 && <span className="text-slate-500"> · {active} filter{active > 1 ? 's' : ''} active</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          {active > 0 && <button type="button" onClick={() => setFilters({ ...emptyFilters(), sort: f.sort })} className="btn-ghost text-red-600 hover:text-red-700"><X className="h-4 w-4" /> Clear all filters</button>}
          <ExportButtons exportName={exportName} results={results} />
        </div>
      </div>
    </div>
  );
}

function ExportButtons({ exportName, results }: { exportName: string; results: Player[] }) {
  return (
    <>
      <button type="button" className="btn-ghost" onClick={() => downloadCSV(results, `ipl2027-${exportName}`)} title="Download the players currently shown as CSV"><Download className="h-4 w-4" /> CSV</button>
      <button type="button" className="btn-ghost" onClick={() => window.print()} title="Print-friendly list"><Printer className="h-4 w-4" /> Print</button>
    </>
  );
}
