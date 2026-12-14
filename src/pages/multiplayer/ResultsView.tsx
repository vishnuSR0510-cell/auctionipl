// Stage 7: results dashboard with filters, the server's auction history, and the five PDF reports.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileText, Loader2, RefreshCw } from 'lucide-react';
import { FRANCHISE_CODES, type FranchiseCode } from '../../../shared/catalog';
import type { HistoryResponse, RoomSnapshot } from '../../../shared/protocol';
import TeamLogo from '../../components/TeamLogo';
import { priceLabel, ROLE_LABEL, TEAMS } from '../../lib/format';
import { photoUrl } from '../../lib/photos';
import type { PdfImage } from '../../multiplayer/pdf';
import { historyReport, playingXIReport, resultsReport, squadReport, unsoldReport, type ReportFile, type ReportInput } from '../../multiplayer/reports';
import {
  auctionPlayer, filterRows, franchiseName, myFranchise, nationalities, NO_FILTERS, ownerOf, resultRows, teamStats, type ResultFilters,
} from '../../multiplayer/roomModel';
import type { Player } from '../../types';
import { useMultiplayer } from './services';
import { Card, Notice } from './ui';

const ROLES = Object.keys(ROLE_LABEL) as Player['specialism'][];
const ROW_LIMIT = 150;

