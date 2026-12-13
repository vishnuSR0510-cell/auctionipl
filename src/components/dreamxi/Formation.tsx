import { Plus, X, RefreshCw } from 'lucide-react';
import { ROLE_TAGS, SLOTS, isRoleTag, poolByKey, type LineupSlot, type RoleTag } from '../../lib/dreamXi';
import { PoolAvatar, SourceBadge, Origin } from './Bits';
import { priceText } from './text';

export function RoleSelect({ value, datasetTag, onChange, label }: { value: RoleTag | null; datasetTag: RoleTag | null; onChange: (t: RoleTag | null) => void; label: string }) {
  return (
    <select value={value ?? ''} aria-label={label} onChange={(e) => onChange(isRoleTag(e.target.value) ? e.target.value : null)}
      className={`w-full rounded-lg px-1.5 py-1 text-[11.5px] font-semibold outline-none ring-1 focus:ring-2 focus:ring-blue-500 ${value ? 'bg-white text-slate-700 ring-slate-200' : 'bg-amber-50 text-amber-800 ring-amber-300'}`}>
      <option value="">Role: not assigned</option>
      {ROLE_TAGS.map((r) => <option key={r.tag} value={r.tag}>{r.label}{datasetTag === r.tag ? ' (auction list)' : ''}</option>)}
    </select>
  );
}

export type Leader = 'C' | 'VC';

function LeaderToggle({ kind, on, name, onClick }: { kind: Leader; on: boolean; name: string; onClick: () => void }) {
  const full = kind === 'C' ? 'captain' : 'vice-captain';
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={on ? `Remove ${name} as ${full}` : `Make ${name} ${full}`} title={on ? `Remove as ${full}` : `Make ${full}`}
      className={`h-[22px] min-w-[26px] rounded-md px-1.5 text-[10.5px] font-extrabold ring-1 transition ${on ? 'bg-amber-400 text-slate-900 ring-amber-500' : 'bg-white text-slate-500 ring-slate-200 hover:bg-amber-50 hover:text-amber-700'}`}>
      {kind}
    </button>
  );
}

