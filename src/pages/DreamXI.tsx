import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Trophy, Save, Eraser, AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { FranchiseCode } from '../types';
import { PageHeader } from '../components/Layout';
import Formation from '../components/dreamxi/Formation';
import PoolBrowser from '../components/dreamxi/PoolBrowser';
import ScoreCard from '../components/dreamxi/ScoreCard';
import ImpactPanel from '../components/dreamxi/ImpactPanel';
import AuctionTargets from '../components/dreamxi/AuctionTargets';
import WatchlistPanel from '../components/dreamxi/WatchlistPanel';
import SavedXIs from '../components/dreamxi/SavedXIs';
import ExportXIPdf from '../components/dreamxi/ExportXIPdf';
import {
  FRANCHISE_CODES, SLOTS, XI_SIZE, defaultSlot, emptyLineup, isFranchiseCode, poolByKey, scoreLineup, usedKeys,
  type Lineup, type PoolPlayer, type SavedLineup,
} from '../lib/dreamXi';
import { readLastTeam, useDrafts, useSavedLineups, useWatchlist, writeLastTeam } from '../lib/dreamXiStore';
import { franchiseByCode } from '../lib/retentions';
import { TEAMS } from '../lib/format';
import TeamLogo from '../components/TeamLogo';

type Tab = 'builder' | 'targets' | 'watchlist' | 'saved';
type Target = { kind: 'slot'; index: number } | { kind: 'impact' } | null;
const TABS: Tab[] = ['builder', 'targets', 'watchlist', 'saved'];

function useMediaQuery(q: string) {
  return useSyncExternalStore(
    (cb) => { const m = window.matchMedia(q); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); },
    () => window.matchMedia(q).matches,
    () => false,
  );
}

const storageWorks = (() => {
  try { localStorage.setItem('ipl27.dreamxi.test', '1'); localStorage.removeItem('ipl27.dreamxi.test'); return true; } catch { return false; }
})();

function SaveBar({ lineup, saved, onSave }: { lineup: Lineup; saved: SavedLineup[]; onSave: (name: string, asNew: boolean) => void }) {
  const current = lineup.savedId ? saved.find((s) => s.id === lineup.savedId) : undefined;
  const [name, setName] = useState(current?.name ?? `My ${lineup.franchise} Playing XI`);
  const filled = lineup.slots.filter(Boolean).length;
  const ready = filled === XI_SIZE;
  return (
    <form className="glass flex flex-col gap-2 rounded-2xl p-3 sm:flex-row sm:items-center" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(name, !current); }}>
      <label htmlFor="dxi-name" className="sr-only">Name for this Dream XI</label>
      <input id="dxi-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="e.g. Best Bowling XI"
        className="min-w-0 flex-1 rounded-xl bg-white px-3 py-2 text-[14px] text-slate-900 outline-none ring-1 ring-slate-300 focus:ring-2 focus:ring-blue-500" />
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={!ready} className="btn-primary"><Save className="h-4 w-4" />{current ? 'Update saved XI' : 'Save Dream XI'}</button>
        {current && <button type="button" disabled={!ready} onClick={() => onSave(name, true)} className="btn-secondary">Save as new</button>}
      </div>
      {!ready && <p className="text-[12px] text-slate-500 sm:hidden">Fill all 11 slots to save ({filled}/11).</p>}
      {!ready && <p className="hidden text-[12px] text-slate-500 sm:block sm:w-28">Fill all 11 slots to save ({filled}/11).</p>}
    </form>
  );
}

