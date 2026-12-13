import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { UserCheck, Download, Search, X } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import RetainedPlayerTable from '../components/RetainedPlayerTable';
import { SourceNote } from '../components/RetentionBits';
import { retainedPlayers } from '../data/retentions';
import { dataSources, franchises } from '../data/franchises';
import { retentionTotals as T } from '../lib/retentions';
import { priceCrore } from '../lib/format';
import { downloadRetainedCSV } from '../lib/csv';
import type { FranchiseCode } from '../types';

type Origin = 'all' | 'indian' | 'overseas';
type SortKey = 'salary' | 'name' | 'franchise';
const ORDER = franchises.map((f) => f.code);

export default function RetainedPlayersPage() {
  const [sp] = useSearchParams();
  const initialTeam = sp.get('team')?.toUpperCase();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [teams, setTeams] = useState<FranchiseCode[]>(() => ORDER.filter((c) => c === initialTeam));
  const [origin, setOrigin] = useState<Origin>('all');
  const [tradedOnly, setTradedOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>('salary');

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const l = retainedPlayers.filter((p) =>
      (!s || p.name.toLowerCase().includes(s)) &&
      (teams.length === 0 || teams.includes(p.franchise)) &&
      (origin === 'all' || (origin === 'overseas') === p.isOverseas) &&
      (!tradedOnly || p.isTraded));
    const byTeam = (a: typeof l[number], b: typeof l[number]) => ORDER.indexOf(a.franchise) - ORDER.indexOf(b.franchise) || a.pdfOrder - b.pdfOrder;
    return [...l].sort(sort === 'salary' ? (a, b) => b.salaryLakh - a.salaryLakh || byTeam(a, b) : sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : byTeam);
  }, [q, teams, origin, tradedOnly, sort]);

  const active = q || teams.length || origin !== 'all' || tradedOnly;
  const reset = () => { setQ(''); setTeams([]); setOrigin('all'); setTradedOnly(false); };
  const salary = list.reduce((a, p) => a + p.salaryLakh, 0);
  const chip = (on: boolean) => `rounded-xl px-3 py-1.5 text-[12.5px] font-semibold ring-1 transition ${on ? 'bg-blue-100 text-blue-700 ring-blue-300' : 'bg-slate-50 text-slate-600 ring-slate-200 hover:bg-slate-100'}`;

  return (
    <div>
      <PageHeader kicker="Retentions 2027" title="Retained Players" icon={<UserCheck className="h-8 w-8 text-green-700" />}
        subtitle={<>Every player on the official 2027 retention list: <b className="text-slate-700">{T.retained}</b> players, {T.overseas} overseas, {T.traded} traded. Only the details the official PDF prints are shown; these players are not in the 282-player auction list.</>}
        actions={<button type="button" className="btn-ghost" onClick={() => downloadRetainedCSV(list, 'ipl2027-retained-players')}><Download className="h-4 w-4" /> CSV</button>} />

      <div className="glass mb-4 space-y-3 rounded-xl p-4 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name…" aria-label="Search retained players"
              className="w-full rounded-lg bg-white py-2 pl-9 pr-3 text-[13.5px] text-slate-900 outline-none ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500" />
          </label>
          {(['all', 'indian', 'overseas'] as const).map((o) => (
            <button key={o} type="button" aria-pressed={origin === o} onClick={() => setOrigin(o)} className={chip(origin === o)}>{o === 'all' ? 'All' : o === 'indian' ? 'Indian' : 'Overseas'}</button>
          ))}
          <button type="button" aria-pressed={tradedOnly} onClick={() => setTradedOnly((t) => !t)} className={chip(tradedOnly)}>Traded only</button>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort" className="rounded-lg bg-white px-3 py-2 text-[13px] text-slate-800 ring-1 ring-slate-300 outline-none focus:ring-2 focus:ring-blue-500">
            <option value="salary">Highest salary</option><option value="name">Name A–Z</option><option value="franchise">Franchise</option>
          </select>
          {active && <button type="button" onClick={reset} className="btn-ghost"><X className="h-4 w-4" /> Reset</button>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {ORDER.map((c) => {
            const on = teams.includes(c);
            return <button key={c} type="button" aria-pressed={on} onClick={() => setTeams(on ? teams.filter((t) => t !== c) : [...teams, c])} className={chip(on)}>{c}</button>;
          })}
        </div>
      </div>

      <div className="mb-3 text-[13px] text-slate-500"><b className="text-slate-700">{list.length}</b> players · combined salaries <b className="text-blue-700">{priceCrore(salary)}</b></div>
      <RetainedPlayerTable players={list} />
      <p className="mt-3"><SourceNote source={dataSources.retentionPdf} /></p>
    </div>
  );
}
