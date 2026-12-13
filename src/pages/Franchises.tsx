import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Shield, ChevronLeft, ChevronRight, Download, Search } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import FranchiseCard from '../components/FranchiseCard';
import RetainedPlayerTable from '../components/RetainedPlayerTable';
import { DiscrepancyCallout, RosterChangeCallout, SourceNote, StatTile } from '../components/RetentionBits';
import { rosterChanges } from '../data/retentions';
import { TeamBadge } from '../components/Badges';
import TeamLogo from '../components/TeamLogo';
import { franchiseByCode, franchiseSummaries, retentionTotals as T } from '../lib/retentions';
import { dataDefinitions, dataDiscrepancies, dataSources } from '../data/franchises';
import { priceCrore, priceLabel } from '../lib/format';
import { downloadRetainedCSV } from '../lib/csv';
import NotFound from './NotFound';

export function FranchisesPage() {
  return (
    <div>
      <PageHeader kicker="Retentions 2027" title="Franchises" icon={<Shield className="h-8 w-8 text-blue-600" />}
        subtitle={<>All ten franchises after the official 2027 retentions: <b className="text-slate-700">{T.retained}</b> players retained ({T.overseas} overseas, {T.traded} traded). Remaining purses are the figures on the official auction overview page, adjusted for the trades and retirements listed below. Retained players are not part of the 282-player auction list.</>} />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4 2xl:grid-cols-7">
        <StatTile label="Retained players" value={T.retained} sub={`${T.overseas} overseas · ${T.traded} traded`} />
        <StatTile label="Player salaries" value={priceCrore(T.playerSalaryLakh)} sub={`${T.playerSalaryLakh.toLocaleString('en-IN')} lakh`} />
        <StatTile label="Retention deductions" value={priceCrore(T.retentionDeductionLakh)} sub="CSK, DC, KKR only" />
        <StatTile label="Total retention spend" value={priceCrore(T.totalRetentionSpendLakh)} sub="salaries + deductions" />
        <StatTile label="Remaining purses" value={priceCrore(T.activePurseLakh)} warn={T.purseGapLakh !== 0} sub={T.purseGapLakh !== 0 ? `${priceCrore(T.purseGapLakh)} below announcement total ${priceCrore(T.announcedPurseLakh)}${T.rosterAdjustmentLakh ? ` + ${priceCrore(T.rosterAdjustmentLakh)} from roster changes` : ''}` : undefined} />
        <StatTile label="Available slots" value={T.availableSlots} />
        <StatTile label="Overseas slots" value={T.availableOverseasSlots} />
      </div>

      {dataDiscrepancies.length > 0 && <div className="mb-6 space-y-3">{dataDiscrepancies.map((d) => <DiscrepancyCallout key={d.id} d={d} />)}</div>}
      {rosterChanges.length > 0 && <div className="mb-6 grid gap-3 lg:grid-cols-2">{rosterChanges.map((c) => <RosterChangeCallout key={c.id} c={c} />)}</div>}

      <div className="mb-8 grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-5">
        {franchiseSummaries.map((f) => <FranchiseCard key={f.code} f={f} />)}
      </div>

      <section className="mb-6">
        <h2 className="mb-3 font-display text-lg font-bold text-slate-900">All figures side by side <span className="text-[13px] font-normal text-slate-500">· money in crore (stored as whole lakh)</span></h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[880px] whitespace-nowrap text-left text-[13px]">
            <thead className="bg-slate-100 text-[11px] uppercase tracking-wider text-slate-500">
              <tr>{['Franchise', 'Retained', 'Overseas', 'Traded', 'Player salaries', 'Retention deduction', 'Total spend', 'Remaining purse', 'Slots', 'OS slots'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody>
              {franchiseSummaries.map((f) => (
                <tr key={f.code} className="border-t border-slate-100 hover:bg-blue-50">
                  <td className="px-3 py-2"><Link to={`/franchises/${f.code}`} className="inline-flex items-center gap-2.5 font-semibold text-slate-900 hover:underline"><TeamLogo code={f.code} className="h-8 w-8" />{f.name}</Link></td>
                  <td className="px-3 py-2 text-slate-700">{f.retainedCount}</td>
                  <td className="px-3 py-2 text-slate-700">{f.overseasCount}</td>
                  <td className="px-3 py-2 text-slate-600">{f.tradedCount}</td>
                  <td className="px-3 py-2 text-slate-700">{priceCrore(f.playerSalaryLakh)}</td>
                  <td className="px-3 py-2 text-slate-600">{f.retentionDeductionLakh ? priceCrore(f.retentionDeductionLakh) : '—'}</td>
                  <td className="px-3 py-2 text-slate-700">{priceCrore(f.totalRetentionSpendLakh)}</td>
                  <td className="px-3 py-2 font-bold text-blue-700">{priceCrore(f.purseLakh)}{f.discrepancies.length > 0 && <span className="ml-1 text-amber-600" title="Differs between official sources — see note above">⚠</span>}</td>
                  <td className="px-3 py-2 text-slate-700">{f.availableSlots}</td>
                  <td className="px-3 py-2 text-slate-700">{f.availableOverseasSlots}</td>
                </tr>
              ))}
              <tr className="border-t border-slate-200 font-bold text-slate-900">
                <td className="px-3 py-2">Total</td><td className="px-3 py-2">{T.retained}</td><td className="px-3 py-2">{T.overseas}</td><td className="px-3 py-2">{T.traded}</td>
                <td className="px-3 py-2">{priceCrore(T.playerSalaryLakh)}</td><td className="px-3 py-2">{priceCrore(T.retentionDeductionLakh)}</td><td className="px-3 py-2">{priceCrore(T.totalRetentionSpendLakh)}</td>
                <td className="px-3 py-2 font-semibold text-blue-700">{priceCrore(T.activePurseLakh)}</td><td className="px-3 py-2">{T.availableSlots}</td><td className="px-3 py-2">{T.availableOverseasSlots}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <SourcesPanel />
    </div>
  );
}

function SourcesPanel() {
  return (
    <section className="glass rounded-xl p-5 text-[13px] text-slate-600">
      <h2 className="mb-2 font-display text-base font-bold text-slate-900">Sources & definitions</h2>
      <ul className="space-y-1.5">
        {(['retentionPdf', 'retentionArticle', 'auctionOverview', 'auctionListArticle'] as const).map((k) => <li key={k}><SourceNote source={dataSources[k]} /></li>)}
      </ul>
      {dataDefinitions.map((d) => <p key={d.id} className="mt-3 text-[12.5px] text-slate-500"><b className="text-slate-700">{d.title}.</b> {d.note}</p>)}
      <p className="mt-2 text-[12.5px] text-slate-500">Available slots are the official per-team figures from the retention announcement (they total 66, including 25 overseas, as the auction-list announcement states).</p>
    </section>
  );
}

type SortKey = 'pdf' | 'salary' | 'name';

export function FranchiseDetail() {
  const { code = '' } = useParams();
  const f = franchiseByCode(code);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortKey>('salary');
  const list = useMemo(() => {
    if (!f) return [];
    const s = q.trim().toLowerCase();
    const l = f.players.filter((p) => !s || p.name.toLowerCase().includes(s));
    return [...l].sort(sort === 'salary' ? (a, b) => b.salaryLakh - a.salaryLakh || a.pdfOrder - b.pdfOrder : sort === 'name' ? (a, b) => a.name.localeCompare(b.name) : (a, b) => a.pdfOrder - b.pdfOrder);
  }, [f, q, sort]);
  if (!f) return <NotFound what={`Franchise “${code}”`} />;
  const i = franchiseSummaries.indexOf(f);
  const prev = franchiseSummaries[i - 1], next = franchiseSummaries[i + 1];
  const top = [...f.players].sort((a, b) => b.salaryLakh - a.salaryLakh)[0];

  return (
    <div>
      <div className="mb-4 flex items-center justify-between text-[13px] no-print">
        <Link to="/franchises" className="text-slate-500 hover:text-slate-900">← All franchises</Link>
        <div className="flex gap-2">
          {prev && <Link to={`/franchises/${prev.code}`} className="btn-ghost"><ChevronLeft className="h-4 w-4" />{prev.code}</Link>}
          {next && <Link to={`/franchises/${next.code}`} className="btn-ghost">{next.code}<ChevronRight className="h-4 w-4" /></Link>}
        </div>
      </div>
      <PageHeader kicker="Retentions 2027" title={f.name} icon={<TeamBadge team={f.code} />}
        subtitle={<>{f.retainedCount} retained players · highest salary {top ? `${top.name} (${priceLabel(top.salaryLakh)})` : '—'}</>}
        actions={<button type="button" className="btn-ghost" onClick={() => downloadRetainedCSV(list, `ipl2027-retained-${f.code}`)}><Download className="h-4 w-4" /> CSV</button>} />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Remaining purse" value={priceCrore(f.purseLakh)} warn={f.discrepancies.length > 0} sub={<>{f.purseLakh.toLocaleString('en-IN')} lakh · {f.purseSource.label.split(' (')[0]}{f.purseAdjustmentLakh !== 0 && <> {priceCrore(f.officialPurseLakh)} {f.purseAdjustmentLakh > 0 ? '+' : '−'} {priceCrore(Math.abs(f.purseAdjustmentLakh))} roster changes</>}</>} />
        <StatTile label="Retained players" value={f.retainedCount} sub={`${f.overseasCount} overseas · ${f.retainedCount - f.overseasCount} Indian`} />
        <StatTile label="Available slots" value={f.availableSlots} />
        <StatTile label="Overseas slots" value={f.availableOverseasSlots} />
        <StatTile label="Player salaries" value={priceCrore(f.playerSalaryLakh)} sub={`${f.playerSalaryLakh.toLocaleString('en-IN')} lakh`} />
        <StatTile label="Retention deduction" value={f.retentionDeductionLakh ? priceCrore(f.retentionDeductionLakh) : '—'} sub="separate from player salaries" />
        <StatTile label="Total retention spend" value={priceCrore(f.totalRetentionSpendLakh)} sub="salaries + deduction" />
        <StatTile label="Traded in" value={f.tradedCount} sub="marked (T) in the PDF, or traded since" />
      </div>

      {f.discrepancies.length > 0 && <div className="mb-5 space-y-3">{f.discrepancies.map((d) => <DiscrepancyCallout key={d.id} d={d} />)}</div>}
      {f.rosterChanges.length > 0 && <div className="mb-5 space-y-3">{f.rosterChanges.map((c) => <RosterChangeCallout key={c.id} c={c} />)}</div>}

      <div className="mb-3 flex flex-wrap items-center gap-2 no-print">
        <label className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search retained players…" aria-label="Search retained players"
            className="w-full rounded-lg bg-white py-2 pl-9 pr-3 text-[13.5px] text-slate-900 outline-none ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500" />
        </label>
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort" className="rounded-lg bg-white px-3 py-2 text-[13px] text-slate-800 ring-1 ring-slate-300 outline-none focus:ring-2 focus:ring-blue-500">
          <option value="salary">Highest salary</option><option value="name">Name A–Z</option><option value="pdf">PDF order</option>
        </select>
        <span className="text-[12.5px] text-slate-500">{list.length} of {f.retainedCount}</span>
      </div>
      <RetainedPlayerTable players={list} showFranchise={false} />
      <p className="mt-3"><SourceNote source={dataSources.retentionPdf} /></p>
    </div>
  );
}
