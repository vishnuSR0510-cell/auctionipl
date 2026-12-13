import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IndianRupee, MonitorPlay, Download, Info } from 'lucide-react';
import { players } from '../data/players';
import { PageHeader } from '../components/Layout';
import PriceCategoryCard from '../components/PriceCategoryCard';
import PlayerGrid from '../components/PlayerGrid';
import ChartCard from '../components/charts/ChartCard';
import { Bars } from '../components/charts/Charts';
import { ALT, GOLD } from '../components/charts/palette';
import { priceLabel, ROLE_LABEL } from '../lib/format';
import { downloadCSV } from '../lib/csv';
import { auctionSets } from '../lib/sets';
import { useNavigate } from 'react-router-dom';
import NotFound from './NotFound';

/** Price brackets are discovered from the data, never predefined. */
export const priceBrackets = () => [...new Set(players.map((p) => p.basePriceLakh))].sort((a, b) => b - a);

export default function PriceAnalysis() {
  const { lakh } = useParams();
  const nav = useNavigate();
  const brackets = priceBrackets();
  const sel = lakh !== undefined ? Number(lakh) : null;
  const list = useMemo(() => (sel === null ? [] : players.filter((p) => p.basePriceLakh === sel)), [sel]);
  if (sel !== null && !brackets.includes(sel)) return <NotFound what={`Base price “${lakh}”`} />;

  const chart = brackets.map((b) => ({ name: priceLabel(b), value: players.filter((p) => p.basePriceLakh === b).length, key: b, color: b >= 200 ? GOLD : b === sel ? ALT : undefined }));
  const roleRows = (['BATTER', 'ALL-ROUNDER', 'WICKETKEEPER', 'BOWLER'] as const).map((r) => [ROLE_LABEL[r], ...brackets.map((b) => players.filter((p) => p.basePriceLakh === b && p.specialism === r).length)]);
  const setRows = auctionSets.map((s) => {
    const ps = s.players.map((p) => p.basePriceLakh);
    return { code: s.code, min: Math.min(...ps), max: Math.max(...ps), avg: ps.reduce((a, b) => a + b, 0) / ps.length, total: ps.reduce((a, b) => a + b, 0) };
  });

  return (
    <div>
      <PageHeader kicker="Auction" title={sel === null ? 'Base Price Analysis' : `${priceLabel(sel, true)} bracket`} icon={<IndianRupee className="h-8 w-8 text-amber-600" />}
        subtitle={<>Players grouped by their registered <b className="text-slate-700">reserve price</b> — the minimum bid, not what they will sell for. {brackets.length} brackets were found in the PDF.</>}
        actions={sel !== null && <>
          <Link to={`/present/price/${sel}`} className="btn-secondary"><MonitorPlay className="h-4 w-4" /> Present</Link>
          <button type="button" className="btn-ghost" onClick={() => downloadCSV(list, `ipl2027-price-${sel}L`)}><Download className="h-4 w-4" /> CSV</button>
        </>} />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
        {brackets.map((b) => <PriceCategoryCard key={b} lakh={b} players={players.filter((p) => p.basePriceLakh === b)} total={players.length} active={b === sel} />)}
      </div>

      {sel === null ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Players per base-price bracket" subtitle="Click a bar to open the bracket · gold = ₹2 Cr" table={{ head: ['Reserve', 'Players'], rows: chart.map((c) => [c.name, c.value]) }}>
            <Bars data={chart} onSelect={(d) => nav(`/prices/${d.key}`)} />
          </ChartCard>
          <div className="glass overflow-x-auto rounded-xl p-5">
            <h3 className="font-display text-[16px] font-bold text-slate-900">Role × base price</h3>
            <p className="mb-3 text-[12.5px] text-slate-500">Number of players in each role at each reserve price</p>
            <table className="w-full text-[13px]">
              <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-500"><th className="py-1.5 pr-2">Role</th>{brackets.map((b) => <th key={b} className="py-1.5 pr-2 text-right">{priceLabel(b)}</th>)}</tr></thead>
              <tbody>{roleRows.map((r) => <tr key={r[0]} className="border-t border-slate-200">{r.map((c, i) => <td key={i} className={`py-2 pr-2 ${i ? 'text-right' : ''} ${i && c ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{i && !c ? '·' : c}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <div className="glass overflow-x-auto rounded-xl p-5 lg:col-span-2">
            <h3 className="font-display text-[16px] font-bold text-slate-900">Set-wise base-price distribution</h3>
            <p className="mb-3 text-[12.5px] text-slate-500">Minimum, average and maximum reserve within each auction set</p>
            <div className="space-y-1.5">
              {setRows.map((s) => (
                <Link key={s.code} to={`/sets/${s.code}`} className="grid grid-cols-[64px_1fr_150px] items-center gap-3 rounded-lg px-1 py-0.5 text-[12.5px] hover:bg-slate-50">
                  <span className="font-mono font-bold text-violet-700">{s.code}</span>
                  <span className="relative h-3 rounded-full bg-slate-100">
                    <span className="absolute top-0 h-3 rounded-full bg-gradient-to-r from-blue-600 to-sky-500" style={{ left: `${(s.min / 200) * 100}%`, width: `${Math.max(((s.max - s.min) / 200) * 100, 1.5)}%` }} />
                    <span className="absolute top-[-2px] h-4 w-0.5 bg-white" style={{ left: `${(s.avg / 200) * 100}%` }} title={`Average ${s.avg.toFixed(1)} L`} />
                  </span>
                  <span className="text-right text-slate-600">{s.min === s.max ? priceLabel(s.min) : `${priceLabel(s.min)} – ${priceLabel(s.max)}`}</span>
                </Link>
              ))}
            </div>
            <p className="mt-2 text-[11.5px] text-slate-500">Scale 0 – ₹2 Cr. White tick = set average.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-4 flex items-start gap-2 rounded-xl bg-blue-50 px-4 py-3 text-[13px] text-blue-700 ring-1 ring-blue-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span><b>{list.length}</b> players registered at {priceLabel(sel, true)} ({sel} Lakh) · {list.filter((p) => p.status === 'Capped').length} capped · {list.filter((p) => p.status !== 'Capped').length} uncapped/associate · {new Set(list.map((p) => p.country)).size} countries · {new Set(list.map((p) => p.setCode)).size} sets. This is a reserve price, not a purchase price.</span>
          </div>
          <PlayerGrid players={list} storageKey="price" />
        </>
      )}
    </div>
  );
}
