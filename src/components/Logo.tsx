import { useId } from 'react';

export default function Logo({ compact = false }: { compact?: boolean }) {
  // Unique gradient ids per instance: a duplicate id inside a hidden (display:none) copy breaks the visible one.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const a = `lg-a-${uid}`, b = `lg-b-${uid}`;
  return (
    <div className="flex items-center gap-3 select-none">
      <svg viewBox="0 0 48 48" className="h-10 w-10 shrink-0" aria-hidden>
        <defs>
          <linearGradient id={a} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2563EB" /><stop offset="1" stopColor="#0EA5E9" /></linearGradient>
          <linearGradient id={b} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fde68a" /><stop offset="1" stopColor="#f59e0b" /></linearGradient>
        </defs>
        <path d="M24 3 L42 10 V24 C42 35 34 42 24 45 C14 42 6 35 6 24 V10 Z" fill={`url(#${a})`} />
        <path d="M24 3 L42 10 V24 C42 35 34 42 24 45 C14 42 6 35 6 24 V10 Z" fill="none" stroke="#ffffff" strokeOpacity=".35" strokeWidth="1.2" />
        {/* stumps */}
        <g fill="#fff"><rect x="17" y="17" width="2.6" height="17" rx="1" /><rect x="22.7" y="17" width="2.6" height="17" rx="1" /><rect x="28.4" y="17" width="2.6" height="17" rx="1" /></g>
        <rect x="16.5" y="15" width="15" height="1.8" rx=".9" fill={`url(#${b})`} />
        {/* ball */}
        <circle cx="35" cy="33" r="4.2" fill="#ef4444" stroke="#fff" strokeWidth=".8" />
        <path d="M32.2 30.4 Q35 33 37.8 35.6" stroke="#fff" strokeWidth=".6" fill="none" strokeDasharray="1 .8" />
      </svg>
      {!compact && (
        <div className="leading-tight">
          <div className="font-display text-[15px] font-extrabold tracking-wide text-slate-900">
            IPL 2027 <span className="text-blue-600">AUCTION HUB</span>
          </div>
          <div className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-slate-500">Player Database & Auction Analysis</div>
        </div>
      )}
    </div>
  );
}
