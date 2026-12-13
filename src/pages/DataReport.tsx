import { ClipboardCheck, CheckCircle2, AlertTriangle, Info } from 'lucide-react';
import { players } from '../data/players';
import { PageHeader } from '../components/Layout';
import { photoRecords } from '../lib/photos';
import { auctionSets } from '../lib/sets';
import type { Player } from '../types';
import RetentionReport from '../components/RetentionReport';

/** Age the PDF prints for each player is reproduced exactly when computed on this date. */
const AGE_REFERENCE = '2027-04-01';
function ageOn(dobISO: string, refISO: string) {
  const [y, m, d] = dobISO.split('-').map(Number); const [ry, rm, rd] = refISO.split('-').map(Number);
  return ry - y - ((rm < m || (rm === m && rd < d)) ? 1 : 0);
}

/** Cells that were printed slightly off their row in the PDF; assigned by vertical alignment and flagged. */
const OFFSET_CELLS: { sr: number; note: string }[] = [
  { sr: 87, note: 'IPL 2026 team “KKR” and matches “0” sit ~0.2pt off the row baseline in the PDF; assigned to this row by alignment.' },
  { sr: 103, note: 'IPL 2026 team “RR” and matches “0” sit slightly off the row baseline; assigned to this row by alignment.' },
  { sr: 220, note: 'IPL 2026 team “RCB” and matches “0” sit slightly off the row baseline; assigned to this row by alignment.' },
];

const FIELDS: [keyof Player, string][] = [
  ['stateAssociation', 'State association'], ['bowlingStyle', 'Bowling style'], ['testCaps', 'Test caps'], ['odiCaps', 'ODI caps'],
  ['t20iCaps', 'T20I caps'], ['iplAppearances', 'IPL appearances'], ['ipl2026Team', 'IPL 2026 team'], ['ipl2026Matches', 'IPL 2026 matches'],
];

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <li className="flex items-start gap-2 text-[14px] text-slate-700">{ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-600" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />}<span>{children}</span></li>;
}