export default function ResultsView({ snapshot: s, roomId, token, seat }: { snapshot: RoomSnapshot; roomId: string; token: string; seat: number | null }) {
  const { api } = useMultiplayer();
  const [filters, setFilters] = useState<ResultFilters>(NO_FILTERS);
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const rows = useMemo(() => resultRows(s), [s]);
  const shown = useMemo(() => filterRows(rows, filters), [rows, filters]);
  const countries = useMemo(() => nationalities(rows), [rows]);

  const loadHistory = useCallback(async (): Promise<HistoryResponse | null> => {
    setLoading(true);
    const r = await api.getHistory(roomId, token);
    setLoading(false);
    if (!r.ok) { setHistoryError(r.error.message); return null; }
    setHistoryError(null);
    setHistory(r.value);
    return r.value;
  }, [api, roomId, token]);

  // Load once, and again when the auction completes (so the final result is included).
  // State is only set when the reply arrives, and not at all if this screen has gone by then.
  useEffect(() => {
    let live = true;
    void api.getHistory(roomId, token).then((r) => {
      if (!live) return;
      if (r.ok) { setHistory(r.value); setHistoryError(null); } else setHistoryError(r.error.message);
    });
    return () => { live = false; };
  }, [api, roomId, token, s.stage]);

  async function download(key: string, make: (input: ReportInput) => ReportFile, needsHistory = false) {
    setBusy(key);
    try {
      const h = needsHistory ? (await loadHistory()) ?? history : history;
      const codes = key.startsWith('team-') ? [key.split(':')[1] as FranchiseCode] : [];
      const logos: Partial<Record<FranchiseCode, PdfImage>> = {};
      for (const c of codes) { const img = await loadLogo(c); if (img) logos[c] = img; }
      const file = make({ snapshot: s, history: h, logos, generatedAt: new Date() });
      saveFile(file);
    } finally {
      setBusy(null);
    }
  }

  const mine = myFranchise(s, seat);
  const [reportTeam, setReportTeam] = useState<FranchiseCode | null>(null);
  const team = reportTeam ?? mine ?? FRANCHISE_CODES[0];

  return (
    <div className="space-y-6">
      {s.stage !== 'completed' && <Notice tone="info" title="The auction is still running">These are the results so far. Reports are marked “in progress” until every player has been auctioned.</Notice>}

      <Card>
        <h2 className="font-display text-xl font-bold text-slate-900">Franchise summary</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[13px]" data-testid="results-summary">
            <thead className="bg-slate-100 text-[11px] uppercase tracking-wider text-slate-500">
              <tr><th className="px-3 py-2">Franchise</th><th className="px-3 py-2">Owner</th><th className="px-3 py-2 text-right">Squad</th><th className="px-3 py-2 text-right">Overseas</th><th className="px-3 py-2 text-right">Retained</th><th className="px-3 py-2 text-right">Bought</th><th className="px-3 py-2 text-right">Spent</th><th className="px-3 py-2 text-right">Purse left</th><th className="px-3 py-2 text-right">XI</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {FRANCHISE_CODES.map((code) => {
                const t = teamStats(s, code)!;
                return (
                  <tr key={code} className={code === mine ? 'bg-blue-50/60' : ''}>
                    <td className="px-3 py-2"><span className="flex items-center gap-2 font-semibold text-slate-900"><TeamLogo code={code} className="h-6 w-6" />{franchiseName(code)}</span></td>
                    <td className="px-3 py-2 text-slate-600">{ownerOf(s, code)?.name ?? '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.squadCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.overseasCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.retainedCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{t.purchasedCount}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{priceLabel(t.spentLakh)}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{priceLabel(t.purseLakh)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{s.franchises.find((f) => f.code === code)?.playingXI.length ?? 0}/11</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <h2 className="flex items-center gap-2 font-display text-xl font-bold text-slate-900"><FileText className="h-5 w-5 text-blue-600" aria-hidden />PDF reports</h2>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-[13px] font-semibold text-slate-700" htmlFor="report-team">Franchise</label>
          <select id="report-team" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13.5px]" value={team} onChange={(e) => setReportTeam(e.target.value as FranchiseCode)}>
            {FRANCHISE_CODES.map((c) => <option key={c} value={c}>{franchiseName(c)}</option>)}
          </select>
          <ReportButton busy={busy} id={`team-xi:${team}`} label="Playing XI" onClick={() => download(`team-xi:${team}`, (i) => playingXIReport(i, team))} />
          <ReportButton busy={busy} id={`team-squad:${team}`} label="Full squad" onClick={() => download(`team-squad:${team}`, (i) => squadReport(i, team))} />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <ReportButton busy={busy} id="results" label="Complete results" onClick={() => download('results', resultsReport)} />
          <ReportButton busy={busy} id="unsold" label="Unsold players" onClick={() => download('unsold', unsoldReport)} />
          <ReportButton busy={busy} id="history" label="Full auction history" onClick={() => download('history', historyReport, true)} />
        </div>
      </Card>

      <Card>
        <h2 className="font-display text-xl font-bold text-slate-900">Players</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-testid="result-filters">
          <Select label="Franchise" value={filters.franchise} onChange={(v) => setFilters({ ...filters, franchise: v as ResultFilters['franchise'] })}
            options={[['all', 'All franchises'], ...FRANCHISE_CODES.map((c) => [c, franchiseName(c)] as [string, string])]} />
          <Select label="Role" value={filters.role} onChange={(v) => setFilters({ ...filters, role: v as ResultFilters['role'] })}
            options={[['all', 'All roles'], ...ROLES.map((r) => [r, ROLE_LABEL[r]] as [string, string]), ['unlisted', 'Not listed (retained)']]} />
          <Select label="Nationality" value={filters.nationality} onChange={(v) => setFilters({ ...filters, nationality: v })}
            options={[['all', 'All nationalities'], ...countries.map((c) => [c, c] as [string, string]), ['unlisted', 'Not listed (retained)']]} />
          <Select label="Status" value={filters.status} onChange={(v) => setFilters({ ...filters, status: v as ResultFilters['status'] })}
            options={[['all', 'All'], ['retained', 'Retained (R)'], ['purchased', 'Purchased (NEW)'], ['unsold', 'Unsold']]} />
        </div>
        <p className="mt-3 text-[12.5px] text-slate-500" data-testid="result-count">{shown.length} player{shown.length === 1 ? '' : 's'}{shown.length > ROW_LIMIT ? ` (showing the first ${ROW_LIMIT})` : ''}</p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[13px]" data-testid="result-rows">
            <thead className="bg-slate-100 text-[11px] uppercase tracking-wider text-slate-500">
              <tr><th className="px-3 py-2">Player</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Franchise</th><th className="px-3 py-2">Role</th><th className="px-3 py-2">Nationality</th><th className="px-3 py-2 text-right">Price</th><th className="px-3 py-2 text-center">XI</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.slice(0, ROW_LIMIT).map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-1.5 font-medium text-slate-900">{r.name}</td>
                  <td className="px-3 py-1.5">{r.status === 'retained' ? 'R' : r.status === 'purchased' ? 'NEW' : 'Unsold'}</td>
                  <td className="px-3 py-1.5">{r.franchise ?? '—'}</td>
                  <td className="px-3 py-1.5 text-slate-600">{r.roleKey ? ROLE_LABEL[r.roleKey] : 'Not listed'}</td>
                  <td className="px-3 py-1.5 text-slate-600">{r.country ?? 'Not listed'}{r.isOverseas ? ' · OS' : ''}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.priceLakh !== null ? priceLabel(r.priceLakh) : r.basePriceLakh !== null ? `Base ${priceLabel(r.basePriceLakh)}` : '—'}</td>
                  <td className="px-3 py-1.5 text-center">{r.inPlayingXI ? '✓' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xl font-bold text-slate-900">Auction history</h2>
          <button type="button" className="btn-ghost" onClick={() => loadHistory()} disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}Refresh</button>
        </div>
        {historyError && <div className="mt-3"><Notice tone="error" testId="history-error">{historyError}</Notice></div>}
        {history && (
          <div className="mt-3 max-h-[480px] overflow-auto">
            <table className="w-full min-w-[640px] text-left text-[13px]" data-testid="history-table">
              <thead className="sticky top-0 bg-slate-100 text-[11px] uppercase tracking-wider text-slate-500">
                <tr><th className="px-3 py-2 text-right">Lot</th><th className="px-3 py-2">Player</th><th className="px-3 py-2 text-right">Base</th><th className="px-3 py-2">Bids</th><th className="px-3 py-2">Result</th><th className="px-3 py-2 text-right">Price</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.lots.length === 0 && <tr><td colSpan={6} className="px-3 py-3 text-slate-500">No players auctioned yet.</td></tr>}
                {history.lots.map((l) => (
                  <tr key={l.index}>
                    <td className="px-3 py-1.5 text-right tabular-nums text-slate-500">{l.index + 1}</td>
                    <td className="px-3 py-1.5 font-medium text-slate-900">{auctionPlayer(l.playerId)?.fullName ?? l.playerId}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{priceLabel(l.basePriceLakh)}</td>
                    <td className="max-w-[260px] truncate px-3 py-1.5 text-slate-600" title={l.bids.map((b) => `${b.franchise} ${priceLabel(b.amountLakh)}`).join(' → ')}>
                      {l.bids.length ? l.bids.map((b) => `${b.franchise} ${priceLabel(b.amountLakh)}`).join(' → ') : '—'}
                    </td>
                    <td className={`px-3 py-1.5 font-semibold ${l.outcome === 'sold' ? 'text-emerald-700' : 'text-slate-400'}`}>{l.outcome === 'sold' ? `SOLD · ${l.franchise}` : 'UNSOLD'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{l.priceLakh !== null ? priceLabel(l.priceLakh) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function ReportButton({ busy, id, label, onClick }: { busy: string | null; id: string; label: string; onClick: () => void }) {
  return (
    <button type="button" className="btn-secondary" onClick={onClick} disabled={busy !== null} data-testid={`report-${id.split(':')[0]}`}>
      {busy === id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}{label}
    </button>
  );
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <label className="text-[12.5px] font-semibold text-slate-700">
      {label}
      <select className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13.5px] font-normal" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

function saveFile(file: ReportFile): void {
  const url = URL.createObjectURL(new Blob([file.bytes as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The franchise logo (public/images/teams) drawn on white and re-encoded as JPEG for the PDF. Undefined if unavailable. */
async function loadLogo(code: FranchiseCode): Promise<PdfImage | undefined> {
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = photoUrl(`/images/teams/${code}.webp`);
    await img.decode();
    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    // RR's logo is white-only, so (as on the site) it sits on the team colour.
    ctx.fillStyle = code === 'RR' ? TEAMS[code].color : '#ffffff';
    ctx.fillRect(0, 0, size, size);
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    const data = canvas.toDataURL('image/jpeg', 0.92);
    if (!data.startsWith('data:image/jpeg')) return undefined;
    const bin = atob(data.slice(data.indexOf(',') + 1));
    const jpeg = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) jpeg[i] = bin.charCodeAt(i);
    return { width: size, height: size, jpeg };
  } catch {
    return undefined;
  }
}
