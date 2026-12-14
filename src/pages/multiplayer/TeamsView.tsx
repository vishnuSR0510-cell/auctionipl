// Stage 6: franchise dashboards, squads (R = retained, NEW = bought here) and the Playing XI.
// Only the franchise's owner can edit its XI (the server enforces this too); everyone else sees it read-only.
import { useState } from 'react';
import { Check, Loader2, Save, Shield, Undo2 } from 'lucide-react';
import { FRANCHISE_CODES, type FranchiseCode } from '../../../shared/catalog';
import { PLAYING_XI_SIZE, type RoomSnapshot } from '../../../shared/protocol';
import { MAX_OVERSEAS, MAX_SQUAD, MIN_SQUAD } from '../../../shared/rules';
import Flag from '../../components/Flag';
import PlayerAvatar from '../../components/PlayerAvatar';
import RetainedAvatar from '../../components/RetainedAvatar';
import TeamLogo from '../../components/TeamLogo';
import { priceLabel } from '../../lib/format';
import type { ConnectionPhase } from '../../multiplayer/connection';
import { canEditXI, franchiseName, myFranchise, ownerOf, squadOf, teamStats, type SquadPlayer } from '../../multiplayer/roomModel';
import type { RoomAction } from './RoomStage';
import { Card } from './ui';

