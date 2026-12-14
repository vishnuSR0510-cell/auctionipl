// Small building blocks shared by the multiplayer screens. They use the site's existing classes
// (.glass cards, .btn-primary/.btn-secondary/.btn-ghost) and palette, nothing new.

import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, Wifi, WifiOff } from 'lucide-react';

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`glass rounded-2xl p-5 sm:p-6 ${className}`}>{children}</section>;
}

export function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold text-slate-800">{label}</label>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[12.5px] font-medium text-red-600">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-[12.5px] text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

export const inputClass = (invalid: boolean) =>
  `w-full rounded-xl border bg-white px-3.5 py-2.5 text-[14.5px] shadow-sm outline-none transition focus:ring-2 ${
    invalid ? 'border-red-300 focus:border-red-400 focus:ring-red-100' : 'border-slate-200 focus:border-blue-400 focus:ring-blue-100'
  }`;

export function Notice({ tone, title, children, testId }: { tone: 'info' | 'error' | 'success'; title?: string; children?: ReactNode; testId?: string }) {
  const styles = {
    info: 'border-blue-200 bg-blue-50 text-blue-900',
    error: 'border-red-200 bg-red-50 text-red-800',
    success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  }[tone];
  const Icon = tone === 'error' ? AlertTriangle : tone === 'success' ? CheckCircle2 : Info;
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} data-testid={testId} className={`flex gap-3 rounded-xl border px-4 py-3 text-[13.5px] ${styles}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div>
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={title ? 'mt-0.5' : ''}>{children}</div>}
      </div>
    </div>
  );
}

export function ConnectionBadge({ label, tone }: { label: string; tone: 'ok' | 'wait' | 'bad' }) {
  const styles = { ok: 'bg-emerald-50 text-emerald-700 ring-emerald-200', wait: 'bg-blue-50 text-blue-700 ring-blue-200', bad: 'bg-amber-50 text-amber-800 ring-amber-200' }[tone];
  const Icon = tone === 'ok' ? Wifi : tone === 'wait' ? Loader2 : WifiOff;
  return (
    <span role="status" aria-live="polite" data-testid="connection-status" className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold ring-1 ${styles}`}>
      <Icon className={`h-3.5 w-3.5 ${tone === 'wait' ? 'animate-spin' : ''}`} aria-hidden />{label}
    </span>
  );
}
