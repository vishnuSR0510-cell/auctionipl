// Data validation for the IPL 2027 Auction Hub.   Run with:  npm run validate
//
// Checks the 282-player auction dataset and the 2027 retention / franchise data against the
// official figures. Exits with code 1 if any check fails. Known, documented source discrepancies
// are REPORTED (not failed); an undocumented one fails.
//
// No dependencies: plain Node.js (v20+). Reads the JSON sources in data-source/ and confirms the
// generated TypeScript files in src/data/ still contain exactly the same data.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));

/** Read every `export const name = <JSON>;` from a generated .ts file. */
function readGeneratedTS(p) {
  const out = {};
  for (const chunk of readFileSync(join(ROOT, p), 'utf8').split(/\nexport const /).slice(1)) {
    const name = chunk.match(/^(\w+)/)[1];
    // The value ends at the first ";" that ends a line (JSON lines never do); comments may follow it.
    const rest = chunk.slice(chunk.indexOf('= ') + 2);
    const body = rest.slice(0, rest.search(/;\s*(\n|$)/)).replace(/\s+as const$/, '');
    out[name] = JSON.parse(body);
  }
  return out;
}

// ---------------------------------------------------------------- expected official figures
// From the official retention announcement / PDF and the auction-list announcement (see README).
const EXPECT = {
  auctionPlayers: 282,
  retained: 184,
  overseas: 55,
  traded: 14,
  playerSalaryLakh: 98855, // ₹988.55 Cr
  retentionDeductionLakh: 1350, // ₹13.50 Cr
  totalRetentionSpendLakh: 100205, // ₹1,002.05 Cr
  announcedPurseLakh: 29795, // ₹297.95 Cr (retention announcement)
  miActivePurseLakh: 3025, // ₹30.25 Cr (auction overview page, confirmed by project owner)
  availableSlots: 66,
  availableOverseasSlots: 25,
};
const CODES = ['CSK', 'DC', 'GT', 'KKR', 'LSG', 'MI', 'PBKS', 'RR', 'RCB', 'SRH'];

// ---------------------------------------------------------------- tiny reporter
let failed = 0;
const lines = [];
function check(ok, msg, detail = '') {
  if (!ok) failed++;
  lines.push(`${ok ? '  ✓' : '  ✗'} ${msg}${!ok && detail ? `\n      → ${detail}` : ''}`);
}
const section = (t) => lines.push(`\n${t}`);
const info = (msg) => lines.push(`  ℹ ${msg}`);
const cr = (lakh) => `₹${(lakh / 100).toFixed(2)} Cr`;
const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const norm = (s) => s.normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').toLowerCase().split(/\s+/).filter(Boolean).join(' ');

// ---------------------------------------------------------------- load
const auction = readJSON('data-source/players.json');
const auctionTS = readGeneratedTS('src/data/players.ts');
const ret = readJSON('data-source/retentions.json');
const retTS = readGeneratedTS('src/data/retentions.ts');
const fr = readJSON('data-source/franchises-2027.json');
const frTS = readGeneratedTS('src/data/franchises.ts');
const R = ret.players; // retention-list players exactly as printed in the PDF
const rc = readJSON('data-source/roster-changes-2027.json');

/** Apply trades / retirements to the retention list. Must stay identical to apply_changes() in scripts/build_retention_data.py. */
function applyChanges(pdfPlayers, changes) {
  const players = pdfPlayers.map((p) => ({ ...p }));
  const adjust = Object.fromEntries(CODES.map((c) => [c, 0]));
  const find = (id) => players.find((p) => p.id === id);
  for (const ch of changes) {
    if (ch.type === 'retirement') {
      const p = find(ch.playerId);
      if (!p) throw new Error(`roster change ${ch.id}: unknown player ${ch.playerId}`);
      adjust[p.franchise] += p.salaryLakh;
      players.splice(players.indexOf(p), 1);
    } else if (ch.type === 'trade') {
      for (const m of ch.moves) {
        const p = find(m.playerId);
        if (!p) throw new Error(`roster change ${ch.id}: unknown player ${m.playerId}`);
        adjust[m.from] += p.salaryLakh;
        adjust[m.to] -= m.newSalaryLakh;
        const order = Math.max(0, ...players.filter((q) => q.franchise === m.to).map((q) => q.pdfOrder)) + 1;
        Object.assign(p, { franchise: m.to, salaryLakh: m.newSalaryLakh, isTraded: true, pdfOrder: order, rosterChangeId: ch.id });
      }
    } else throw new Error(`unknown roster change type ${ch.type}`);
  }
  return { players, adjust };
}
const current = applyChanges(R, rc.changes);

