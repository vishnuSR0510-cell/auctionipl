import type { Player } from '../types';
import Flag from './Flag';
import { SetBadge, StatusBadge, TeamBadge } from './Badges';
import { dash, priceLabel, roleLabel, bowlingLabel } from '../lib/format';
import { useStore } from '../lib/store';
import { Heart } from 'lucide-react';

export default function PlayerTable({ players }: { players: Player[] }) {
  const { openProfile, shortlist, toggleShortlist } = useStore();
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[900px] text-left text-[13px]">
        <thead className="sticky top-0 bg-slate-100 text-[11px] uppercase tracking-wider text-slate-500">
          <tr>
            {['#', 'Player', 'Country', 'Age', 'Role', 'Bat', 'Bowling', 'Set', 'Status', 'IPL', '2026', 'Reserve', ''].map((h, i) => (
              <th key={i} className="px-3 py-2.5 font-semibold">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {players.map((p) => (
            <tr key={p.id} onClick={() => openProfile(p.id)} className="cursor-pointer border-t border-slate-100 hover:bg-blue-50">
              <td className="px-3 py-2 font-mono text-slate-500">{p.sr}</td>
              <td className="px-3 py-2 font-semibold text-slate-900">{p.fullName}</td>
              <td className="px-3 py-2"><span className="inline-flex items-center gap-1.5 text-slate-600"><Flag country={p.country} className="h-3 w-[18px]" />{p.country}</span></td>
              <td className="px-3 py-2 text-slate-600">{p.age}</td>
              <td className="px-3 py-2 text-slate-600">{roleLabel(p)}</td>
              <td className="px-3 py-2 text-slate-600">{p.battingStyle}</td>
              <td className="px-3 py-2 text-slate-500">{bowlingLabel(p.bowlingStyle)}</td>
              <td className="px-3 py-2"><SetBadge code={p.setCode} /></td>
              <td className="px-3 py-2"><StatusBadge status={p.status} /></td>
              <td className="px-3 py-2 text-slate-600">{dash(p.iplAppearances)}</td>
              <td className="px-3 py-2">{p.ipl2026Team ? <TeamBadge team={p.ipl2026Team} /> : <span className="text-slate-500">—</span>}</td>
              <td className="px-3 py-2 font-bold text-blue-700">{priceLabel(p.basePriceLakh)}</td>
              <td className="px-3 py-2 no-print" onClick={(e) => e.stopPropagation()}>
                <button type="button" title="Toggle shortlist" onClick={() => toggleShortlist(p.id)} className={shortlist.includes(p.id) ? 'text-rose-600' : 'text-slate-500 hover:text-slate-900'}>
                  <Heart className="h-4 w-4" fill={shortlist.includes(p.id) ? 'currentColor' : 'none'} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
