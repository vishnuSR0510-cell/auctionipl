import { Plane, Star } from 'lucide-react';
import PlayerAvatar from '../PlayerAvatar';
import RetainedAvatar from '../RetainedAvatar';
import Flag from '../Flag';
import type { PoolPlayer } from '../../lib/dreamXi';

/** Verified photo or the site's standard default avatar — never a guessed image. */
export function PoolAvatar({ p, className = 'h-10 w-10', textSize = 'text-[12px]' }: { p: PoolPlayer; className?: string; textSize?: string }) {
  return p.auction
    ? <PlayerAvatar player={p.auction} className={className} textSize={textSize} />
    : <RetainedAvatar player={p.retained!} className={className} textSize={textSize} />;
}

export function SourceBadge({ kind }: { kind: PoolPlayer['kind'] }) {
  return kind === 'retained'
    ? <span className="inline-flex items-center whitespace-nowrap rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700 ring-1 ring-blue-200" title="On the franchise's official 2027 retained list">Retained</span>
    : <span className="inline-flex items-center whitespace-nowrap rounded-full bg-cyan-50 px-2 py-0.5 text-[10.5px] font-bold text-cyan-700 ring-1 ring-cyan-200" title="Registered in the 282-player auction list — not yet signed by any franchise">In Auction</span>;
}

export function SuggestionBadge() {
  return <span className="inline-flex items-center whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-700 ring-1 ring-amber-200" title="Analytical suggestion from this site — not a franchise selection">Suggestion</span>;
}

/** Country flag (auction players) and overseas marker (both). Retained list prints no country, only the * overseas mark. */
export function Origin({ p, compact = false }: { p: PoolPlayer; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1 text-[11.5px] text-slate-500">
      {p.country && <Flag country={p.country} className="h-3 w-[18px]" />}
      {!compact && p.country && <span className="truncate">{p.country}</span>}
      {p.overseas
        ? <span className="inline-flex items-center gap-0.5 font-semibold text-sky-700" title="Overseas player"><Plane className="h-3 w-3" />{compact ? '' : 'Overseas'}</span>
        : !p.country && <span>Indian</span>}
    </span>
  );
}


export function WatchButton({ on, onClick, className = '' }: { on: boolean; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={on ? 'Remove from watchlist' : 'Add to watchlist'} title={on ? 'In your watchlist — click to remove' : 'Add to watchlist'}
      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ring-1 transition ${on ? 'bg-amber-50 text-amber-500 ring-amber-200' : 'bg-white text-slate-400 ring-slate-200 hover:text-amber-500'} ${className}`}>
      <Star className="h-4 w-4" fill={on ? 'currentColor' : 'none'} />
    </button>
  );
}
