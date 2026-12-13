import { useRef, useState } from 'react';
import { X, ImageDown, Trash2 } from 'lucide-react';
import { toPng } from 'html-to-image';
import type { Player } from '../types';
import PlayerAvatar from './PlayerAvatar';
import Flag from './Flag';
import { StatusBadge, SetBadge, TeamBadge } from './Badges';
import { battingLabel, bowlingLabel, dash, priceLabel, ROLE_LABEL, roleLabel } from '../lib/format';
import { useStore, MAX_COMPARE } from '../lib/store';
import { players as all } from '../data/players';
import PlayerPicker from './PlayerPicker';
import Logo from './Logo';

type Row = { label: string; get: (p: Player) => React.ReactNode; num?: (p: Player) => number | null };
const ROWS: Row[] = [
  { label: 'Country', get: (p) => <span className="inline-flex items-center gap-2"><Flag country={p.country} />{p.country}</span> },
  { label: 'Age', get: (p) => p.age },
  { label: 'Role', get: (p) => `${ROLE_LABEL[p.specialism]}${p.specialism === 'BOWLER' ? ` (${roleLabel(p)})` : ''}` },
  { label: 'Batting style', get: (p) => battingLabel(p.battingStyle) },
  { label: 'Bowling style', get: (p) => bowlingLabel(p.bowlingStyle) },
  { label: 'Test caps', get: (p) => dash(p.testCaps), num: (p) => p.testCaps },
  { label: 'ODI caps', get: (p) => dash(p.odiCaps), num: (p) => p.odiCaps },
  { label: 'T20I caps', get: (p) => dash(p.t20iCaps), num: (p) => p.t20iCaps },
  { label: 'IPL appearances', get: (p) => dash(p.iplAppearances), num: (p) => p.iplAppearances },
  { label: 'IPL 2026 team', get: (p) => (p.ipl2026Team ? <TeamBadge team={p.ipl2026Team} long /> : '—') },
  { label: 'IPL 2026 matches', get: (p) => dash(p.ipl2026Matches), num: (p) => p.ipl2026Matches },
  { label: 'Status', get: (p) => <StatusBadge status={p.status} /> },
  { label: 'Auction set', get: (p) => <SetBadge code={p.setCode} /> },
  { label: 'Base (reserve) price', get: (p) => <span className="font-display text-lg font-extrabold text-blue-700">{priceLabel(p.basePriceLakh)}</span>, num: (p) => p.basePriceLakh },
];

/** Side-by-side comparison of 2–3 players using PDF values only (no invented ratings). */
export default function PlayerComparison() {
  const { compare, toggleCompare, removeCompare, clearCompare, openProfile } = useStore();
  const sel = compare.map((id) => all.find((p) => p.id === id)).filter((p): p is Player => !!p);
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  const exportImg = async () => {
    if (!ref.current) return;
    setBusy(true);
    try {
      const url = await toPng(ref.current, { pixelRatio: 2, backgroundColor: '#FFFFFF', filter: (n) => !(n instanceof HTMLElement && n.dataset.noexport === 'true') });
      const a = document.createElement('a');
      a.href = url; a.download = `ipl2027-compare-${sel.map((p) => p.surname.toLowerCase().replace(/\W+/g, '-')).join('-vs-')}.png`; a.click();
    } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between no-print">
        <PlayerPicker onPick={(p) => toggleCompare(p.id)} exclude={compare} disabled={compare.length >= MAX_COMPARE} />
        <div className="flex gap-2">
          <button type="button" className="btn-secondary" disabled={sel.length < 2 || busy} onClick={exportImg}><ImageDown className="h-4 w-4" />{busy ? 'Rendering…' : 'Export as image'}</button>
          {sel.length > 0 && <button type="button" className="btn-ghost text-rose-700" onClick={clearCompare}><Trash2 className="h-4 w-4" /> Clear</button>}
        </div>
      </div>
      {sel.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-10 text-center text-slate-500">
          Pick 2 or 3 players with the search box above, or use the <b className="text-slate-700">compare</b> button on any player card.
        </div>
      ) : (
        <div ref={ref} className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="mb-4 flex items-center justify-between"><Logo /><span className="text-[12px] text-slate-500">Player comparison · source: IPL 2027 auction list (3 Dec 2026)</span></div>
          <table className="w-full min-w-[620px] border-separate border-spacing-0 text-[14px]">
            <thead>
              <tr>
                <th className="w-44" />
                {sel.map((p) => (
                  <th key={p.id} className="px-3 pb-4 align-bottom">
                    <div className="relative flex flex-col items-center text-center">
                      <button type="button" data-noexport="true" onClick={() => removeCompare(p.id)} aria-label={`Remove ${p.fullName}`} className="absolute right-0 top-0 grid h-7 w-7 place-items-center rounded-full bg-slate-100 text-slate-700 hover:bg-rose-100 hover:text-rose-600"><X className="h-4 w-4" /></button>
                      <PlayerAvatar player={p} className="h-28 w-24" textSize="text-3xl" />
                      <button type="button" onClick={() => openProfile(p.id)} className="mt-2 font-display text-lg font-extrabold leading-tight text-slate-900 hover:underline">{p.fullName}</button>
                    </div>
                  </th>
                ))}
                {sel.length < MAX_COMPARE && <th className="px-3 align-middle text-[12px] font-normal text-slate-500" data-noexport="true">Add up to {MAX_COMPARE - sel.length} more</th>}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => {
                const nums = r.num ? sel.map((p) => r.num!(p)) : [];
                const max = nums.length > 1 ? Math.max(...nums.map((n) => n ?? -1)) : null;
                return (
                  <tr key={r.label}>
                    <th className="border-t border-slate-200 py-2.5 pr-3 text-left text-[12px] font-semibold uppercase tracking-wider text-slate-500">{r.label}</th>
                    {sel.map((p, i) => (
                      <td key={p.id} className={`border-t border-slate-200 px-3 py-2.5 text-center text-slate-900 ${max !== null && max > 0 && nums[i] === max && nums.filter((n) => n === max).length < sel.length ? 'font-bold text-blue-700' : ''}`}>
                        {r.get(p)}{max !== null && max > 0 && nums[i] === max && nums.filter((n) => n === max).length < sel.length && <span className="ml-1 text-[10px] text-blue-600">▲</span>}
                      </td>
                    ))}
                    {sel.length < MAX_COMPARE && <td className="border-t border-slate-200" data-noexport="true" />}
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-[11.5px] text-slate-500">▲ marks the highest value in a numeric row. “—” means the PDF cell is blank (unavailable), not zero. Prices are reserve prices.</p>
        </div>
      )}
    </div>
  );
}
