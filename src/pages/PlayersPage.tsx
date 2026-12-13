import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { players } from '../data/players';
import type { Category } from '../lib/nav';
import { applyFilters, emptyFilters, type Filters } from '../lib/filters';
import FilterPanel from '../components/FilterPanel';
import PlayerGrid from '../components/PlayerGrid';
import { PageHeader } from '../components/Layout';
import { computeStats } from '../components/DashboardStats';

function initialFilters(sp: URLSearchParams): Filters {
  const f = emptyFilters();
  const c = sp.get('country'); if (c) f.countries = [c];
  const t = sp.get('team'); if (t) f.teams = [t];
  const q = sp.get('q'); if (q) f.q = q;
  const st = sp.get('state'); if (st) f.states = [st];
  return f;
}

export default function PlayersPage({ category }: { category: Category }) {
  const [sp] = useSearchParams();
  // Re-mount (fresh filters) whenever the category or the deep-link query changes.
  return <PlayersPageInner key={`${category.path}?${sp.toString()}`} category={category} sp={sp} />;
}

function PlayersPageInner({ category, sp }: { category: Category; sp: URLSearchParams }) {
  const base = useMemo(() => players.filter(category.filter), [category]);
  const [filters, setFilters] = useState<Filters>(() => initialFilters(sp));
  const results = useMemo(() => applyFilters(base, filters), [base, filters]);
  const s = computeStats(base);
  const Icon = category.icon;
  return (
    <div>
      <PageHeader kicker="Player database" title={category.title} icon={<Icon className="h-8 w-8 text-blue-600" />}
        subtitle={<>{category.subtitle} · <b className="text-slate-700">{base.length}</b> players · {s.capped} capped · {s.uncapped} uncapped{s.associate ? ` · ${s.associate} associate` : ''} · {s.countries} countries</>} />
      <FilterPanel base={base} filters={filters} setFilters={setFilters} results={results} exportName={category.path.slice(1)} />
      <PlayerGrid players={results} storageKey="players" />
    </div>
  );
}
