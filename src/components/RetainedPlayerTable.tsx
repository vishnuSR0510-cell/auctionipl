import { Link } from 'react-router-dom';
import type { RetainedPlayer } from '../types';
import { priceLabel } from '../lib/format';
import { TeamBadge } from './Badges';
import { OverseasBadge, TradedBadge } from './RetentionBits';
import RetainedAvatar from './RetainedAvatar';
import { retainedPhotoFor } from '../lib/photos';

/** Retained players only show what the official retention PDF prints: name, team, overseas, traded, salary. */
export default function RetainedPlayerTable({ players, showFranchise = true }: { players: RetainedPlayer[]; showFranchise?: boolean }) {
  if (players.length === 0) return <div className="glass rounded-xl p-8 text-center text-slate-500">No retained players match these filters.</div>;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[560px] text-left text-[13px]">
        <thead className="sticky top-0 bg-slate-100 text-[11px] uppercase tracking-wider text-slate-500">
          <tr>
            {['#', 'Player', ...(showFranchise ? ['Franchise'] : []), 'Category', 'Traded', 'Salary'].map((h) => <th key={h} className="px-3 py-2.5 font-semibold">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {players.map((p, i) => (
            <tr key={p.id} className="border-t border-slate-100 hover:bg-blue-50">
              <td className="px-3 py-2 font-mono text-slate-500">{i + 1}</td>
              <td className="px-3 py-1.5 font-semibold text-slate-900"><span className="flex items-center gap-2.5"><RetainedAvatar player={p} />{p.name}</span></td>
              {showFranchise && <td className="px-3 py-2"><Link to={`/franchises/${p.franchise}`}><TeamBadge team={p.franchise} /></Link></td>}
              <td className="px-3 py-2">{p.isOverseas ? <OverseasBadge /> : <span className="text-slate-600">Indian</span>}</td>
              <td className="px-3 py-2">{p.isTraded ? <TradedBadge /> : <span className="text-slate-500">—</span>}</td>
              <td className="px-3 py-2 font-bold text-blue-700">{priceLabel(p.salaryLakh)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <PhotoCredits players={players} />
    </div>
  );
}

/** Attribution for the verified Wikimedia Commons photos shown in this table (required by their licences). */
function PhotoCredits({ players }: { players: RetainedPlayer[] }) {
  const credited = players.map((p) => ({ p, r: retainedPhotoFor(p.id) })).filter((x) => x.r);
  if (credited.length === 0) return null;
  return (
    <details className="border-t border-slate-200 px-3 py-2 text-[11.5px] text-slate-500">
      <summary className="cursor-pointer hover:text-slate-600">Photo credits ({credited.length}) — Wikimedia Commons (identity checked against Wikidata) and photos supplied by the site owner</summary>
      <ul className="mt-1.5 space-y-0.5">
        {credited.map(({ p, r }) => (
          <li key={p.id}>{p.name}: {r!.source === 'owner-supplied' ? 'supplied by the site owner' : <>{r!.sourcePage ? <a href={r!.sourcePage} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">{r!.commonsFile}</a> : r!.commonsFile} · {r!.author || 'author not recorded'} · {r!.license}</>}</li>
        ))}
      </ul>
    </details>
  );
}
