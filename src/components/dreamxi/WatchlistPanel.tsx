import { Link } from 'react-router-dom';
import { Star, Trash2 } from 'lucide-react';
import { FRANCHISE_CODES, isFranchiseCode, poolByKey } from '../../lib/dreamXi';
import type { WatchItem } from '../../lib/dreamXiStore';
import type { FranchiseCode } from '../../types';
import { priceLabel, roleLabel, TEAMS } from '../../lib/format';
import { SetBadge, StatusBadge } from '../Badges';
import { PoolAvatar, Origin } from './Bits';
import { dateTime } from './text';

/** Favourite auction players with personal notes and a "might suit" franchise. Stored in this browser only. */
export default function WatchlistPanel({ items, onPatch, onRemove }: {
  items: WatchItem[]; onPatch: (id: string, p: { note?: string; suits?: FranchiseCode | null }) => void; onRemove: (id: string) => void;
}) {
  if (items.length === 0) {
    return (
      <div className="glass rounded-2xl p-8 text-center">
        <Star className="mx-auto mb-2 h-8 w-8 text-amber-400" />
        <h2 className="font-display text-lg font-bold text-slate-900">Your watchlist is empty</h2>
        <p className="mx-auto mt-1 max-w-md text-[13px] text-slate-500">Tap the star next to any auction player — in the player selection panel, the Impact Player suggestions or the Auction Targets — to save them here with your own notes.</p>
      </div>
    );
  }
  return (
    <div>
      <p className="mb-3 text-[13px] text-slate-500">{items.length} saved player{items.length === 1 ? '' : 's'} · notes save automatically in this browser only.</p>
      <ul className="grid gap-3 lg:grid-cols-2">
        {items.map((w) => {
          const pp = poolByKey.get(w.id);
          const p = pp?.auction;
          if (!pp || !p) return null;
          return (
            <li key={w.id} className="glass flex flex-col rounded-2xl p-4">
              <div className="flex items-start gap-3">
                <PoolAvatar p={pp} className="h-14 w-14" textSize="text-[14px]" />
                <div className="min-w-0 flex-1">
                  <Link to={`/player/${p.id}`} className="text-[15px] font-bold text-slate-900 hover:text-blue-700 hover:underline">{p.fullName}</Link>
                  <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-600">{roleLabel(p)} · <b className="text-blue-700">{priceLabel(p.basePriceLakh)}</b><SetBadge code={p.setCode} /><StatusBadge status={p.status} /></div>
                  <Origin p={pp} />
                </div>
                <button type="button" onClick={() => onRemove(w.id)} className="btn-ghost !p-2 hover:!text-rose-600" aria-label={`Remove ${p.fullName} from watchlist`} title="Remove"><Trash2 className="h-4 w-4" /></button>
              </div>
              <label className="mt-3 block text-[11px] font-bold uppercase tracking-wider text-slate-500" htmlFor={`suit-${w.id}`}>Might suit</label>
              <select id={`suit-${w.id}`} value={w.suits ?? ''} onChange={(e) => onPatch(w.id, { suits: isFranchiseCode(e.target.value) ? e.target.value : null })}
                className="mt-1 rounded-lg bg-white px-2 py-1.5 text-[13px] text-slate-700 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-blue-500">
                <option value="">— No franchise chosen —</option>
                {FRANCHISE_CODES.map((c) => <option key={c} value={c}>{c} · {TEAMS[c].name}</option>)}
              </select>
              <label className="mt-2 block text-[11px] font-bold uppercase tracking-wider text-slate-500" htmlFor={`note-${w.id}`}>Personal note</label>
              <textarea id={`note-${w.id}`} value={w.note} onChange={(e) => onPatch(w.id, { note: e.target.value })} rows={3} maxLength={1000} placeholder="Why you like this player…"
                className="mt-1 resize-y rounded-lg bg-white px-2.5 py-1.5 text-[13px] text-slate-700 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-blue-500" />
              <div className="mt-2 text-[11px] text-slate-400">Added {dateTime(w.addedAt)}{w.updatedAt !== w.addedAt && <> · updated {dateTime(w.updatedAt)}</>}</div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