// ---------------------------------------------------------------- 1. auction dataset
section('1. Auction-listed players (282-player official list)');
check(auction.length === EXPECT.auctionPlayers, `Auction dataset has ${auction.length} players (expected ${EXPECT.auctionPlayers})`);
check(eq(auctionTS.players, auction), 'src/data/players.ts matches data-source/players.json');
check(new Set(auction.map((p) => p.id)).size === auction.length, 'Auction player ids are unique');
check(eq(auction.map((p) => p.sr), Array.from({ length: 282 }, (_, i) => i + 1)), 'Serial numbers 1–282 present and in order');

// ---------------------------------------------------------------- 2. generated files in sync
section('2. Generated TypeScript files are in sync with their JSON sources');
check(eq(retTS.retentionPdfPlayers, R), 'src/data/retentions.ts retention-list players match data-source/retentions.json', 're-run scripts/build_retention_data.py');
check(eq(retTS.rosterChanges, rc.changes) && eq(retTS.retainedPlayers, current.players) && eq(retTS.purseAdjustmentsLakh, current.adjust),
  'src/data/retentions.ts current squads + purse adjustments match data-source/roster-changes-2027.json', 're-run scripts/build_retention_data.py');
check(eq(retTS.retentionPdfFooters, ret.pdfFooters), 'src/data/retentions.ts footers match data-source/retentions.json');
check(eq(frTS.franchises, fr.franchises) && eq(frTS.dataSources, fr.sources) && eq(frTS.dataDiscrepancies, fr.discrepancies) && eq(frTS.manualReviews, fr.manualReview),
  'src/data/franchises.ts matches data-source/franchises-2027.json', 're-run scripts/build_retention_data.py');

// ---------------------------------------------------------------- 3. retained players
section('3. Retained players (official Retained Player List PDF)');
check(R.length === EXPECT.retained, `${R.length} retained players (expected ${EXPECT.retained})`);
check(R.filter((p) => p.isOverseas).length === EXPECT.overseas, `${R.filter((p) => p.isOverseas).length} overseas retained players (expected ${EXPECT.overseas})`);
check(R.filter((p) => p.isTraded).length === EXPECT.traded, `${R.filter((p) => p.isTraded).length} players marked traded (expected ${EXPECT.traded})`);
check(new Set(R.map((p) => p.id)).size === R.length, 'Retained player ids are unique');
check(R.every((p) => Number.isInteger(p.salaryLakh) && p.salaryLakh > 0), 'Every salary is a positive whole number of lakh');
check(R.every((p) => CODES.includes(p.franchise)), 'Every retained player belongs to one of the ten franchises');
const badShape = R.filter((p) => Object.keys(p).sort().join() !== 'franchise,id,isOverseas,isTraded,name,pdfOrder,retentionStatus,salaryLakh,season,source');
check(badShape.length === 0, 'Retained records hold only PDF fields (no invented DOB, role, country or previous team)', badShape.map((p) => p.id).join(', '));

// ---------------------------------------------------------------- 4. no merging with auction list
section('4. Retained players are kept separate from the auction list');
const auctionIds = new Set(auction.map((p) => p.id));
check(R.every((p) => !auctionIds.has(p.id)), 'No retained id is reused as an auction id');
const auctionNames = new Map(auction.map((p) => [norm(p.fullName), p]));
const sameName = R.filter((p) => auctionNames.has(norm(p.name)));
check(sameName.length === 0, 'No retained player name also appears in the auction list', sameName.map((p) => p.name).join(', '));
check(R.every((p) => !('auctionPlayerId' in p) && !('sr' in p)), 'Retained records carry no auction fields (datasets not merged)');
for (const m of fr.manualReview) {
  const a = auction.find((p) => p.id === m.auctionPlayerId), r = R.find((p) => p.id === m.retainedPlayerId);
  check(Boolean(a && r), `Manual-review pair exists: ${m.retainedPlayerId} / ${m.auctionPlayerId}`);
  if (a && r) info(`Manual review: retained "${r.name}" (${r.franchise}) vs auction #${a.sr} "${a.fullName}" → ${m.decision} (${m.decidedOn})`);
}

