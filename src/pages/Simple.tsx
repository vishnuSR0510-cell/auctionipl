import { useParams, Link } from 'react-router-dom';
import { GitCompareArrows, Heart } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import PlayerComparison from '../components/PlayerComparison';
import ShortlistManager from '../components/ShortlistManager';
import { PlayerProfileBody } from '../components/PlayerProfile';
import { players } from '../data/players';
import NotFound from './NotFound';

export function ComparePage() {
  return (
    <div>
      <PageHeader kicker="My tools" title="Player Comparison" icon={<GitCompareArrows className="h-8 w-8 text-blue-600" />} subtitle="Compare two or three players side by side using PDF data only. Your selection is saved in this browser." />
      <PlayerComparison />
    </div>
  );
}

export function ShortlistPage() {
  return (
    <div>
      <PageHeader kicker="My tools" title="My Shortlist" icon={<Heart className="h-8 w-8 text-rose-600" />} subtitle="Your personal auction watchlist, saved in this browser (LocalStorage)." />
      <ShortlistManager />
    </div>
  );
}

export function PlayerPage() {
  const { id = '' } = useParams();
  const p = players.find((x) => x.id === id);
  if (!p) return <NotFound what="This player" />;
  const i = players.indexOf(p);
  return (
    <div>
      <div className="mb-4 flex items-center justify-between text-[13px] no-print">
        <Link to="/players" className="text-slate-500 hover:text-slate-900">← All players</Link>
        <div className="flex gap-3">
          {players[i - 1] && <Link className="text-slate-600 hover:text-slate-900" to={`/player/${players[i - 1].id}`}>← #{players[i - 1].sr} {players[i - 1].fullName}</Link>}
          {players[i + 1] && <Link className="text-slate-600 hover:text-slate-900" to={`/player/${players[i + 1].id}`}>#{players[i + 1].sr} {players[i + 1].fullName} →</Link>}
        </div>
      </div>
      <div className="glass rounded-xl p-5 sm:p-8"><PlayerProfileBody player={p} asPage /></div>
    </div>
  );
}
