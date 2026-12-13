import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import type { FranchiseCode } from '../../types';
import { auctionTargets, poolByKey, type Lineup } from '../../lib/dreamXi';
import { priceCrore, priceLabel, roleLabel } from '../../lib/format';
import { StatTile } from '../RetentionBits';
import { StatusBadge, TeamBadge } from '../Badges';
import { PoolAvatar, Origin, SuggestionBadge, WatchButton } from './Bits';
import TeamLogo from '../TeamLogo';
import type { WatchItem } from '../../lib/dreamXiStore';

/**
 * Franchise-wise auction targets: role groups from the 282 registered players, filtered by the franchise's purse and
 * overseas slots, prioritised by gaps in the visitor's own XI. Analytical suggestions only.
 */
export default function AuctionTargets({ code, lineup, watch, onWatch, onNote }: {
  code: FranchiseCode; lineup: Lineup; watch: WatchItem[]; onWatch: (id: string) => void; onNote: (id: string, note: string) => void;
}) {
  const t = useMemo(() => auctionTargets(code, lineup), [code, lineup]);
  const f = t.franchise;
  const byId = new Map(watch.map((w) => [w.id, w]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold text-slate-900"><TeamLogo code={code} className="h-10 w-10" />{f.name} — Suggested Auction Targets</h2>
        <SuggestionBadge />
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="Retained players" value={f.retainedCount} sub={`${f.overseasCount} overseas`} />
        <StatTile label="Slots to fill" value={f.availableSlots} />
        <StatTile label="Overseas slots" value={f.availableOverseasSlots} />
        <StatTile label="Remaining purse" value={priceCrore(f.purseLakh)} warn={f.discrepancies.length > 0} sub={f.discrepancies.length > 0 ? 'official sources differ — see Franchises page' : undefined} />
      </div>

      <div className="space-y-1.5 rounded-xl bg-amber-50 p-3.5 text-[12.5px] text-amber-900 ring-1 ring-amber-200">
        <p className="flex gap-1.5 font-semibold"><Info className="mt-px h-4 w-4 shrink-0" />Analytical suggestions only — not official {code} targets and not a prediction of who {code} will buy.</p>
        <ul className="list-disc space-y-0.5 pl-6">
          <li><b>Limitation:</b> the official retained list gives no player roles, so {code}'s squad gaps cannot be measured from the data.{' '}
            {t.gapsKnown ? <>Priorities below come from the roles in <b>your</b> {code} Dream XI.</> : <>Build and tag your {code} Dream XI to prioritise groups by its gaps; until then every role group is shown equally.</>}</li>
          <li>Only players whose base price fits the {priceCrore(f.purseLakh)} remaining purse are listed{t.osOpen ? '' : <>, and only Indian players because {code} has <b>no overseas slots</b> left</>}. Players already in your {code} XI are left out.</li>
          <li>Within each group, players are ordered by data only: played for {code} in IPL 2026 first, then capped status, international caps, IPL appearances and base price. This is an ordering, not a quality rating.</li>
        </ul>
      </div>

      {f.availableSlots <= 0 ? <p className="rounded-xl bg-slate-50 p-4 text-[13px] text-slate-600">{code} has no squad slots left to fill.</p> : t.groups.map((g) => (
        <section key={g.need.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5">
            <h3 className="font-display text-[15px] font-bold text-slate-900">{g.need.label}</h3>
            {g.priority
              ? <span className="rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-bold text-white">Priority · {g.priority}</span>
              : <span className="text-[11.5px] text-slate-500">{t.gapsKnown ? 'No gap found in your XI for this role' : 'Not prioritised'}</span>}
          </header>
          {g.rows.length === 0 ? <p className="p-4 text-[12.5px] text-slate-500">No eligible auction players in this role.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-[13px]">
                <thead className="text-[11px] uppercase tracking-wider text-slate-500">
                  <tr><th className="px-4 py-2 font-semibold">Player</th><th className="px-3 py-2 font-semibold">Role</th><th className="px-3 py-2 font-semibold">Base price</th><th className="px-3 py-2 font-semibold">Why consider</th><th className="px-3 py-2 font-semibold"><span className="sr-only">Watchlist and note</span></th></tr>
                </thead>
                <tbody>
                  {g.rows.map(({ player: p, reasons }) => {
                    const pp = poolByKey.get(p.id)!;
                    const w = byId.get(p.id);
                    return (
                      <tr key={p.id} className="border-t border-slate-100 align-top">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <PoolAvatar p={pp} className="h-10 w-10" />
                            <div className="min-w-0">
                              <Link to={`/player/${p.id}`} className="font-semibold text-slate-900 hover:text-blue-700 hover:underline">{p.fullName}</Link>
                              <div className="flex flex-wrap items-center gap-1.5"><Origin p={pp} compact /><StatusBadge status={p.status} />{p.ipl2026Team && <TeamBadge team={p.ipl2026Team} />}</div>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">{roleLabel(p)}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-bold text-blue-700">{priceLabel(p.basePriceLakh)}</td>
                        <td className="px-3 py-2.5"><ul className="list-disc space-y-0.5 pl-4 text-[12px] text-slate-600">{reasons.map((r) => <li key={r}>{r}</li>)}</ul></td>
                        <td className="w-56 px-3 py-2.5">
                          <div className="flex items-start gap-1.5">
                            <WatchButton on={!!w} onClick={() => onWatch(p.id)} />
                            {w
                              ? <textarea value={w.note} onChange={(e) => onNote(p.id, e.target.value)} rows={2} maxLength={1000} placeholder="Your note…" aria-label={`Note on ${p.fullName}`}
                                  className="min-w-0 flex-1 resize-y rounded-lg bg-white px-2 py-1 text-[12px] text-slate-700 outline-none ring-1 ring-slate-200 focus:ring-2 focus:ring-blue-500" />
                              : <span className="pt-1.5 text-[11.5px] text-slate-400">Star to save & add a note</span>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