function SlotCard({ index, slot, active, leader, onAdd, onRemove, onTag, onMove, onLeader }: {
  index: number; slot: LineupSlot | null; active: boolean; leader: Leader | null;
  onAdd: () => void; onRemove: () => void; onTag: (t: RoleTag | null) => void; onMove: (to: number) => void; onLeader: (k: Leader) => void;
}) {
  const def = SLOTS[index];
  const p = slot ? poolByKey.get(slot.key) : undefined;
  const head = (
    <div className="mb-1.5 flex items-center gap-1.5 pr-5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-900 text-[10px] text-white">{index + 1}</span>
      <span className="truncate" title={def.label}>{def.label}</span>
    </div>
  );
  if (!slot || !p) {
    return (
      <div className={`flex min-h-[188px] flex-col rounded-2xl border-2 border-dashed bg-white/70 p-2.5 transition ${active ? 'border-blue-500 bg-blue-50/80' : 'border-slate-300'}`}>
        {head}
        <button type="button" onClick={onAdd} className="group flex flex-1 flex-col items-center justify-center gap-1.5 rounded-xl text-[12.5px] font-semibold text-slate-500 hover:text-blue-700" aria-label={`Add player to ${def.label}`}>
          <span className="grid h-11 w-11 place-items-center rounded-full bg-slate-100 ring-1 ring-slate-200 transition group-hover:bg-blue-600 group-hover:text-white"><Plus className="h-5 w-5" /></span>
          Add player
        </button>
      </div>
    );
  }
  return (
    <div className={`relative flex min-h-[188px] flex-col rounded-2xl bg-white p-2.5 shadow-sm ring-1 transition ${active ? 'ring-2 ring-blue-500' : 'ring-slate-200'}`}>
      {head}
      <button type="button" onClick={onRemove} className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remove ${p.name}`} title="Remove"><X className="h-3.5 w-3.5" /></button>
      <div className="flex items-start gap-2">
        <PoolAvatar p={p} className="h-12 w-12" textSize="text-[13px]" />
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-[13px] font-bold leading-tight text-slate-900" title={p.name}>{p.name}{leader && <span className="ml-1 text-amber-600">({leader})</span>}</div>
          <div className="mt-0.5"><SourceBadge kind={p.kind} /></div>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Origin p={p} compact />
        <span className="text-[11px] font-semibold text-slate-600">{priceText(p)}</span>
      </div>
      <div className="mt-auto space-y-1 pt-2">
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1"><RoleSelect value={slot.tag} datasetTag={p.tag} onChange={onTag} label={`Role of ${p.name} in your XI`} /></div>
          <LeaderToggle kind="C" on={leader === 'C'} name={p.name} onClick={() => onLeader('C')} />
          <LeaderToggle kind="VC" on={leader === 'VC'} name={p.name} onClick={() => onLeader('VC')} />
        </div>
        <div className="flex gap-1">
          <select value={index} onChange={(e) => onMove(Number(e.target.value))} aria-label={`Move ${p.name} to another position`}
            className="min-w-0 flex-1 rounded-lg bg-white px-1.5 py-1 text-[11px] text-slate-600 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-blue-500">
            {SLOTS.map((s, i) => <option key={i} value={i}>{i === index ? `Position ${i + 1}` : `Move to ${i + 1} · ${s.label}`}</option>)}
          </select>
          <button type="button" onClick={onAdd} className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-lg text-slate-500 ring-1 ring-slate-200 hover:bg-blue-50 hover:text-blue-700" aria-label={`Replace ${p.name}`} title="Replace"><RefreshCw className="h-3.5 w-3.5" /></button>
        </div>
      </div>
    </div>
  );
}

/** Cricket-field formation: 6 batting positions on top, 5 bowling / flexible positions below. */
export default function Formation({ slots, activeIndex, captain, viceCaptain, onAdd, onRemove, onTag, onMove, onLeader }: {
  slots: (LineupSlot | null)[]; activeIndex: number | null; captain: string | null; viceCaptain: string | null;
  onAdd: (i: number) => void; onRemove: (i: number) => void; onTag: (i: number, t: RoleTag | null) => void; onMove: (from: number, to: number) => void;
  onLeader: (key: string, k: Leader) => void;
}) {
  const card = (i: number) => {
    const key = slots[i]?.key;
    const leader: Leader | null = key && key === captain ? 'C' : key && key === viceCaptain ? 'VC' : null;
    return (
      <SlotCard key={i} index={i} slot={slots[i]} active={activeIndex === i} leader={leader}
        onAdd={() => onAdd(i)} onRemove={() => onRemove(i)} onTag={(t) => onTag(i, t)} onMove={(to) => onMove(i, to)}
        onLeader={(k) => key && onLeader(key, k)} />
    );
  };
  return (
    <div className="relative overflow-hidden rounded-[28px] border border-slate-200 bg-[radial-gradient(ellipse_at_center,#E0F2FE_0%,#EFF6FF_45%,#FFFFFF_80%)] p-3 sm:p-5">
      {/* boundary rope + 30-yard circle + pitch, purely decorative */}
      <div aria-hidden className="pointer-events-none absolute inset-3 rounded-[50%] border-2 border-dashed border-sky-200/80" />
      <div aria-hidden className="pointer-events-none absolute inset-x-[18%] inset-y-[16%] rounded-[50%] border border-sky-200/70" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[38%] w-10 -translate-x-1/2 -translate-y-1/2 rounded-md bg-amber-100/60 ring-1 ring-amber-200/70" />
      <div className="relative">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.16em] text-blue-700">Batting order · positions 1–6</h3>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-6">{[0, 1, 2, 3, 4, 5].map(card)}</div>
        <div className="mb-2 mt-5 flex items-center justify-between">
          <h3 className="text-[11px] font-bold uppercase tracking-[0.16em] text-blue-700">Bowling attack & flexible · positions 7–11</h3>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-5">{[6, 7, 8, 9, 10].map(card)}</div>
      </div>
    </div>
  );
}
