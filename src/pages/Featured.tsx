import { Link } from 'react-router-dom';
import { Star, MonitorPlay, Download, CheckCircle2, XCircle } from 'lucide-react';
import { featured, featuredTier, FEATURED_RULES } from '../lib/marquee';
import { players } from '../data/players';
import { PageHeader } from '../components/Layout';
import PlayerCard from '../components/PlayerCard';
import { downloadCSV } from '../lib/csv';
import { intlCaps, priceLabel, dash } from '../lib/format';
import { useStore } from '../lib/store';

/** Names suggested for investigation — checked against the rule, not automatically included. */
const RESEARCH_CANDIDATES = ['Ben Stokes', 'Daryl Mitchell', 'Rachin Ravindra', 'Wanindu Hasaranga', 'Trent Boult', 'Matheesha Pathirana', 'Shimron Hetmyer', 'Anrich Nortje', 'Shai Hope', 'Kusal Mendis', 'Mohammad Nabi', 'Deepak Chahar', 'Adam Milne', 'Gerald Coetzee'];

export default function Featured() {
  const { openProfile } = useStore();
  const t1 = featured.filter((f) => f.tier === 1), t2 = featured.filter((f) => f.tier === 2);
  const { tier1, tier2 } = FEATURED_RULES;
  return (
    <div>
      <PageHeader kicker="Auction" title="Marquee / Featured Players" icon={<Star className="h-8 w-8 text-amber-600" />}
        subtitle="The auction PDF does not designate any marquee players. This page is an Auction Hub editorial selection built from a transparent, reproducible rule using only numbers printed in the PDF."
        actions={<>
          <Link to="/present/featured" className="btn-secondary"><MonitorPlay className="h-4 w-4" /> Present</Link>
          <button type="button" className="btn-ghost" onClick={() => downloadCSV(featured.map((f) => f.player), 'ipl2027-featured')}><Download className="h-4 w-4" /> CSV</button>
        </>} />

      <div className="glass mb-7 grid gap-4 rounded-xl p-5 md:grid-cols-2">
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-amber-600">Tier 1 · Headliners ({t1.length})</div>
          <p className="mt-1 text-[14px] text-slate-600">Capped <b>and</b> registered at the top reserve of {priceLabel(tier1.price)} <b>and</b> at least {tier1.minIntl} international caps (Test+ODI+T20I) <b>or</b> {tier1.minIpl} IPL appearances.</p>
        </div>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-widest text-amber-700">Tier 2 · Proven experience ({t2.length})</div>
          <p className="mt-1 text-[14px] text-slate-600">Any other capped player with at least {tier2.minIntl} international caps <b>or</b> {tier2.minIpl} IPL appearances, whatever their reserve price.</p>
        </div>
        <p className="text-[12px] text-slate-500 md:col-span-2">Caps measure experience, not current form or quality. Blank PDF cells count as 0 for this rule only. No official “marquee” label is implied.</p>
      </div>

      <h2 className="mb-3 font-display text-xl font-bold text-slate-900">Tier 1 · Headliners</h2>
      <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">{t1.map((f) => <PlayerCard key={f.player.id} player={f.player} variant="featured" />)}</div>

      <h2 className="mb-3 font-display text-xl font-bold text-slate-900">Tier 2 · Proven experience</h2>
      <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{t2.map((f) => <PlayerCard key={f.player.id} player={f.player} />)}</div>

      <div className="glass overflow-x-auto rounded-xl p-5">
        <h3 className="font-display text-[16px] font-bold text-slate-900">Research candidates checked against the rule</h3>
        <p className="mb-3 text-[12.5px] text-slate-500">Players suggested for investigation, and whether the PDF numbers qualify them.</p>
        <table className="w-full min-w-[640px] text-[13px]">
          <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-500"><th className="py-1.5">Player</th><th>Reserve</th><th>Intl caps</th><th>IPL apps</th><th>Result</th></tr></thead>
          <tbody>
            {RESEARCH_CANDIDATES.map((n) => {
              const p = players.find((x) => x.fullName === n);
              if (!p) return <tr key={n} className="border-t border-slate-200"><td className="py-2">{n}</td><td colSpan={4} className="text-rose-600">Not found in the PDF</td></tr>;
              const f = featuredTier(p);
              return (
                <tr key={n} className="border-t border-slate-200 text-slate-700">
                  <td className="py-2"><button type="button" className="font-semibold hover:underline" onClick={() => openProfile(p.id)}>{n}</button></td>
                  <td>{priceLabel(p.basePriceLakh)}</td><td>{intlCaps(p)}</td><td>{dash(p.iplAppearances)}</td>
                  <td>{f ? <span className="inline-flex items-center gap-1 text-green-700"><CheckCircle2 className="h-4 w-4" /> Tier {f.tier}</span> : <span className="inline-flex items-center gap-1 text-slate-500"><XCircle className="h-4 w-4" /> Below thresholds</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
