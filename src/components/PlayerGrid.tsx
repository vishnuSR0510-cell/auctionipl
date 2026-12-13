import { useEffect, useState } from 'react';
import { LayoutGrid, List } from 'lucide-react';
import type { Player } from '../types';
import PlayerCard from './PlayerCard';
import PlayerTable from './PlayerTable';

const PAGE = 60;

/** Grid / table view with incremental rendering (keeps 282 animated cards snappy). */
export default function PlayerGrid({ players, emptyText = 'No players match these filters.', defaultView = 'grid', storageKey }: {
  players: Player[]; emptyText?: string; defaultView?: 'grid' | 'table'; storageKey?: string;
}) {
  const [view, setView] = useState<'grid' | 'table'>(() => (storageKey && (localStorage.getItem(`ipl27.view.${storageKey}`) as 'grid' | 'table')) || defaultView);
  // Reset paging when the list changes (state derived during render, no effect needed).
  const [paging, setPaging] = useState({ list: players, limit: PAGE });
  if (paging.list !== players) setPaging({ list: players, limit: PAGE });
  const limit = paging.list === players ? paging.limit : PAGE;
  const setLimit = (f: (l: number) => number) => setPaging((s) => ({ list: players, limit: f(s.limit) }));
  useEffect(() => { if (storageKey) localStorage.setItem(`ipl27.view.${storageKey}`, view); }, [view, storageKey]);

  return (
    <div>
      <div className="mb-3 flex items-center justify-end gap-1 no-print">
        <span className="mr-2 text-xs text-slate-500">View</span>
        {(['grid', 'table'] as const).map((v) => (
          <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold ring-1 transition ${view === v ? 'bg-blue-100 text-blue-700 ring-blue-300' : 'text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>
            {v === 'grid' ? <LayoutGrid className="h-3.5 w-3.5" /> : <List className="h-3.5 w-3.5" />} {v === 'grid' ? 'Cards' : 'Table'}
          </button>
        ))}
      </div>
      {players.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 p-10 text-center text-slate-500">{emptyText}</div>
      ) : view === 'table' ? (
        <PlayerTable players={players} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 print-grid">
            {players.slice(0, limit).map((p) => <PlayerCard key={p.id} player={p} />)}
          </div>
          {limit < players.length && (
            <div className="mt-5 flex justify-center no-print">
              <button type="button" onClick={() => setLimit((l) => l + PAGE * 2)} className="btn-secondary">
                Show more ({players.length - limit} remaining)
              </button>
              <button type="button" onClick={() => setLimit(() => players.length)} className="btn-ghost ml-2">Show all</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