export default function TeamsView({ snapshot: s, seat, phase, action }: { snapshot: RoomSnapshot; seat: number | null; phase: ConnectionPhase; action: RoomAction }) {
  const mine = myFranchise(s, seat);
  const [chosen, setChosen] = useState<FranchiseCode | null>(null);
  const code = chosen ?? mine ?? FRANCHISE_CODES[0];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Franchise">
        {FRANCHISE_CODES.map((c) => (
          <button key={c} type="button" role="tab" aria-selected={c === code} data-testid={`team-tab-${c}`} onClick={() => setChosen(c)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12.5px] font-bold ring-1 transition ${c === code ? 'bg-blue-50 text-blue-700 ring-blue-300' : 'bg-white text-slate-700 ring-slate-200 hover:bg-blue-50'}`}>
            <TeamLogo code={c} className="h-5 w-5" />{c}{c === mine ? ' · You' : ''}
          </button>
        ))}
      </div>
      {/* key: switching franchise starts a fresh XI draft */}
      <TeamPanel key={code} snapshot={s} code={code} seat={seat} phase={phase} action={action} />
    </div>
  );
}

function TeamPanel({ snapshot: s, code, seat, phase, action }: { snapshot: RoomSnapshot; code: FranchiseCode; seat: number | null; phase: ConnectionPhase; action: RoomAction }) {
  const t = teamStats(s, code)!;
  const owner = ownerOf(s, code);
  const squad = squadOf(s, code);
  const saved = s.franchises.find((f) => f.code === code)?.playingXI ?? [];
  const editable = canEditXI(s, seat, code);
  const [draft, setDraft] = useState<string[] | null>(null);
  const xi = draft ?? saved;
  const dirty = draft !== null && (draft.length !== saved.length || draft.some((id, i) => id !== saved[i]));
  const byId = new Map(squad.map((p) => [p.id, p]));
  const xiPlayers = xi.map((id) => byId.get(id)).filter((p): p is SquadPlayer => !!p);

  function toggle(id: string) {
    const cur = draft ?? saved;
    if (cur.includes(id)) setDraft(cur.filter((x) => x !== id));
    else if (cur.length < PLAYING_XI_SIZE) setDraft([...cur, id]);
  }

  async function save() {
    if (!draft) return;
    if (await action.run('xi', { type: 'set_playing_xi', playerIds: draft })) setDraft(null);
  }

  return (
    <div className="space-y-6">
      <Card className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <TeamLogo code={code} className="h-16 w-16" />
          <div>
            <h2 className="font-display text-2xl font-extrabold text-slate-900" data-testid="team-name">{franchiseName(code)}</h2>
            <p className="text-[13.5px] text-slate-500">Owner: <span className="font-semibold text-slate-800">{owner?.name ?? '—'}</span>{owner && owner.seat === seat ? ' (you)' : ''}</p>
          </div>
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="team-stats">
          <Stat label="Purse left" value={priceLabel(t.purseLakh)} />
          <Stat label="Squad" value={`${t.squadCount}/${MAX_SQUAD}`} hint={t.squadCount < MIN_SQUAD ? `${MIN_SQUAD - t.squadCount} more needed` : `${t.openSlots} slot${t.openSlots === 1 ? '' : 's'} open`} />
          <Stat label="Overseas" value={`${t.overseasCount}/${MAX_OVERSEAS}`} hint={`${t.overseasSlots} slot${t.overseasSlots === 1 ? '' : 's'} open`} />
          <Stat label="Spent here" value={priceLabel(t.spentLakh)} hint={`${t.retainedCount} R · ${t.purchasedCount} NEW`} />
        </dl>
      </Card>

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 font-display text-lg font-bold text-slate-900"><Shield className="h-5 w-5 text-blue-600" aria-hidden />Playing XI <span className="text-[13px] font-semibold text-slate-500" data-testid="xi-count">{xiPlayers.length}/{PLAYING_XI_SIZE}</span></h3>
            <p className="text-[12.5px] text-slate-500">
              {editable ? 'Tick up to 11 players from your squad, then save. No Impact Player.' : 'Only this franchise’s owner can change its Playing XI.'}
              {' '}Overseas in XI: {xiPlayers.filter((p) => p.isOverseas).length}.
            </p>
          </div>
          {editable && (
            <div className="flex gap-2">
              <button type="button" className="btn-ghost" disabled={!dirty} onClick={() => setDraft(null)}><Undo2 className="h-4 w-4" aria-hidden />Undo</button>
              <button type="button" className="btn-primary" disabled={!dirty || phase !== 'connected' || action.pending === 'xi'} onClick={save} data-testid="save-xi">
                {action.pending === 'xi' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}Save XI
              </button>
            </div>
          )}
        </div>
        <ol className="mt-3 flex flex-wrap gap-1.5" data-testid="xi-list">
          {xiPlayers.length === 0 && <li className="text-[13px] text-slate-500">No Playing XI picked yet.</li>}
          {xiPlayers.map((p, i) => <li key={p.id} className="rounded-lg bg-blue-50 px-2 py-1 text-[12.5px] font-semibold text-blue-800">{i + 1}. {p.name}</li>)}
        </ol>
      </Card>

      <section aria-label="Squad">
        <h3 className="mb-3 font-display text-lg font-bold text-slate-900">Squad ({squad.length})</h3>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="squad">
          {squad.map((p) => (
            <SquadCard key={p.id} p={p} inXI={xi.includes(p.id)} editable={editable} full={xi.length >= PLAYING_XI_SIZE} onToggle={() => toggle(p.id)} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2">
      <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</dt>
      <dd className="font-display text-lg font-extrabold tabular-nums text-slate-900">{value}</dd>
      {hint && <dd className="text-[11.5px] text-slate-500">{hint}</dd>}
    </div>
  );
}

function SquadCard({ p, inXI, editable, full, onToggle }: { p: SquadPlayer; inXI: boolean; editable: boolean; full: boolean; onToggle: () => void }) {
  return (
    <li data-testid={`squad-${p.id}`} className={`glass flex items-center gap-3 rounded-2xl p-3 ${inXI ? 'ring-2 ring-blue-400' : ''}`}>
      {p.auction ? <PlayerAvatar player={p.auction} className="h-12 w-12" textSize="text-base" />
        : p.retained ? <RetainedAvatar player={p.retained} className="h-12 w-12" /> : <div className="h-12 w-12 rounded-xl bg-slate-100" />}
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className={`rounded px-1.5 py-0.5 text-[10.5px] font-extrabold ${p.kind === 'retained' ? 'bg-slate-100 text-slate-700' : 'bg-emerald-50 text-emerald-700'}`} data-testid="squad-tag">{p.kind === 'retained' ? 'R' : 'NEW'}</span>
          <span className="truncate text-[13.5px] font-bold text-slate-900" title={p.name}>{p.name}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-slate-500">
          <span>{p.role ?? 'Role not listed'}</span>
          {p.country ? <span className="inline-flex items-center gap-1"><Flag country={p.country} className="h-3 w-4" />{p.country}</span> : <span>Nationality not listed</span>}
          {p.isOverseas && <span className="font-semibold text-sky-700">Overseas</span>}
        </div>
        <div className="text-[12px] font-semibold text-slate-700">{priceLabel(p.priceLakh)}{p.kind === 'retained' ? ' salary' : ''}</div>
      </div>
      {editable && (
        <button type="button" onClick={onToggle} disabled={!inXI && full} aria-pressed={inXI} aria-label={`${inXI ? 'Remove' : 'Add'} ${p.name} ${inXI ? 'from' : 'to'} the Playing XI`}
          className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ring-1 transition disabled:opacity-30 ${inXI ? 'bg-blue-600 text-white ring-blue-600' : 'bg-white text-slate-400 ring-slate-300 hover:bg-blue-50'}`}>
          <Check className="h-4 w-4" aria-hidden />
        </button>
      )}
    </li>
  );
}