// ---------------------------------------------------------------- 5. per-franchise reconciliation
section('5. Per-franchise reconciliation (counts and money in INR lakh)');
check(eq(fr.franchises.map((f) => f.code).sort(), [...CODES].sort()), 'Exactly the ten franchises: ' + CODES.join(', '));
const capTotals = new Set();
for (const f of fr.franchises) {
  const rs = R.filter((p) => p.franchise === f.code);
  const pdf = ret.pdfFooters[f.code];
  const ann = f.retentionAnnouncement;
  const n = rs.length, os = rs.filter((p) => p.isOverseas).length, sal = sum(rs.map((p) => p.salaryLakh));
  const problems = [];
  if (n !== pdf.retainedPlayers || n !== ann.retainedPlayers || n !== f.auctionOverview.players) problems.push(`players ${n} vs PDF ${pdf.retainedPlayers} / article ${ann.retainedPlayers} / auction page ${f.auctionOverview.players}`);
  if (os !== pdf.overseasPlayers || os !== ann.overseasPlayers || os !== f.auctionOverview.overseasPlayers) problems.push(`overseas ${os} vs PDF ${pdf.overseasPlayers} / article ${ann.overseasPlayers} / auction page ${f.auctionOverview.overseasPlayers}`);
  if (sal !== pdf.totalMoneySpentLakh) problems.push(`salary sum ${sal} vs PDF ${pdf.totalMoneySpentLakh}`);
  if (sal + pdf.retentionDeductionLakh !== ann.totalMoneySpentLakh) problems.push(`salary ${sal} + deduction ${pdf.retentionDeductionLakh} vs article spend ${ann.totalMoneySpentLakh}`);
  if (pdf.salaryCapAvailableLakh !== ann.salaryCapAvailableLakh) problems.push(`PDF cap ${pdf.salaryCapAvailableLakh} vs article cap ${ann.salaryCapAvailableLakh}`);
  if (!fr.sources[f.activePurse.source]) problems.push(`unknown active purse source "${f.activePurse.source}"`);
  if (f.activePurse.purseLakh !== f.auctionOverview.purseLakh) problems.push(`active purse ${f.activePurse.purseLakh} vs auction page ${f.auctionOverview.purseLakh}`);
  if (25 - n !== ann.availableSlots || 8 - os !== ann.availableOverseasSlots) problems.push(`slots ${ann.availableSlots}/${ann.availableOverseasSlots} disagree with 25-player / 8-overseas squad limits`);
  capTotals.add(sal + pdf.retentionDeductionLakh + pdf.salaryCapAvailableLakh);
  check(problems.length === 0,
    `${f.code.padEnd(4)} ${String(n).padStart(2)} players, ${os} OS, salaries ${sal}, deduction ${pdf.retentionDeductionLakh}, purse ${f.activePurse.purseLakh}, slots ${ann.availableSlots}/${ann.availableOverseasSlots}`,
    problems.join('; '));
}
check(capTotals.size === 1, `Retention PDF: salaries + deduction + cap available is the same for every team (${[...capTotals].join(', ')} lakh)`);

// ---------------------------------------------------------------- 6. league totals (recalculated)
section('6. League totals, recalculated from the franchise records');
const T = {
  playerSalaryLakh: sum(CODES.map((c) => sum(R.filter((p) => p.franchise === c).map((p) => p.salaryLakh)))),
  retentionDeductionLakh: sum(CODES.map((c) => ret.pdfFooters[c].retentionDeductionLakh)),
  announcedPurseLakh: sum(fr.franchises.map((f) => f.retentionAnnouncement.salaryCapAvailableLakh)),
  activePurseLakh: sum(fr.franchises.map((f) => f.activePurse.purseLakh)),
  slots: sum(fr.franchises.map((f) => f.retentionAnnouncement.availableSlots)),
  osSlots: sum(fr.franchises.map((f) => f.retentionAnnouncement.availableOverseasSlots)),
};
T.totalRetentionSpendLakh = T.playerSalaryLakh + T.retentionDeductionLakh;
check(T.playerSalaryLakh === EXPECT.playerSalaryLakh, `Player salaries: ${T.playerSalaryLakh} lakh (${cr(T.playerSalaryLakh)}) — expected ${EXPECT.playerSalaryLakh}`);
check(T.retentionDeductionLakh === EXPECT.retentionDeductionLakh, `Retention deductions: ${T.retentionDeductionLakh} lakh (${cr(T.retentionDeductionLakh)}) — expected ${EXPECT.retentionDeductionLakh}`);
check(T.totalRetentionSpendLakh === EXPECT.totalRetentionSpendLakh, `Total retention spend: ${T.totalRetentionSpendLakh} lakh (${cr(T.totalRetentionSpendLakh)}) — expected ${EXPECT.totalRetentionSpendLakh}`);
check(sum(fr.franchises.map((f) => f.retentionAnnouncement.totalMoneySpentLakh)) === T.totalRetentionSpendLakh, 'Matches the sum of the article\'s per-team "Total Money Spent"');
check(T.announcedPurseLakh === EXPECT.announcedPurseLakh, `Combined purse in retention announcement: ${T.announcedPurseLakh} lakh (${cr(T.announcedPurseLakh)})`);
check(T.slots === EXPECT.availableSlots && T.osSlots === EXPECT.availableOverseasSlots, `Available slots: ${T.slots} incl. ${T.osSlots} overseas (auction-list article: 66 incl. 25)`);

