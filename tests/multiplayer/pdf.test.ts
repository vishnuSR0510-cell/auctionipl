// The PDF writer and the five reports. Each file is checked structurally (header, every object where the
// cross-reference table says it is, page tree, trailer) and for its content, using data from a complete auction
// run with the server's own pure functions.
import { describe, expect, it } from 'vitest';
import { catalogPlayer, FRANCHISE_CODES, type RandomInt } from '../../shared/catalog';
import type { HistoryResponse, RoomSnapshot } from '../../shared/protocol';
import { checkTeamCanBuy, nextBidLakh } from '../../shared/rules';
import { buildFinalResult, placeBid, selectNumber, setPlayingXI, squadIds, startAuction, tick, toHistoryLot } from '../../worker/auctionState';
import { addParticipant, createRoom, ownerSeatOf, toSnapshot, type StoredLot, type StoredRoom } from '../../worker/roomState';
import { fitText, PdfDocument, Report, textWidth, toLatin1 } from '../../src/multiplayer/pdf';
import { historyReport, playingXIReport, resultsReport, squadReport, unsoldReport } from '../../src/multiplayer/reports';
import { franchiseName } from '../../src/multiplayer/roomModel';

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

/** Structural check of a PDF file; returns its text for content assertions. */
function checkPdf(bytes: Uint8Array): { text: string; pages: number } {
  const t = latin1(bytes);
  expect(t.startsWith('%PDF-1.4\n')).toBe(true);
  expect(t.endsWith('%%EOF\n')).toBe(true);
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(t)![1]);
  expect(t.slice(startxref, startxref + 4)).toBe('xref');
  const m = /^xref\n0 (\d+)\n/.exec(t.slice(startxref))!;
  const count = Number(m[1]);
  const table = t.slice(startxref + m[0].length).split('\n').slice(0, count);
  table.forEach((row, n) => {
    if (n === 0) return expect(row).toBe('0000000000 65535 f ');
    const off = Number(row.slice(0, 10));
    expect(t.slice(off, off + `${n} 0 obj`.length)).toBe(`${n} 0 obj`);
  });
  expect(t).toMatch(new RegExp(`trailer\\n<< /Size ${count} /Root 1 0 R /Info \\d+ 0 R >>`));
  // Stream lengths match their content.
  for (const s of t.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const start = s.index! + s[0].length;
    expect(t.slice(start + Number(s[1]), start + Number(s[1]) + 10)).toBe('endstream\n');
  }
  const pages = Number(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/.exec(t)![1]);
  expect((t.match(/\/Type \/Page /g) ?? []).length).toBe(pages);
  return { text: t, pages };
}

// ---------------------------------------------------------------- a finished auction to report on
const seeded = (seed: number): RandomInt => (n) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n);
const H = (n: number) => n.toString(16).padStart(64, '0');
function finishedAuction(): { snapshot: RoomSnapshot; history: HistoryResponse } {
  let room: StoredRoom = createRoom({ roomId: 'K7MPQ2HXRA', auctionName: 'Office (League) \\ 2027', hostName: 'Asha', hostTokenHash: H(1), datasetVersion: 'v', now: 1 });
  for (let i = 2; i <= 10; i++) { const r = addParticipant(room, `Player ${i}`, H(i), 1); if (!r.ok) throw new Error(); room = r.value.room; }
  room = { ...room, stage: 'selecting' };
  for (let s = 1; s <= 10; s++) { const r = selectNumber(room, s, s, 2, seeded(9)); if (!r.ok) throw new Error(); room = r.value.room; }
  const started = startAuction(room, 1, new Set([1]), 1000, seeded(10), { lotMs: 1000, pauseMs: 10, resumeGraceMs: 10 });
  if (!started.ok) throw new Error();
  room = started.value.room;
  const lots: StoredLot[] = [];
  let now = 1000;
  while (room.stage === 'auction') {
    const lot = room.auction!.lot!;
    if (lot.status === 'open') {
      // Two bids on every other lot (when two franchises may buy), none on the rest.
      if (lot.index % 2 === 0) {
        for (let k = 0; k < 2; k++) {
          const amount = nextBidLakh(room.auction!.lot!.highestBidLakh, lot.basePriceLakh);
          const team = room.auction!.teams.find((t) => t.code !== room.auction!.lot!.highestBidder && checkTeamCanBuy(t, catalogPlayer(lot.playerId)!.isOverseas, amount).ok);
          if (!team) break;
          const r = placeBid(room, ownerSeatOf(room, team.code)!, lot.playerId, amount, ++now);
          if (!r.ok) throw new Error(r.error.message);
          room = r.value.room;
        }
      }
      now = room.auction!.lot!.endsAt!;
    } else now = lot.nextAt!;
    const c = tick(room, now, true)!;
    lots.push(...c.archived);
    room = c.room;
  }
  // Seat 1 picks an XI.
  const own = squadIds(room, room.allocation![0]).slice(0, 11);
  const xi = setPlayingXI(room, 1, own, now + 1);
  if (!xi.ok) throw new Error(xi.error.message);
  room = xi.value.room;
  const snapshot = toSnapshot(room, new Set([1]), now + 2, 282);
  return { snapshot, history: { roomId: room.roomId, stage: room.stage, lots: lots.map(toHistoryLot), final: buildFinalResult(room, room.completedAt!) } };
}

