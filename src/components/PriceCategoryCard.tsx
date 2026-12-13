import { Link } from 'react-router-dom';
import { priceLabel, priceCrore } from '../lib/format';
import type { Player } from '../types';

export default function PriceCategoryCard({ lakh, players, total, active = false }: { lakh: number; players: Player[]; total: number; active?: boolean }) {
  const capped = players.filter((p) => p.status === 'Capped').length;
  const premium = lakh >= 200;
  return (
    <Link to={`/prices/${lakh}`} aria-current={active ? 'page' : undefined}
      className={`group relative block overflow-hidden rounded-xl p-4 shadow-sm ring-1 transition hover:shadow-md ${active ? 'bg-blue-50 ring-2 ring-blue-500' : premium ? 'bg-white ring-amber-300 hover:ring-amber-400' : 'bg-white ring-slate-200 hover:ring-blue-300'}`}>
      <div className={`font-display text-3xl font-extrabold ${premium ? 'text-amber-600' : active ? 'text-blue-700' : 'text-slate-900'}`}>{priceLabel(lakh)}</div>
      <div className="text-[12px] text-slate-500">{lakh} Lakh · {priceCrore(lakh)}</div>
      <div className="mt-3 flex items-end justify-between">
        <div><span className="font-display text-2xl font-bold text-slate-900">{players.length}</span> <span className="text-[12px] text-slate-500">players</span></div>
        <div className="text-[11.5px] text-slate-500">{capped} capped · {((players.length / total) * 100).toFixed(0)}%</div>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${premium ? 'bg-amber-500' : 'bg-blue-600'}`} style={{ width: `${(players.length / total) * 100}%` }} /></div>
    </Link>
  );
}
