// The franchise's Playing XI on a cricket field, in the same style as the Dream XI builder: batting order 1–6 on
// top, bowling attack and flexible positions 7–11 below. The owner can add, replace, move and remove players, set a
// role per position and pick captain / vice-captain; everyone else sees the same field read-only. Saving sends the
// XI to the server, which checks every player is in the owner's squad.
import { Plus, RefreshCw, X } from 'lucide-react';
import type { XiRole } from '../../../shared/protocol';
import { Origin, PoolAvatar } from '../../components/dreamxi/Bits';
import { RoleSelect } from '../../components/dreamxi/Formation';
import { poolByKey, ROLE_TAGS, SLOTS } from '../../lib/dreamXi';
import { priceLabel } from '../../lib/format';
import type { SquadPlayer } from '../../multiplayer/roomModel';

import type { Leader, XIDraft } from '../../multiplayer/xiDraft';

const SHORT = Object.fromEntries(ROLE_TAGS.map((r) => [r.tag, r.label])) as Record<XiRole, string>;

function LeaderToggle({ kind, on, name, index, onClick }: { kind: Leader; on: boolean; name: string; index: number; onClick: () => void }) {
  const full = kind === 'C' ? 'captain' : 'vice-captain';
  return (
    <button type="button" onClick={onClick} aria-pressed={on} aria-label={on ? `Remove ${name} as ${full}` : `Make ${name} ${full}`} title={on ? `Remove as ${full}` : `Make ${full}`}
      data-testid={`xi-${kind.toLowerCase()}-${index}`}
      className={`h-[22px] min-w-[26px] rounded-md px-1.5 text-[10.5px] font-extrabold ring-1 transition ${on ? 'bg-amber-400 text-slate-900 ring-amber-500' : 'bg-white text-slate-500 ring-slate-200 hover:bg-amber-50 hover:text-amber-700'}`}>
      {kind}
    </button>
  );
}

function Badge({ p }: { p: SquadPlayer }) {
  return p.kind === 'retained'
    ? <span className="inline-flex items-center whitespace-nowrap rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-bold text-blue-700 ring-1 ring-blue-200" title="Retained by the franchise">Retained</span>
    : <span className="inline-flex items-center whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 ring-1 ring-emerald-200" title="Bought in this auction">NEW</span>;
}

interface SlotProps {
  index: number; player: SquadPlayer | null; role: XiRole | null; leader: Leader | null; active: boolean; editable: boolean;
  onAdd: () => void; onRemove: () => void; onRole: (t: XiRole | null) => void; onMove: (to: number) => void; onLeader: (k: Leader) => void;
}