// ---------------------------------------------------------------- 7. purses and discrepancies
section('7. Active purses and documented source discrepancies');
const mi = fr.franchises.find((f) => f.code === 'MI');
check(mi.activePurse.purseLakh === EXPECT.miActivePurseLakh && mi.activePurse.source === 'auctionOverview', `MI active purse is ${mi.activePurse.purseLakh} lakh (${cr(mi.activePurse.purseLakh)}) from the auction overview page`);
const others = fr.franchises.filter((f) => f.code !== 'MI');
const changed = others.filter((f) => f.activePurse.purseLakh !== f.retentionAnnouncement.salaryCapAvailableLakh);
check(changed.length === 0, 'Other nine franchises: active purse equals the retention announcement (unchanged)', changed.map((f) => f.code).join(', '));
const documentedGap = sum(fr.discrepancies.map((d) => d.conflictingValueLakh - d.activeValueLakh));
const gap = T.announcedPurseLakh - T.activePurseLakh;
check(gap === documentedGap, `Purse gap (${gap} lakh) is fully explained by documented discrepancies (${documentedGap} lakh)`, 'the purse gap and the documented discrepancies disagree — update "discrepancies" in data-source/franchises-2027.json');
for (const d of fr.discrepancies) {
  check(Boolean(fr.sources[d.activeSource]) && d.conflictingSources.every((s) => fr.sources[s]), `Discrepancy "${d.id}" cites known sources`);
  info(`DISCREPANCY ${d.franchise}: active ${cr(d.activeValueLakh)} (${d.activeSource}) vs ${cr(d.conflictingValueLakh)} (${d.conflictingSources.join(' + ')}); difference ${cr(d.conflictingValueLakh - d.activeValueLakh)} — ${d.status}`);
}
info(`Sum of active purses ${cr(T.activePurseLakh)} vs retention announcement total ${cr(T.announcedPurseLakh)}: ${cr(gap)} lower. Documented, not adjusted.`);
check(Object.values(fr.sources).every((s) => s.url.startsWith('https://www.iplt20.com/') && /^\d{4}-\d{2}-\d{2}$/.test(s.retrievedOn)), 'Every source is an official iplt20.com URL with a retrieval date');

// ---------------------------------------------------------------- 7b. roster changes after the retention list
section('7b. Roster changes after the retention list (trades, retirements)');
check(new Set(rc.changes.map((c) => c.id)).size === rc.changes.length, 'Roster change ids are unique');
for (const ch of rc.changes) {
  const problems = [];
  if (!ch.evidence || !/^\d{4}-\d{2}-\d{2}$/.test(ch.recordedOn)) problems.push('needs evidence and a recordedOn date');
  if (ch.type === 'retirement') {
    const p = R.find((x) => x.id === ch.playerId);
    if (!p || p.franchise !== ch.franchise || p.salaryLakh !== ch.salaryLakh || p.name !== ch.name) problems.push('player / franchise / salary do not match the retention list');
  } else {
    for (const m of ch.moves) {
      const p = R.find((x) => x.id === m.playerId);
      if (!p || p.franchise !== m.from || p.salaryLakh !== m.oldSalaryLakh || p.name !== m.name) problems.push(`${m.name}: does not match the retention list`);
      if (!CODES.includes(m.to) || m.to === m.from || !(Number.isInteger(m.newSalaryLakh) && m.newSalaryLakh > 0)) problems.push(`${m.name}: bad destination or salary`);
    }
  }
  check(problems.length === 0, `${ch.id}: ${ch.title}`, problems.join('; '));
}
for (const f of fr.franchises) {
  const sq = current.players.filter((p) => p.franchise === f.code), os = sq.filter((p) => p.isOverseas).length;
  if (current.adjust[f.code] !== 0 || sq.length !== R.filter((p) => p.franchise === f.code).length)
    info(`${f.code}: now ${sq.length} players (${os} OS), purse ${cr(f.activePurse.purseLakh)} ${current.adjust[f.code] >= 0 ? '+' : '−'} ${cr(Math.abs(current.adjust[f.code]))} = ${cr(f.activePurse.purseLakh + current.adjust[f.code])}, slots ${25 - sq.length}/${8 - os}`);
  check(sq.length <= 25 && os <= 8, `${f.code} current squad within 25 players / 8 overseas`);
}

