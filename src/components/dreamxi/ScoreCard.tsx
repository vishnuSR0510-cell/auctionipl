import { AlertTriangle, Gauge, Info } from 'lucide-react';
import type { SquadScore } from '../../lib/dreamXi';

function Ring({ value }: { value: number }) {
  const r = 42, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 100 100" className="h-28 w-28 shrink-0 -rotate-90" role="img" aria-label={`Squad balance ${value} out of 100`}>
      <defs><linearGradient id="dxi-ring" x1="0" x2="1"><stop offset="0" stopColor="#2563EB" /><stop offset="1" stopColor="#0EA5E9" /></linearGradient></defs>
      <circle cx="50" cy="50" r={r} fill="none" stroke="#E2E8F0" strokeWidth="9" />
      <circle cx="50" cy="50" r={r} fill="none" stroke="url(#dxi-ring)" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(value / 100) * c} ${c}`} className="transition-[stroke-dasharray] duration-500" />
    </svg>
  );
}

/** Transparent, deterministic role-balance score with its full breakdown and limitations. */
export default function ScoreCard({ score }: { score: SquadScore }) {
  return (
    <section className="glass rounded-2xl p-4 sm:p-5" aria-labelledby="dxi-score">
      <h2 id="dxi-score" className="mb-3 flex items-center gap-2 font-display text-lg font-bold text-slate-900"><Gauge className="h-5 w-5 text-blue-600" />Squad Balance Score</h2>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="relative grid place-items-center">
          <Ring value={score.total} />
          <div className="absolute text-center">
            <div className="font-display text-3xl font-extrabold text-slate-900">{score.total}</div>
            <div className="text-[11px] font-semibold text-slate-500">out of 100</div>
          </div>
        </div>
        <ul className="w-full flex-1 space-y-2">
          {score.categories.map((c) => (
            <li key={c.id}>
              <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className="font-semibold text-slate-800">{c.label}</span>
                <span className="font-mono text-[12px] font-bold text-slate-700">{c.points}/{c.max}</span>
              </div>
              <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-500 transition-[width] duration-500" style={{ width: `${(c.points / c.max) * 100}%` }} />
              </div>
              <div className="mt-0.5 text-[11.5px] text-slate-500">{c.detail}</div>
            </li>
          ))}
        </ul>
      </div>

      {score.warnings.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {score.warnings.map((w) => <li key={w} className="flex gap-1.5 rounded-lg bg-amber-50 p-2 text-[12px] text-amber-800 ring-1 ring-amber-200"><AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />{w}</li>)}
        </ul>
      )}

      <div className="mt-3 space-y-1.5 rounded-xl bg-slate-50 p-3 text-[12px] text-slate-600">
        <p className="flex gap-1.5"><Info className="mt-px h-3.5 w-3.5 shrink-0 text-slate-400" /><span><b>Role-balance check only.</b> The score looks at how your XI is structured using player roles. It does not use form, statistics or player quality, and it does not predict IPL results.</span></p>
        {score.filled < 11 && <p>• {11 - score.filled} empty slot{11 - score.filled === 1 ? '' : 's'} score nothing yet.</p>}
        {score.unassigned.length > 0 && (
          <p>• <b>Not assessed:</b> {score.unassigned.join(', ')}. The official retained list has no player roles, so these players count only after you assign a role in their slot.</p>
        )}
        <p>• Auction players use the role and bowling type from the auction PDF unless you change their role. Overseas status comes from the datasets for everyone.</p>
      </div>

      <details className="mt-3 rounded-xl ring-1 ring-slate-200">
        <summary className="cursor-pointer select-none px-3 py-2 text-[12.5px] font-semibold text-blue-700">How the score is calculated</summary>
        <ul className="space-y-1.5 px-3 pb-3 text-[12px] text-slate-600">
          {score.categories.map((c) => <li key={c.id}><b className="text-slate-800">{c.label} ({c.max}):</b> {c.rule}</li>)}
          <li>The seven categories add up to 100. Positions 1–2 are the openers, 3–5 the middle order and 6 the finisher, so moving a player changes the batting categories.</li>
        </ul>
      </details>
    </section>
  );
}
