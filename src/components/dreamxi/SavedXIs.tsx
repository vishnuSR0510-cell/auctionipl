import { useState } from 'react';
import { Bookmark, Pencil, Trash2, Upload, Check, X } from 'lucide-react';
import { SLOTS, poolByKey, scoreLineup, type SavedLineup } from '../../lib/dreamXi';
import TeamLogo from '../TeamLogo';
import { SourceBadge } from './Bits';
import { dateTime } from './text';

function Row({ s, onLoad, onDelete, onRename, current }: { s: SavedLineup; onLoad: () => void; onDelete: () => void; onRename: (n: string) => void; current: boolean }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(s.name);
  const score = scoreLineup(s);
  const filled = s.slots.filter(Boolean).length;
  const impact = s.impact ? poolByKey.get(s.impact.key) : undefined;
  return (
    <li className={`glass flex flex-col rounded-2xl p-4 ${current ? 'ring-2 ring-blue-500' : ''}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {editing ? (
            <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); onRename(name); setEditing(false); }}>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus aria-label="New name"
                className="min-w-0 rounded-lg bg-white px-2 py-1 text-[14px] font-semibold outline-none ring-1 ring-slate-300 focus:ring-2 focus:ring-blue-500" />
              <button type="submit" className="btn-ghost !p-1.5" aria-label="Save name"><Check className="h-4 w-4" /></button>
              <button type="button" onClick={() => { setName(s.name); setEditing(false); }} className="btn-ghost !p-1.5" aria-label="Cancel rename"><X className="h-4 w-4" /></button>
            </form>
          ) : <h3 className="flex flex-wrap items-center gap-2 font-display text-[16px] font-bold text-slate-900"><TeamLogo code={s.franchise} className="h-8 w-8" />{s.name}{current && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700 ring-1 ring-blue-200">Open in builder</span>}</h3>}
          <div className="mt-0.5 text-[11.5px] text-slate-500">Created {dateTime(s.createdAt)} · updated {dateTime(s.updatedAt)}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-display text-2xl font-extrabold text-blue-700">{score.total}</div>
          <div className="text-[10.5px] font-semibold text-slate-500">balance / 100</div>
        </div>
      </div>
      <ol className="mt-3 grid grid-cols-1 gap-x-4 gap-y-0.5 text-[12.5px] sm:grid-cols-2">
        {s.slots.map((sl, i) => {
          const p = sl ? poolByKey.get(sl.key) : undefined;
          return <li key={i} className="flex min-w-0 items-center gap-1.5"><span className="w-5 shrink-0 text-right font-mono text-[11px] text-slate-400">{i + 1}</span><span className={`truncate ${p ? 'text-slate-800' : 'italic text-slate-400'}`} title={SLOTS[i].label}>{p ? p.name : 'empty'}</span>{p && p.kind === 'retained' && <span className="text-[10px] font-bold text-blue-600">R</span>}</li>;
        })}
      </ol>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[12.5px] text-slate-600">Impact Player: {impact ? <><b className="text-slate-800">{impact.name}</b><SourceBadge kind={impact.kind} /></> : <span className="italic text-slate-400">none</span>}</div>
      <div className="mt-1 text-[11.5px] text-slate-500">{filled}/11 players · R = retained</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" onClick={onLoad} className="btn-primary !py-1.5 !text-[12.5px]"><Upload className="h-3.5 w-3.5" />Open to edit</button>
        <button type="button" onClick={() => setEditing(true)} className="btn-ghost !py-1.5"><Pencil className="h-3.5 w-3.5" />Rename</button>
        <button type="button" onClick={() => { if (window.confirm(`Delete "${s.name}"? This cannot be undone.`)) onDelete(); }} className="btn-ghost !py-1.5 hover:!text-rose-600"><Trash2 className="h-3.5 w-3.5" />Delete</button>
      </div>
    </li>
  );
}

export default function SavedXIs({ saved, currentIds, onLoad, onDelete, onRename }: {
  saved: SavedLineup[]; currentIds: Set<string>; onLoad: (s: SavedLineup) => void; onDelete: (id: string) => void; onRename: (id: string, n: string) => void;
}) {
  if (saved.length === 0) {
    return (
      <div className="glass rounded-2xl p-8 text-center">
        <Bookmark className="mx-auto mb-2 h-8 w-8 text-blue-500" />
        <h2 className="font-display text-lg font-bold text-slate-900">No saved Dream XIs yet</h2>
        <p className="mx-auto mt-1 max-w-md text-[13px] text-slate-500">Build a Playing XI, give it a name such as "My CSK Playing XI" or "Best Bowling XI", and press Save. Saved XIs stay in this browser.</p>
      </div>
    );
  }
  const sorted = [...saved].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <ul className="grid gap-3 xl:grid-cols-2">
      {sorted.map((s) => <Row key={s.id} s={s} current={currentIds.has(s.id)} onLoad={() => onLoad(s)} onDelete={() => onDelete(s.id)} onRename={(n) => onRename(s.id, n)} />)}
    </ul>
  );
}
