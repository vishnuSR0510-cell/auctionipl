import { useMemo, useState } from 'react';
import { Download, Trash2, GitCompareArrows, Printer } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { players as all } from '../data/players';
import type { Player } from '../types';
import { useStore, MAX_COMPARE } from '../lib/store';
import { downloadCSV } from '../lib/csv';
import { priceLabel, ROLE_LABEL } from '../lib/format';
import PlayerGrid from './PlayerGrid';
import PlayerPicker from './PlayerPicker';

/** Personal watchlist persisted in localStorage. */
export default function ShortlistManager() {
  const { shortlist, toggleShortlist, clearShortlist, setCompare } = useStore();
  const nav = useNavigate();
  const [role, setRole] = useState<string>('ALL');
  const [armed, setArmed] = useState(false);
  const list = useMemo(() => shortlist.map((id) => all.find((p) => p.id === id)).filter((p): p is Player => !!p), [shortlist]);
  const shown = role === 'ALL' ? list : list.filter((p) => p.specialism === role);
  const totalReserve = shown.reduce((s, p) => s + p.basePriceLakh, 0);
  const roles = ['ALL', 'BATTER', 'ALL-ROUNDER', 'WICKETKEEPER', 'BOWLER'] as const;

  return (
    <div>
      <div className="glass mb-5 flex flex-col gap-3 rounded-xl p-4 no-print">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <PlayerPicker onPick={(p) => toggleShortlist(p.id)} exclude={shortlist} placeholder="Search a player to shortlist…" />
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" disabled={shown.length < 2} onClick={() => { setCompare(shown.slice(0, MAX_COMPARE).map((p) => p.id)); nav('/compare'); }} title={`Compare the first ${MAX_COMPARE} shown`}>
              <GitCompareArrows className="h-4 w-4" /> Compare first {Math.min(MAX_COMPARE, shown.length)}
            </button>
            <button type="button" className="btn-ghost" disabled={!shown.length} onClick={() => downloadCSV(shown, 'ipl2027-my-shortlist')}><Download className="h-4 w-4" /> CSV</button>
            <button type="button" className="btn-ghost" disabled={!shown.length} onClick={() => window.print()}><Printer className="h-4 w-4" /> Print</button>
            <button type="button" className={`btn-ghost text-rose-700 ${armed ? 'bg-rose-50 ring-rose-300' : ''}`} disabled={!list.length}
              onClick={() => { if (armed) { clearShortlist(); setArmed(false); } else setArmed(true); }} onBlur={() => setArmed(false)}>
              <Trash2 className="h-4 w-4" /> {armed ? `Click again to remove all ${list.length}` : 'Clear'}
            </button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {roles.map((r) => {
            const n = r === 'ALL' ? list.length : list.filter((p) => p.specialism === r).length;
            return (
              <button key={r} type="button" onClick={() => setRole(r)} aria-pressed={role === r}
                className={`rounded-full px-3 py-1.5 text-[13px] font-semibold ring-1 transition ${role === r ? 'bg-blue-100 text-slate-900 ring-blue-300' : 'text-slate-600 ring-slate-200 hover:bg-slate-50'}`}>
                {r === 'ALL' ? 'All' : ROLE_LABEL[r]} <span className="text-slate-500">{n}</span>
              </button>
            );
          })}
          <span className="ml-auto text-[13px] text-slate-500">Combined reserve of shown players: <b className="text-blue-700">{priceLabel(totalReserve)}</b></span>
        </div>
      </div>
      <PlayerGrid players={shown} storageKey="shortlist" emptyText={list.length ? 'No shortlisted players in this role.' : 'Your shortlist is empty. Tap the ♥ on any player card to add them — it is saved in this browser.'} />
    </div>
  );
}
