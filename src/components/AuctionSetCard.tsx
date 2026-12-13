import { Link } from 'react-router-dom';
import type { AuctionSet } from '../lib/sets';
import { priceLabel } from '../lib/format';
import Flag from './Flag';

export default function AuctionSetCard({ set }: { set: AuctionSet }) {
  const capped = set.players.filter((p) => p.status === 'Capped').length;
  const prices = [...new Set(set.players.map((p) => p.basePriceLakh))].sort((a, b) => b - a);
  const countries = [...new Set(set.players.map((p) => p.country))];
  return (
    <Link to={`/sets/${set.code}`} className={`glass group relative flex flex-col overflow-hidden rounded-xl p-4 transition hover:border-blue-300 hover:shadow-md`}>
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Set {set.setNo}</div>
          <div className={`font-mono text-2xl font-extrabold ${set.uncapped ? 'text-sky-600' : 'text-blue-700'}`}>{set.code}</div>
        </div>
        <div className="text-right"><div className="font-display text-2xl font-extrabold text-slate-900">{set.players.length}</div><div className="text-[11px] text-slate-500">players</div></div>
      </div>
      <div className="mt-1 text-[13px] font-medium text-slate-600">{set.category}</div>
      <div className="mt-3 flex flex-wrap gap-1">{countries.slice(0, 8).map((c) => <Flag key={c} country={c} className="h-3 w-[18px]" />)}</div>
      <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2.5 text-[12px] text-slate-500">
        <span>{capped} capped · {set.players.length - capped} {set.uncapped ? 'uncapped/assoc.' : 'other'}</span>
        <span className="font-semibold text-slate-700">{prices.length === 1 ? priceLabel(prices[0]) : `${priceLabel(prices[prices.length - 1])}–${priceLabel(prices[0])}`}</span>
      </div>
    </Link>
  );
}
