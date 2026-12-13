import { useMemo, useRef, useState, useEffect } from 'react';
import { Search, Plus } from 'lucide-react';
import { players } from '../data/players';
import type { Player } from '../types';
import Flag from './Flag';

export default function PlayerPicker({ onPick, exclude, disabled, placeholder = 'Search a player to add…' }: { onPick: (p: Player) => void; exclude: string[]; disabled?: boolean; placeholder?: string }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return players.filter((p) => !exclude.includes(p.id) && `${p.fullName} ${p.country} ${p.setCode}`.toLowerCase().includes(t)).slice(0, 8);
  }, [q, exclude]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  return (
    <div className="relative w-full max-w-md" ref={ref}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
      <input value={q} disabled={disabled} onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} placeholder={disabled ? 'Maximum reached — remove a player first' : placeholder} aria-label="Find player"
        className="w-full rounded-xl bg-white py-2.5 pl-9 pr-3 text-[14px] text-slate-900 outline-none ring-1 ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500 disabled:opacity-50" />
      {open && results.length > 0 && (
        <ul className="absolute z-40 mt-2 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          {results.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => { onPick(p); setQ(''); setOpen(false); }} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-[13.5px] text-slate-700 hover:bg-blue-50 hover:text-blue-700">
                <Flag country={p.country} className="h-3 w-[18px]" /><span className="flex-1 truncate">{p.fullName}</span><span className="font-mono text-[11px] text-slate-500">{p.setCode}</span><Plus className="h-4 w-4 text-slate-500" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
