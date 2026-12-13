import { Link } from 'react-router-dom';
import { CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import type { ReactNode } from 'react';
import { players } from '../data/players';
import { retainedPlayers, retentionPdfFooters, retentionPdfPlayers, rosterChanges } from '../data/retentions';
import { dataDefinitions, dataDiscrepancies, dataSources, manualReviews } from '../data/franchises';
import { franchiseSummaries, retentionTotals as T } from '../lib/retentions';
import { priceCrore } from '../lib/format';
import { retainedPhotoFor } from '../lib/photos';
import { DiscrepancyCallout, SourceNote } from './RetentionBits';

function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return <li className="flex items-start gap-2 text-[14px] text-slate-700">{ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />}<span>{children}</span></li>;
}

const norm = (s: string) => s.normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').toLowerCase().split(/\s+/).filter(Boolean).join(' ');

/** Live retention checks, shown on the Data Validation page. Mirrors scripts/validate-data.mjs. */
export default function RetentionReport() {
  const ids = new Set(retainedPlayers.map((p) => p.id));
  const auctionNames = new Set(players.map((p) => norm(p.fullName)));
  const nameOverlap = retainedPlayers.filter((p) => auctionNames.has(norm(p.name)));
  // Reconciliation is against the retention-list players as printed (before trades / retirements).
  const sumL = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const P = retentionPdfPlayers;
  const pdfT = { retained: P.length, overseas: P.filter((p) => p.isOverseas).length, traded: P.filter((p) => p.isTraded).length, salary: sumL(P.map((p) => p.salaryLakh)) };
  const recon = franchiseSummaries.map((f) => {
    const pdf = retentionPdfFooters[f.code], ann = f.record.retentionAnnouncement;
    const ps = P.filter((p) => p.franchise === f.code), n = ps.length, os = ps.filter((p) => p.isOverseas).length, sal = sumL(ps.map((p) => p.salaryLakh));
    const ok = n === pdf.retainedPlayers && n === ann.retainedPlayers
      && os === pdf.overseasPlayers && os === ann.overseasPlayers
      && sal === pdf.totalMoneySpentLakh && sal + pdf.retentionDeductionLakh === ann.totalMoneySpentLakh;
    return { f, ok };
  });
  const overLimit = franchiseSummaries.filter((f) => f.availableSlots < 0 || f.availableOverseasSlots < 0);
  const bad = recon.filter((r) => !r.ok);
  const retainedPhotos = retainedPlayers.filter((p) => retainedPhotoFor(p.id)).length;
  const ownerPhotos = retainedPlayers.filter((p) => retainedPhotoFor(p.id)?.source === 'owner-supplied').length;
  const documentedGap =dataDiscrepancies.reduce((a, d) => a + d.conflictingValueLakh - d.activeValueLakh, 0);

  return (
    <section className="glass rounded-xl p-5 lg:col-span-2">
      <h2 className="mb-1 font-display text-lg font-bold text-slate-900">2027 retentions & franchise purses</h2>
      <p className="mb-3 text-[12.5px] text-slate-500"><SourceNote source={dataSources.retentionPdf} /> · <SourceNote source={dataSources.retentionArticle} /> · <SourceNote source={dataSources.auctionOverview} /></p>
      <div className="grid gap-5 lg:grid-cols-2">
        <ul className="space-y-2">
          <Check ok={pdfT.retained === 184}>Retention list: <b>{pdfT.retained}</b> players (official: 184)</Check>
          <Check ok={pdfT.overseas === 55}>Overseas on the retention list: <b>{pdfT.overseas}</b> (official: 55)</Check>
          <Check ok={pdfT.traded === 14}>Marked traded “(T)” on the retention list: <b>{pdfT.traded}</b></Check>
          <Check ok={overLimit.length === 0}>After {rosterChanges.length} roster change{rosterChanges.length === 1 ? '' : 's'} (trades / retirements): <b>{T.retained}</b> players in squads ({T.overseas} overseas, {T.traded} traded); every squad within 25 players / 8 overseas{overLimit.length ? ` — over the limit: ${overLimit.map((f) => f.code).join(', ')}` : ''}</Check>
          <Check ok={ids.size === retainedPlayers.length}>Retained player ids unique ({ids.size} of {retainedPlayers.length})</Check>
          <Check ok={bad.length === 0}>All 10 franchises: player count, overseas count and salary total match both the PDF footer and the announcement{bad.length ? ` — mismatched: ${bad.map((b) => b.f.code).join(', ')}` : ''}</Check>
          <Check ok={pdfT.salary === 98855}>Retention-list player salaries (recalculated): <b>{priceCrore(pdfT.salary)}</b> = {pdfT.salary.toLocaleString('en-IN')} lakh</Check>
          <Check ok={T.retentionDeductionLakh === 1350}>Retention deductions: <b>{priceCrore(T.retentionDeductionLakh)}</b> = {T.retentionDeductionLakh.toLocaleString('en-IN')} lakh</Check>
          <Check ok={pdfT.salary + T.retentionDeductionLakh === 100205}>Total retention spend: <b>{priceCrore(pdfT.salary + T.retentionDeductionLakh)}</b> = {(pdfT.salary + T.retentionDeductionLakh).toLocaleString('en-IN')} lakh</Check>
          <Check ok={T.availableSlots >= 66}>Available slots: <b>{T.availableSlots}</b>, including <b>{T.availableOverseasSlots}</b> overseas (announcement: 66 incl. 25, before roster changes)</Check>
          <Check ok={nameOverlap.length === 0 && players.length === 282}>Retained players kept separate from the {players.length}-player auction list ({nameOverlap.length} name overlaps)</Check>
          <Check ok={retainedPhotos > 0}>Retained-player photos: <b>{retainedPhotos}</b> verified of {retainedPlayers.length}; the other {retainedPlayers.length - retainedPhotos} show a default avatar. Wikimedia photos are accepted only when exactly one Wikidata cricketer matches the name, nationality and an IPL franchise{ownerPhotos > 0 && <>; {ownerPhotos} photo{ownerPhotos === 1 ? ' was' : 's were'} supplied by the site owner</>}.</Check>
          <Check ok={T.purseGapLakh === documentedGap}>Active purses total <b>{priceCrore(T.activePurseLakh)}</b>: the announcement’s {priceCrore(T.announcedPurseLakh)}, plus {priceCrore(T.rosterAdjustmentLakh)} from roster changes, minus {priceCrore(T.purseGapLakh)} explained by the documented discrepancy below</Check>
        </ul>
        <div className="space-y-3">
          {dataDiscrepancies.map((d) => <DiscrepancyCallout key={d.id} d={d} />)}
          <ul className="space-y-2.5 text-[13.5px] text-slate-600">
            {manualReviews.map((m) => {
              const a = players.find((p) => p.id === m.auctionPlayerId), r = retainedPlayers.find((p) => p.id === m.retainedPlayerId);
              return <li key={m.id} className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /><span><b className="text-slate-900">Manual review:</b> retained <Link to={`/franchises/${r?.franchise}`} className="text-blue-600 hover:underline">{r?.name} ({r?.franchise})</Link> and auction <Link to={`/player/${a?.id}`} className="text-blue-600 hover:underline">#{a?.sr} {a?.fullName}</Link> are <b>kept as separate records</b>. {m.reason}</span></li>;
            })}
            {dataDefinitions.map((d) => <li key={d.id} className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /><span><b className="text-slate-900">{d.title}.</b> {d.note}</span></li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}