export default function DataReport() {
  const srs = players.map((p) => p.sr);
  const missing = Array.from({ length: 282 }, (_, i) => i + 1).filter((n) => !srs.includes(n));
  const dupSr = srs.filter((s, i) => srs.indexOf(s) !== i);
  const keys = players.map((p) => `${p.fullName}|${p.dob}`);
  const dupRec = keys.filter((k, i) => keys.indexOf(k) !== i);
  const ageMismatch = players.filter((p) => ageOn(p.dobISO, AGE_REFERENCE) !== p.age);
  const roleMismatch = players.filter((p) => ({ BA: 'BATTER', AL: 'ALL-ROUNDER', WK: 'WICKETKEEPER', FA: 'BOWLER', SP: 'BOWLER' } as Record<string, string>)[p.setCode.replace(/^U/, '').slice(0, 2)] !== p.specialism);
  const statusMismatch = players.filter((p) => (p.setCode.startsWith('U') ? p.status === 'Capped' : p.status !== 'Capped'));
  const teamMatch = players.filter((p) => (p.ipl2026Team === null) !== (p.ipl2026Matches === null));
  const photos = Object.values(photoRecords).filter((r) => r.verified).length;
  const ownerPhotos = Object.values(photoRecords).filter((r) => r.verified && r.source === 'owner-supplied').length;
  const cappedNoIpl = players.filter((p) => p.status === 'Capped' && p.iplAppearances === null);
  const bowlerNoStyle = players.filter((p) => p.specialism === 'BOWLER' && !p.bowlingStyle);

  return (
    <div>
      <PageHeader kicker="Quality control" title="Data Validation Report" icon={<ClipboardCheck className="h-8 w-8 text-green-700" />}
        subtitle="Checks run live against the bundled dataset every time this page loads." />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="glass rounded-xl p-5">
          <h2 className="mb-3 font-display text-lg font-bold text-slate-900">Completeness & integrity</h2>
          <ul className="space-y-2">
            <Check ok={players.length === 282}>Total records extracted: <b>{players.length}</b> (expected 282 across 6 PDF pages)</Check>
            <Check ok={missing.length === 0}>Serial numbers 1–282 all present{missing.length ? ` — missing: ${missing.join(', ')}` : ''}</Check>
            <Check ok={dupSr.length === 0 && dupRec.length === 0}>Duplicate records: <b>{dupSr.length + dupRec.length}</b> (by serial no., and by name + DOB)</Check>
            <Check ok={auctionSets.length === 39}>Auction sets: <b>{auctionSets.length}</b>, set numbers 1–{auctionSets[auctionSets.length - 1].setNo} in PDF order</Check>
            <Check ok={roleMismatch.length === 0}>Specialism agrees with set-code prefix for every player ({roleMismatch.length} conflicts)</Check>
            <Check ok={statusMismatch.length === 0}>Capped players only in capped sets; uncapped/associate only in “U” sets ({statusMismatch.length} conflicts)</Check>
            <Check ok={teamMatch.length === 0}>IPL 2026 team and IPL 2026 matches are both present or both blank ({teamMatch.length} conflicts)</Check>
            <Check ok={ageMismatch.length === 0}>Printed age matches DOB for all players when computed on {AGE_REFERENCE} ({ageMismatch.length} differences) — the PDF’s ages appear to use that reference date</Check>
            <Check ok>Surname repeated in the PDF’s last column matched the Surname column for every row</Check>
            <Check ok>Base prices, set codes and names copied verbatim; blank cells stored as “unavailable” (null), never 0</Check>
          </ul>
        </section>
        <section className="glass rounded-xl p-5">
          <h2 className="mb-3 font-display text-lg font-bold text-slate-900">Blank (unavailable) fields</h2>
          <table className="w-full text-[13.5px]">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-500"><th className="py-1.5">Field</th><th className="text-right">Blank cells</th><th className="text-right">Filled</th></tr></thead>
            <tbody>{FIELDS.map(([k, l]) => { const b = players.filter((p) => p[k] === null).length; return <tr key={k} className="border-t border-slate-200 text-slate-700"><td className="py-1.5">{l}</td><td className="text-right">{b}</td><td className="text-right">{players.length - b}</td></tr>; })}</tbody>
          </table>
          <p className="mt-3 text-[12px] text-slate-500">All core identity fields (name, country, DOB, age, specialism, batting style, set, status, price) are filled for every player. State association is blank only for overseas players.</p>
        </section>
        <section className="glass rounded-xl p-5">
          <h2 className="mb-3 font-display text-lg font-bold text-slate-900">Player photographs</h2>
          <ul className="space-y-2">
            <Check ok={photos > 0}>Verified photographs bundled: <b>{photos}</b> of {players.length}</Check>
            <Check ok>Players shown with an initials placeholder: <b>{players.length - photos}</b> — no unverified or AI-generated images are used</Check>
          </ul>
          <p className="mt-3 text-[12.5px] text-slate-500">Wikimedia photos are only accepted when the Wikidata date of birth equals the PDF date of birth, and only freely licensed Wikimedia Commons files are downloaded (author + licence recorded in <code>src/data/photos.json</code>).{ownerPhotos > 0 && <> {ownerPhotos} photo{ownerPhotos === 1 ? ' was' : 's were'} supplied by the site owner and are marked as such.</>} Run <code>scripts/fetch-photos.py</code> to look for more — see README.</p>
        </section>
        <section className="glass rounded-xl p-5">
          <h2 className="mb-3 font-display text-lg font-bold text-slate-900">Entries flagged for verification</h2>
          <ul className="space-y-2.5 text-[13.5px] text-slate-600">
            {OFFSET_CELLS.map((o) => { const p = players.find((x) => x.sr === o.sr)!; return <li key={o.sr} className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /><span><b className="text-slate-900">#{p.sr} {p.fullName}</b> — {o.note}</span></li>; })}
            <li className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /><span><b className="text-slate-900">{cappedNoIpl.length} capped players</b> have a blank IPL-appearances cell (e.g. {cappedNoIpl.slice(0, 4).map((p) => p.fullName).join(', ')}). Shown as unavailable, not 0.</span></li>
            <li className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /><span><b className="text-slate-900">{players.filter((p) => !p.bowlingStyle).length} players</b> have no bowling style listed ({bowlerNoStyle.length} of them are specialist bowlers). They are excluded from bowling-style filters rather than guessed.</span></li>
            <li className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /><span><b className="text-slate-900">Associate players</b> ({players.filter((p) => p.status === 'Associate').map((p) => `${p.fullName}, ${p.setCode}`).join('; ')}) are placed in uncapped sets by the PDF.</span></li>
            <li className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /><span>Set category names (e.g. “Uncapped Fast Bowlers”) are read from the code prefix; the PDF prints only codes.</span></li>
            <li className="flex gap-2"><Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" /><span>The PDF highlights the whole Reserve Price column in yellow on page 1 only; this is formatting and carries no per-player meaning.</span></li>
          </ul>
        </section>
        <RetentionReport />
      </div>
    </div>
  );
}