// ---------------------------------------------------------------- 8. retained-player photos
section('8. Retained-player photos (src/data/retainedPhotos.json)');
const rpPath = join(ROOT, 'src/data/retainedPhotos.json');
const RP = existsSync(rpPath) ? readJSON('src/data/retainedPhotos.json') : {};
const retIds = new Set(R.map((p) => p.id));
const strayKeys = Object.keys(RP).filter((k) => !retIds.has(k));
check(strayKeys.length === 0, 'Every photo record belongs to a retained player id', strayKeys.join(', '));
const rpVerified = Object.entries(RP).filter(([, r]) => r.verified);
const missingFile = rpVerified.filter(([, r]) => !r.file || !existsSync(join(ROOT, 'public', r.file)));
check(missingFile.length === 0, `Every verified photo file exists on disk (${rpVerified.length} files)`, missingFile.map(([k]) => k).join(', '));
const rpOwner = rpVerified.filter(([, r]) => r.source === 'owner-supplied');
const rpCommons = rpVerified.filter(([, r]) => r.source !== 'owner-supplied');
const badSource = rpVerified.filter(([, r]) => r.source !== undefined && r.source !== 'owner-supplied');
check(badSource.length === 0, 'Every photo source is Wikimedia Commons or owner-supplied', badSource.map(([k]) => k).join(', '));
const noProof = rpCommons.filter(([, r]) => !r.wikidata || !r.identity || !r.license || !r.sourcePage);
check(noProof.length === 0, 'Every Wikimedia photo records its Wikidata identity, licence and Commons source', noProof.map(([k]) => k).join(', '));
const ownerNoNote = rpOwner.filter(([, r]) => !r.identity);
check(ownerNoNote.length === 0, 'Every owner-supplied photo records how its identity was confirmed', ownerNoNote.map(([k]) => k).join(', '));
const nameMismatch = rpVerified.filter(([k, r]) => r.name !== R.find((p) => p.id === k)?.name);
check(nameMismatch.length === 0, 'Photo records carry the same name as the retained player', nameMismatch.map(([k]) => k).join(', '));
const qidCount = {};
for (const [, r] of rpVerified) if (r.wikidata) qidCount[r.wikidata] = (qidCount[r.wikidata] ?? 0) + 1;
const sharedQid = Object.entries(qidCount).filter(([, n]) => n > 1);
check(sharedQid.length === 0, 'No Wikidata person is used for two different retained players', sharedQid.map(([q]) => q).join(', '));
const auctionPhotos = readJSON('src/data/photos.json');
const apVerified = Object.entries(auctionPhotos).filter(([, r]) => r.verified);
const apMissing = apVerified.filter(([, r]) => !r.file || !existsSync(join(ROOT, 'public', r.file)));
check(apMissing.length === 0, `Every verified auction-player photo file exists on disk (${apVerified.length} files)`, apMissing.map(([k]) => k).join(', '));
const apOwner = apVerified.filter(([, r]) => r.source === 'owner-supplied');
const apBad = apVerified.filter(([, r]) => r.source === 'owner-supplied' ? !r.identity : !(r.license && r.sourcePage));
check(apBad.length === 0, 'Every auction-player photo has a Commons licence + source, or is owner-supplied with an identity note', apBad.map(([k]) => k).join(', '));
if (apOwner.length) info(`${apOwner.length} auction-player photo(s) supplied by the site owner: ${apOwner.map(([, r]) => r.name).join(', ')}.`);
check(!Object.keys(auctionPhotos).some((k) => retIds.has(k)), 'Auction photo manifest (photos.json) holds no retained ids — the two stay separate');
info(`Retained photos: ${rpVerified.length} verified of ${R.length} retained players; ${R.length - rpVerified.length} use the default avatar (${R.length - Object.keys(RP).length} not yet checked).`);
if (rpOwner.length) info(`${rpOwner.length} retained photo(s) supplied by the site owner (not Wikimedia Commons): ${rpOwner.map(([, r]) => r.name).join(', ')}.`);
const other = rpVerified.filter(([, r]) => r.identityFranchise === 'other-ipl').length;
if (other) info(`${other} verified photo(s) matched via a different IPL franchise on Wikidata (e.g. traded players) — see "identity" in the manifest.`);

// ---------------------------------------------------------------- result
console.log('IPL 2027 Auction Hub — data validation');
console.log(lines.join('\n'));
console.log(`\n${failed === 0 ? 'PASSED' : `FAILED: ${failed} check(s)`}`);
process.exit(failed === 0 ? 0 : 1);