export default function DreamXI() {
  const [params, setParams] = useSearchParams();
  const teamParam = params.get('team')?.toUpperCase();
  const team: FranchiseCode = isFranchiseCode(teamParam) ? teamParam : readLastTeam();
  const tabParam = params.get('tab') as Tab | null;
  const tab: Tab = tabParam && TABS.includes(tabParam) ? tabParam : 'builder';

  const { drafts, update } = useDrafts();
  const savedApi = useSavedLineups();
  const watch = useWatchlist();
  const lineup = drafts[team];
  const score = useMemo(() => scoreLineup(lineup), [lineup]);
  const [target, setTarget] = useState<Target>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const searchRef = useRef<HTMLInputElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const f = franchiseByCode(team)!;

  const go = useCallback((next: { team?: FranchiseCode; tab?: Tab }) => {
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (next.team) { n.set('team', next.team); writeLastTeam(next.team); }
      if (next.tab) { if (next.tab === 'builder') n.delete('tab'); else n.set('tab', next.tab); }
      return n;
    }, { replace: !next.tab });
    if (next.team) { setTarget(null); setSheetOpen(false); }
  }, [setParams]);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 2600); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    if (!sheetOpen) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setSheetOpen(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [sheetOpen]);

  const used = useMemo(() => {
    const m = new Map<string, string>();
    lineup.slots.forEach((s, i) => { if (s) m.set(s.key, `In XI #${i + 1}`); });
    if (lineup.impact) m.set(lineup.impact.key, 'Impact');
    return m;
  }, [lineup]);

  const firstEmpty = lineup.slots.findIndex((s) => !s);
  const targetLabel = target?.kind === 'impact' ? 'Impact Player'
    : target?.kind === 'slot' ? `${target.index + 1} · ${SLOTS[target.index].label}`
    : firstEmpty >= 0 ? `first empty slot (${firstEmpty + 1} · ${SLOTS[firstEmpty].label})` : 'XI full — choose a slot to replace';

  const openPicker = (t: Target) => {
    setTarget(t);
    if (isDesktop) {
      asideRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      setTimeout(() => searchRef.current?.focus(), 50);
    } else setSheetOpen(true);
  };

  const pick = (p: PoolPlayer) => {
    if (usedKeys(lineup).includes(p.key)) return; // never duplicate
    const t: Target = target ?? (firstEmpty >= 0 ? { kind: 'slot', index: firstEmpty } : null);
    if (!t) { setToast({ text: 'Your XI already has 11 players. Replace a player, remove one, or pick an Impact Player.', ok: false }); return; }
    update(team, (l) => {
      if (usedKeys(l).includes(p.key)) return l;
      if (t.kind === 'impact') return { ...l, impact: defaultSlot(p) };
      const slots = [...l.slots]; slots[t.index] = defaultSlot(p);
      return { ...l, slots };
    });
    setToast({ text: `${p.name} → ${t.kind === 'impact' ? 'Impact Player' : `${t.index + 1} · ${SLOTS[t.index].label}`}`, ok: true });
    setTarget(null);
    if (!isDesktop) setSheetOpen(false);
  };

  const setSlot = (i: number, fn: (l: Lineup) => Lineup['slots'][number]) => update(team, (l) => { const slots = [...l.slots]; slots[i] = fn(l); return { ...l, slots }; });
  const move = (from: number, to: number) => update(team, (l) => { const slots = [...l.slots]; [slots[from], slots[to]] = [slots[to], slots[from]]; return { ...l, slots }; });
  const clearAll = () => { if (window.confirm(`Clear your ${team} XI and Impact Player?`)) { update(team, () => emptyLineup(team)); setTarget(null); } };

  const save = (name: string, asNew: boolean) => {
    const id = savedApi.save(lineup, name, asNew ? null : lineup.savedId);
    update(team, (l) => ({ ...l, savedId: id }));
    setToast({ text: asNew ? `Saved "${name.trim() || 'Untitled XI'}"` : 'Saved XI updated', ok: true });
  };
  const load = (s: SavedLineup) => {
    const d = drafts[s.franchise];
    if (d.savedId !== s.id && usedKeys(d).length > 0 && !window.confirm(`Replace your current ${s.franchise} builder XI with "${s.name}"?`)) return;
    update(s.franchise, () => ({ franchise: s.franchise, slots: [...s.slots], impact: s.impact, captain: s.captain, viceCaptain: s.viceCaptain, savedId: s.id }));
    go({ team: s.franchise, tab: 'builder' });
  };

  const browser = (onClose?: () => void) => (
    <PoolBrowser ref={searchRef} franchise={team} used={used} targetLabel={targetLabel} onPick={pick} onClose={onClose}
      watching={watch.has} onWatch={(id) => watch.toggle(id, team)} />
  );
  const tabLabel: Record<Tab, string> = { builder: 'Playing XI Builder', targets: 'Auction Targets', watchlist: `Watchlist (${watch.items.length})`, saved: `Saved XIs (${savedApi.saved.length})` };

  return (
    <div>
      <PageHeader kicker="My tools" title="Dream Playing XI" icon={<Trophy className="h-8 w-8 text-blue-600" />}
        subtitle={<>Pick a franchise, build your Playing XI and Impact Player from its official retained players and the 282 registered auction players, check the squad balance, and explore auction targets. Everything you build stays in this browser.</>} />

      {!storageWorks && <p className="mb-4 flex gap-2 rounded-xl bg-amber-50 p-3 text-[13px] text-amber-800 ring-1 ring-amber-200"><AlertTriangle className="h-4 w-4 shrink-0" />This browser is blocking local storage, so your XIs, watchlist and notes will be lost when you leave the page.</p>}

      {/* franchise selection */}
      <nav aria-label="Choose a franchise" className="mb-4 grid grid-cols-5 gap-2 lg:grid-cols-10">
        {FRANCHISE_CODES.map((c) => {
          const n = drafts[c].slots.filter(Boolean).length;
          const on = c === team;
          return (
            <button key={c} type="button" onClick={() => go({ team: c })} aria-pressed={on} aria-label={`${TEAMS[c].name} (${n} of 11 picked)`} title={TEAMS[c].name}
              className={`group flex flex-col items-center gap-1 rounded-2xl bg-white px-1 pb-1.5 pt-2 transition ${on ? 'shadow-md ring-2 ring-blue-600' : 'ring-1 ring-slate-200 hover:-translate-y-0.5 hover:shadow-sm hover:ring-blue-200'}`}
              style={on ? { boxShadow: `inset 0 -4px 0 ${TEAMS[c].color}` } : undefined}>
              <TeamLogo code={c} className="h-12 w-12 sm:h-14 sm:w-14" />
              <span className={`text-[10.5px] font-semibold ${on ? 'text-blue-700' : 'text-slate-500'}`}>{n}/11</span>
            </button>
          );
        })}
      </nav>

      <div role="tablist" aria-label="Dream XI sections" className="scroll-strip mb-5 flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
        {TABS.map((t) => (
          <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => go({ tab: t })}
            className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] font-semibold transition ${tab === t ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{tabLabel[t]}</button>
        ))}
      </div>

      {tab === 'builder' && (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-5">
            <section aria-labelledby="dxi-xi">
              <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <h2 id="dxi-xi" className="font-display text-lg font-bold text-slate-900">C · My {team} Playing XI <span className="text-[13px] font-semibold text-slate-500">{score.filled}/11 · {score.overseas} overseas</span></h2>
                  <p className="text-[12.5px] text-slate-500">{f.name}: {f.retainedCount} retained · {f.availableSlots} slots and {f.availableOverseasSlots} overseas slots to fill at auction. Position labels are defaults — put anyone anywhere and set each player's role.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <ExportXIPdf lineup={lineup} title={savedApi.saved.find((s) => s.id === lineup.savedId)?.name ?? `My ${team} Playing XI`} />
                  <button type="button" onClick={clearAll} disabled={usedKeys(lineup).length === 0} className="btn-ghost"><Eraser className="h-4 w-4" />Clear</button>
                </div>
              </div>
              <Formation slots={lineup.slots} activeIndex={target?.kind === 'slot' ? target.index : null}
                captain={lineup.captain} viceCaptain={lineup.viceCaptain}
                onLeader={(key, k) => update(team, (l) => k === 'C'
                  ? { ...l, captain: l.captain === key ? null : key, viceCaptain: l.viceCaptain === key ? null : l.viceCaptain }
                  : { ...l, viceCaptain: l.viceCaptain === key ? null : key, captain: l.captain === key ? null : l.captain })}
                onAdd={(i) => openPicker({ kind: 'slot', index: i })}
                onRemove={(i) => setSlot(i, () => null)}
                onTag={(i, t) => setSlot(i, (l) => (l.slots[i] ? { ...l.slots[i]!, tag: t } : null))}
                onMove={move} />
            </section>

            <SaveBar key={`${team}-${lineup.savedId ?? 'new'}`} lineup={lineup} saved={savedApi.saved} onSave={save} />

            <div className="grid gap-5 2xl:grid-cols-2">
              <div>
                <h2 className="sr-only">D · Impact Player</h2>
                <ImpactPanel lineup={lineup} active={target?.kind === 'impact'} onPick={() => openPicker({ kind: 'impact' })}
                  onRemove={() => update(team, (l) => ({ ...l, impact: null }))}
                  onTag={(t) => update(team, (l) => (l.impact ? { ...l, impact: { ...l.impact, tag: t } } : l))}
                  onUse={(key) => { const p = poolByKey.get(key); if (p && !used.has(key)) update(team, (l) => ({ ...l, impact: defaultSlot(p) })); }}
                  watching={watch.has} onWatch={(id) => watch.toggle(id, team)} />
              </div>
              <ScoreCard score={score} />
            </div>
          </div>

          <aside ref={asideRef} className="hidden lg:block" aria-label="Player selection">
            <div className="glass sticky top-4 h-[calc(100vh-2rem)] overflow-hidden rounded-2xl">{browser()}</div>
          </aside>
          {!isDesktop && (
            <button type="button" onClick={() => openPicker(null)} className="btn-primary fixed bottom-4 right-4 z-30 shadow-lg lg:hidden">Browse players</button>
          )}
        </div>
      )}

      {tab === 'targets' && <AuctionTargets code={team} lineup={lineup} watch={watch.items} onWatch={(id) => watch.toggle(id, team)} onNote={(id, note) => watch.patch(id, { note })} />}
      {tab === 'watchlist' && <WatchlistPanel items={watch.items} onPatch={watch.patch} onRemove={watch.remove} />}
      {tab === 'saved' && (
        <SavedXIs saved={savedApi.saved} currentIds={new Set(FRANCHISE_CODES.map((c) => drafts[c].savedId).filter((x): x is string => !!x))}
          onLoad={load} onDelete={savedApi.remove} onRename={savedApi.rename} />
      )}

      {/* mobile / tablet player selection sheet */}
      {sheetOpen && !isDesktop && (
        <div className="fixed inset-0 z-50 flex items-end bg-slate-900/40" onClick={() => setSheetOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="Player selection" className="h-[88vh] w-full overflow-hidden rounded-t-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {browser(() => setSheetOpen(false))}
          </div>
        </div>
      )}

      {toast && (
        <div role="status" className={`fixed bottom-4 left-1/2 z-[60] flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold shadow-lg ${toast.ok ? 'bg-slate-900 text-white' : 'bg-amber-500 text-white'}`}>
          {toast.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}{toast.text}
        </div>
      )}
    </div>
  );
}