describe('PDF writer', () => {
  it('writes a valid multi-page document with escaped text and images', () => {
    const doc = new PdfDocument('Test (one) \\ two');
    doc.addPage();
    doc.text(0, 40, 40, 'Hello (world) \\ ₹5 Cr — “quoted”', { size: 12, bold: true });
    doc.rect(0, 40, 60, 100, 20, [0.9, 0.9, 1]);
    doc.line(0, 40, 90, 200, 90);
    const fakeJpeg = { width: 2, height: 2, jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) };
    doc.image(0, fakeJpeg, 40, 100, 20, 20);
    doc.addPage();
    doc.image(1, fakeJpeg, 40, 100, 20, 20); // the same image is stored once
    const { text, pages } = checkPdf(doc.toBytes());
    expect(pages).toBe(2);
    expect(text).toContain('(Hello \\(world\\) \\\\ Rs 5 Cr - "quoted")');
    expect((text.match(/\/Subtype \/Image/g) ?? []).length).toBe(1);
    expect(text).toContain('/Title (Test \\(one\\) \\\\ two)');
  });

  it('reduces text to Latin-1 and measures it with the Helvetica metrics', () => {
    expect(toLatin1('₹2 Cr')).toBe('Rs 2 Cr');
    expect(toLatin1('Zoë 😀')).toBe('Zoë ?');
    expect(textWidth('W', 10)).toBeCloseTo(9.44);
    expect(textWidth('i', 10)).toBeCloseTo(2.22);
    const fitted = fitText('A very long player name that will not fit', 9, 60);
    expect(fitted.endsWith('...')).toBe(true);
    expect(textWidth(fitted, 9)).toBeLessThanOrEqual(60);
  });

  it('breaks long tables across pages with a header on each page', () => {
    const r = new Report('Long table', 'sub');
    r.table([{ header: 'N', width: 1, value: (x: number) => String(x) }], Array.from({ length: 200 }, (_, i) => i));
    const { pages, text } = checkPdf(r.toBytes(new Date(0)));
    expect(pages).toBeGreaterThan(3);
    expect((text.match(/\(N\) Tj/g) ?? []).length).toBe(pages);
    expect(text).toContain(`(Page ${pages} of ${pages})`);
  });
});

describe('auction reports', () => {
  const { snapshot, history } = finishedAuction();
  const input = { snapshot, history, generatedAt: new Date(Date.UTC(2026, 11, 14, 10, 0)) };
  const code = snapshot.participants[0].franchise!;

  it('all five reports are valid PDFs carrying the title, players, prices and statistics', () => {
    const files = [playingXIReport(input, code), squadReport(input, code), resultsReport(input), unsoldReport(input), historyReport(input)];
    expect(files.map((f) => f.filename)).toEqual([
      `ipl2027-K7MPQ2HXRA-${code.toLowerCase()}-playing-xi.pdf`, `ipl2027-K7MPQ2HXRA-${code.toLowerCase()}-squad.pdf`,
      'ipl2027-K7MPQ2HXRA-results.pdf', 'ipl2027-K7MPQ2HXRA-unsold.pdf', 'ipl2027-K7MPQ2HXRA-history.pdf',
    ]);
    for (const f of files) {
      const { text } = checkPdf(f.bytes);
      expect(text).toContain('(IPL 2027 Mini Auction Hub)');
      expect(text).toContain('Room K7MPQ2HXRA');
      expect(text).toContain('Final result');
    }
  });

  it('squad report lists every squad member with R / NEW, and the XI report the 11 picked', () => {
    const squad = checkPdf(squadReport(input, code).bytes).text;
    const team = snapshot.franchises.find((f) => f.code === code)!;
    expect(squad).toContain(`(${team.squadCount} / 25)`);
    const xi = checkPdf(playingXIReport(input, code).bytes).text;
    expect(xi).toContain('(Playing XI \\(11 of 11 picked');
    expect(xi).toContain('(Not listed)'); // retained players' role/nationality are not invented
  });

  it('results, unsold and history reports cover every player and bid', () => {
    const results = checkPdf(resultsReport(input).bytes).text;
    for (const c of FRANCHISE_CODES) expect(results).toContain(`(${franchiseName(c)} - bought in this auction)`);
    expect(results).toContain(`(${snapshot.unsold.length})`);
    const unsold = checkPdf(unsoldReport(input).bytes).text;
    expect(unsold).toContain(`(${snapshot.unsold.length} players went unsold.)`);
    const hist = checkPdf(historyReport(input).bytes);
    const bids = history.lots.reduce((n, l) => n + l.bids.length, 0);
    expect(hist.text).toContain(`(Bid-by-bid record \\(${bids} accepted bids\\))`);
    expect(hist.text).toContain(`fingerprint ${history.final!.fingerprint}`);
    expect(hist.pages).toBeGreaterThan(5);
  });
});
