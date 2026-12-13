import { useMemo } from 'react';
import { Plus, RefreshCw, Sparkles, X } from 'lucide-react';
import { NEEDS, impactSuggestions, lineupGaps, poolByKey, reasonsFor, type Lineup, type RoleTag } from '../../lib/dreamXi';
import { franchiseByCode } from '../../lib/retentions';
import { roleLabel } from '../../lib/format';
import { PoolAvatar, SourceBadge, SuggestionBadge, Origin, WatchButton } from './Bits';
import { priceText, roleText } from './text';
import { RoleSelect } from './Formation';

/** Impact Player: one extra player outside the XI, plus gap-based suggestions from the auction list. */
export default function ImpactPanel({ lineup, active, onPick, onRemove, onTag, onUse, watching, onWatch }: {
  lineup: Lineup; active: boolean; onPick: () => void; onRemove: () => void; onTag: (t: RoleTag | null) => void; onUse: (key: string) => void;
  watching: (id: string) => boolean; onWatch: (id: string) => void;
}) {
  const f = franchiseByCode(lineup.franchise);
  const { suggestions, basis } = useMemo(() => impactSuggestions(lineup), [lineup]);
  const chosen = lineup.impact ? poolByKey.get(lineup.impact.key) : undefined;

  const why = useMemo(() => {
    if (!chosen) return [];
    if (!chosen.auction) {
      return [`Retained by ${lineup.franchise} at ${priceText(chosen).replace('Retained at ', '')} (official retained list).`, 'The retained list has no role, so the reason depends on the role you assign.'];
    }
    const gap = lineupGaps(lineup).find((g) => NEEDS.find((n) => n.id === g.id)?.match(chosen.auction!));
    return reasonsFor(chosen.auction, lineup.franchise, f, gap?.why);
  }, [chosen, lineup, f]);

  return (
    <section className="glass rounded-2xl p-4 sm:p-5" aria-labelledby="dxi-impact">
      <h2 id="dxi-impact" className="mb-1 flex items-center gap-2 font-display text-lg font-bold text-slate-900"><Sparkles className="h-5 w-5 text-sky-500" />Impact Player</h2>
      <p className="mb-3 text-[12.5px] text-slate-500">One extra player who is not in your XI.</p>

      {chosen && lineup.impact ? (
        <div className={`rounded-2xl bg-white p-3 ring-1 ${active ? 'ring-2 ring-blue-500' : 'ring-slate-200'}`}>
          <div className="flex items-start gap-3">
            <PoolAvatar p={chosen} className="h-14 w-14" textSize="text-[14px]" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5"><span className="text-[15px] font-bold text-slate-900">{chosen.name}</span><SourceBadge kind={chosen.kind} /></div>
              <div className="text-[12.5px] text-slate-600">{roleText(chosen)}</div>
              <div className="flex flex-wrap items-center gap-x-2"><Origin p={chosen} /><span className="text-[12px] font-semibold text-slate-600">{priceText(chosen)}</span></div>
            </div>
            <div className="flex shrink-0 gap-1">
              <button type="button" onClick={onPick} className="btn-ghost !p-2" aria-label="Replace Impact Player" title="Replace"><RefreshCw className="h-4 w-4" /></button>
              <button type="button" onClick={onRemove} className="btn-ghost !p-2 hover:!text-rose-600" aria-label="Remove Impact Player" title="Remove"><X className="h-4 w-4" /></button>
            </div>
          </div>
          <div className="mt-2 max-w-xs"><RoleSelect value={lineup.impact.tag} datasetTag={chosen.tag} onChange={onTag} label="Impact Player role" /></div>
          <div className="mt-2 rounded-xl bg-slate-50 p-2.5">
            <div className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">Why this player could be useful</div>
            <ul className="list-disc space-y-0.5 pl-4 text-[12.5px] text-slate-700">{why.map((w) => <li key={w}>{w}</li>)}</ul>
          </div>
        </div>
      ) : (
        <button type="button" onClick={onPick} className={`flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-[13px] font-semibold transition ${active ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-500 hover:border-blue-400 hover:text-blue-700'}`}>
          <Plus className="h-4 w-4" />Choose an Impact Player
        </button>
      )}

      <div className="mt-4">
        <div className="mb-1 flex items-center gap-2"><h3 className="text-[13px] font-bold text-slate-800">Suggested Impact Players</h3><SuggestionBadge /></div>
        <p className="mb-2 text-[12px] text-slate-500">{basis} Suggestions come from the auction list because the retained list has no roles; you can still pick any retained player yourself.</p>
        {suggestions.length === 0 ? <p className="rounded-xl bg-slate-50 p-3 text-[12.5px] text-slate-500">No eligible auction players left for these needs.</p> : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {suggestions.map((s) => {
              const p = poolByKey.get(s.player.id)!;
              return (
                <li key={s.player.id} className="flex flex-col rounded-xl bg-white p-2.5 ring-1 ring-slate-200">
                  <div className="flex items-start gap-2">
                    <PoolAvatar p={p} className="h-10 w-10" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-bold text-slate-900">{s.player.fullName}</div>
                      <div className="text-[11.5px] text-slate-500">{roleLabel(s.player)} · {priceText(p)}</div>
                      <Origin p={p} compact />
                    </div>
                    <WatchButton on={watching(s.player.id)} onClick={() => onWatch(s.player.id)} />
                  </div>
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11.5px] text-slate-600">{s.reasons.slice(0, 3).map((r) => <li key={r}>{r}</li>)}</ul>
                  <button type="button" onClick={() => onUse(s.player.id)} className="btn-ghost mt-2 !py-1.5 !text-[12px]">Use as Impact Player</button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
