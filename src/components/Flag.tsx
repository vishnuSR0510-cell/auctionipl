/** Simplified inline SVG flags (no external requests; renders the same on every OS). */
const FLAGS: Record<string, React.ReactNode> = {
  India: (<><rect width="30" height="20" fill="#fff" /><rect width="30" height="6.67" fill="#ff9933" /><rect y="13.33" width="30" height="6.67" fill="#138808" /><circle cx="15" cy="10" r="2.4" fill="none" stroke="#000080" strokeWidth=".7" /></>),
  'South Africa': (<><rect width="30" height="20" fill="#fff" /><rect width="30" height="6.5" fill="#e03c31" /><rect y="13.5" width="30" height="6.5" fill="#001489" /><path d="M0 0 L12 10 L0 20 Z" fill="#fff" /><path d="M0 2 L10 10 L0 18 Z" fill="#007749" /><path d="M0 4 L7.5 10 L0 16 Z" fill="#ffb81c" /><path d="M0 5.5 L5.8 10 L0 14.5 Z" fill="#000" /><rect x="10" y="7.8" width="20" height="4.4" fill="#007749" /></>),
  'New Zealand': (<><rect width="30" height="20" fill="#012169" /><path d="M0 0 L15 10 M15 0 L0 10" stroke="#fff" strokeWidth="2" /><path d="M7.5 0 V10 M0 5 H15" stroke="#fff" strokeWidth="3" /><path d="M7.5 0 V10 M0 5 H15" stroke="#c8102e" strokeWidth="1.6" /><g fill="#c8102e" stroke="#fff" strokeWidth=".4"><circle cx="22" cy="5" r="1.1" /><circle cx="25" cy="9" r="1.1" /><circle cx="19.5" cy="10" r="1.1" /><circle cx="22" cy="15.5" r="1.2" /></g></>),
  Australia: (<><rect width="30" height="20" fill="#012169" /><path d="M0 0 L15 10 M15 0 L0 10" stroke="#fff" strokeWidth="2" /><path d="M7.5 0 V10 M0 5 H15" stroke="#fff" strokeWidth="3" /><path d="M7.5 0 V10 M0 5 H15" stroke="#c8102e" strokeWidth="1.6" /><g fill="#fff"><circle cx="7.5" cy="15" r="1.8" /><circle cx="22.5" cy="4" r=".9" /><circle cx="26" cy="9" r=".9" /><circle cx="19" cy="10" r=".9" /><circle cx="22.5" cy="16" r=".9" /></g></>),
  England: (<><rect width="30" height="20" fill="#fff" /><rect x="12.5" width="5" height="20" fill="#ce1124" /><rect y="7.5" width="30" height="5" fill="#ce1124" /></>),
  'Sri Lanka': (<><rect width="30" height="20" fill="#ffbe29" /><rect x="1.2" y="1.2" width="3.4" height="17.6" fill="#005f56" /><rect x="4.6" y="1.2" width="3.4" height="17.6" fill="#eb7400" /><rect x="9.2" y="1.2" width="19.6" height="17.6" fill="#8d2029" /><circle cx="19" cy="10" r="3.2" fill="#ffbe29" /></>),
  'West Indies': (<><rect width="30" height="20" fill="#7b0041" /><circle cx="15" cy="9" r="4" fill="#fbb613" /><path d="M7 15 Q15 11 23 15 L23 17 L7 17 Z" fill="#2e8540" /><path d="M15 15 L15.6 7.5" stroke="#3b2414" strokeWidth=".8" /><path d="M15.6 7.5 q-3 -.5 -4.2 1.4 M15.6 7.5 q3 -.6 4 1.2 M15.6 7.5 q-1.5 -2 -3.6 -1.8 M15.6 7.5 q1.4 -2.2 3.6 -1.9" stroke="#2e8540" strokeWidth=".9" fill="none" /></>),
  Afghanistan: (<><rect width="10" height="20" fill="#000" /><rect x="10" width="10" height="20" fill="#d32011" /><rect x="20" width="10" height="20" fill="#007a36" /><circle cx="15" cy="10" r="3" fill="none" stroke="#fff" strokeWidth=".8" /></>),
  USA: (<><rect width="30" height="20" fill="#fff" />{[0, 2, 4, 6, 8, 10, 12].map((i) => (<rect key={i} y={(i * 20) / 13} width="30" height={20 / 13} fill="#b22234" />))}<rect width="13" height={(7 * 20) / 13} fill="#3c3b6e" /></>),
  Zimbabwe: (<>{['#006400', '#ffd200', '#d40000', '#000', '#d40000', '#ffd200', '#006400'].map((c, i) => (<rect key={i} y={(i * 20) / 7} width="30" height={20 / 7 + 0.05} fill={c} />))}<path d="M0 0 L12 10 L0 20 Z" fill="#fff" stroke="#000" strokeWidth=".5" /><path d="M3 10 l2.5-1.2 l-.5 2.6 Z" fill="#d40000" /></>),
};

export default function Flag({ country, className = 'w-6 h-4' }: { country: string; className?: string }) {
  const f = FLAGS[country];
  return (
    <span className={`inline-block shrink-0 overflow-hidden rounded-[3px] ring-1 ring-slate-300 ${className}`} title={country} aria-label={`${country} flag`} role="img">
      {f ? (<svg viewBox="0 0 30 20" className="block h-full w-full" preserveAspectRatio="none">{f}</svg>) : <span className="block h-full w-full bg-slate-600" />}
    </span>
  );
}