function SlotCard({ index, player: p, role, leader, active, editable, onAdd, onRemove, onRole, onMove, onLeader }: SlotProps) {
  const def = SLOTS[index];
  const pool = p ? poolByKey.get(p.id) : undefined;
  const head = (
    <div className="mb-1.5 flex items-center gap-1.5 pr-5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-900 text-[10px] text-white">{index + 1}</span>
      <span className="truncate" title={def.label}>{def.label}</span>
    </div>
  );
  if (!p) {
    return (
      <div data-testid={`xi-slot-${index}`} data-empty="true"
        className={`flex min-h-[188px] flex-col rounded-2xl border-2 border-dashed bg-white/70 p-2.5 transition ${active ? 'border-blue-500 bg-blue-50/80' : 'border-slate-300'}`}>
        {head}
        {editable ? (
          <button type="button" onClick={onAdd} className="group flex flex-1 flex-col items-center justify-center gap-1.5 rounded-xl text-[12.5px] font-semibold text-slate-500 hover:text-blue-700" aria-label={`Add player to ${def.label}`}>
            <span className="grid h-11 w-11 place-items-center rounded-full bg-slate-100 ring-1 ring-slate-200 transition group-hover:bg-blue-600 group-hover:text-white"><Plus className="h-5 w-5" /></span>
            {active ? 'Pick from your squad below' : 'Add player'}
          </button>
        ) : <div className="flex flex-1 items-center justify-center text-[12px] text-slate-400">Empty</div>}
      </div>
    );
  }
  return (
    <div data-testid={`xi-slot-${index}`} data-player={p.id}
      className={`relative flex min-h-[188px] flex-col rounded-2xl bg-white p-2.5 shadow-sm ring-1 transition ${active ? 'ring-2 ring-blue-500' : 'ring-slate-200'}`}>
      {head}
      {editable && <button type="button" onClick={onRemove} className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={`Remove ${p.name}`} title="Remove"><X className="h-3.5 w-3.5" /></button>}
      <div className="flex items-start gap-2">
        {pool ? <PoolAvatar p={pool} className="h-12 w-12" textSize="text-[13px]" /> : <div className="h-12 w-12 shrink-0 rounded-xl bg-slate-100" />}
        <div className="min-w-0 flex-1">
          <div className="line-clamp-2 text-[13px] font-bold leading-tight text-slate-900" title={p.name}>{p.name}{leader && <span className="ml-1 text-amber-600">({leader})</span>}</div>
          <div className="mt-0.5"><Badge p={p} /></div>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {pool && <Origin p={pool} compact />}
        <span className="text-[11px] font-semibold text-slate-600">{priceLabel(p.priceLakh)}{p.kind === 'retained' ? ' salary' : ''}</span>
      </div>
      <div className="mt-auto space-y-1 pt-2">
        {editable ? (
          <>
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1"><RoleSelect value={role} datasetTag={pool?.tag ?? null} onChange={onRole} label={`Role of ${p.name} in your XI`} /></div>
              <LeaderToggle kind="C" on={leader === 'C'} name={p.name} index={index} onClick={() => onLeader('C')} />
              <LeaderToggle kind="VC" on={leader === 'VC'} name={p.name} index={index} onClick={() => onLeader('VC')} />
            </div>
            <div className="flex gap-1">
              <select value={index} onChange={(e) => onMove(Number(e.target.value))} aria-label={`Move ${p.name} to another position`}
                className="min-w-0 flex-1 rounded-lg bg-white px-1.5 py-1 text-[11px] text-slate-600 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-blue-500">
                {SLOTS.map((s, i) => <option key={i} value={i}>{i === index ? `Position ${i + 1}` : `Move to ${i + 1} · ${s.label}`}</option>)}
              </select>
              <button type="button" onClick={onAdd} className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-lg text-slate-500 ring-1 ring-slate-200 hover:bg-blue-50 hover:text-blue-700" aria-label={`Replace ${p.name}`} title="Replace"><RefreshCw className="h-3.5 w-3.5" /></button>
            </div>
          </>
        ) : (
          <div className={`rounded-lg px-1.5 py-1 text-[11.5px] font-semibold ${role ? 'bg-slate-50 text-slate-700' : 'bg-amber-50 text-amber-800'}`}>
            {role ? SHORT[role] : 'Role: not assigned'}
          </div>
        )}
      </div>
    </div>
  );
}

export default function XIFormation({ draft, squad, editable, activeIndex, onAdd, onRemove, onRole, onMove, onLeader }: {
  draft: XIDraft; squad: SquadPlayer[]; editable: boolean; activeIndex: number | null;
  onAdd: (i: number) => void; onRemove: (i: number) => void; onRole: (i: number, t: XiRole | null) => void;
  onMove: (from: number, to: number) => void; onLeader: (id: string, k: Leader) => void;
}) {
  const byId = new Map(squad.map((p) => [p.id, p]));
  const card = (i: number) => {
    const id = draft.slots[i];
    const player = id ? byId.get(id) ?? null : null;
    const leader: Leader | null = id && id === draft.captain ? 'C' : id && id === draft.viceCaptain ? 'VC' : null;
    return (
      <SlotCard key={i} index={i} player={player} role={draft.roles[i] ?? null} leader={leader} active={activeIndex === i} editable={editable}
        onAdd={() => onAdd(i)} onRemove={() => onRemove(i)} onRole={(t) => onRole(i, t)} onMove={(to) => onMove(i, to)}
        onLeader={(k) => id && onLeader(id, k)} />
    );
  };
  return (
    <div className="relative overflow-hidden rounded-[28px] border border-slate-200 bg-[radial-gradient(ellipse_at_center,#E0F2FE_0%,#EFF6FF_45%,#FFFFFF_80%)] p-3 sm:p-5" data-testid="xi-formation">
      {/* boundary rope + 30-yard circle + pitch, purely decorative */}
      <div aria-hidden className="pointer-events-none absolute inset-3 rounded-[50%] border-2 border-dashed border-sky-200/80" />
      <div aria-hidden className="pointer-events-none absolute inset-x-[18%] inset-y-[16%] rounded-[50%] border border-sky-200/70" />
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[38%] w-10 -translate-x-1/2 -translate-y-1/2 rounded-md bg-amber-100/60 ring-1 ring-amber-200/70" />
      <div className="relative">
        <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-blue-700">Batting order · positions 1–6</h3>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-6">{[0, 1, 2, 3, 4, 5].map(card)}</div>
        <h3 className="mb-2 mt-5 text-[11px] font-bold uppercase tracking-[0.16em] text-blue-700">Bowling attack & flexible · positions 7–11</h3>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 2xl:grid-cols-5">{[6, 7, 8, 9, 10].map(card)}</div>
      </div>
    </div>
  );
}
