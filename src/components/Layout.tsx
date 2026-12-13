import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { Menu, X, Maximize, Minimize, GitCompareArrows } from 'lucide-react';
import Logo from './Logo';
import { NAV_GROUPS } from '../lib/nav';
import { useStore } from '../lib/store';
import PlayerProfileModal from './PlayerProfile';

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  const { shortlist, compare } = useStore();
  return (
    <nav className="space-y-4" aria-label="Main">
      {NAV_GROUPS.map((g) => (
        <div key={g.title} className="border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
          <div className="px-3 pb-2 text-[10.5px] font-bold uppercase tracking-[0.16em] text-slate-400">{g.title}</div>
          <ul className="space-y-0.5">
            {g.items.map((it) => {
              const count = it.path === '/shortlist' ? shortlist.length : it.path === '/compare' ? compare.length : it.count;
              return (
                <li key={it.path}>
                  <NavLink to={it.path} end={it.path === '/'} onClick={onNavigate}
                    className={({ isActive }) => `group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] transition ${isActive ? 'bg-blue-50 font-semibold text-blue-700' : 'font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900'}`}>
                    <it.icon className="h-4 w-4 shrink-0" />
                    <span className="flex-1 truncate">{it.label}</span>
                    {count !== undefined && count > 0 && <span className="rounded-md bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-500 group-[.active]:bg-blue-100 group-[.active]:text-blue-700">{count}</span>}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function usePresentation() {
  const [present, setPresent] = useState(() => document.documentElement.dataset.present === 'true');
  useEffect(() => {
    const obs = new MutationObserver(() => setPresent(document.documentElement.dataset.present === 'true'));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-present'] });
    return () => obs.disconnect();
  }, []);
  const toggle = async () => {
    const next = !present;
    document.documentElement.dataset.present = String(next);
    try {
      if (next && !document.fullscreenElement) await document.documentElement.requestFullscreen?.();
      if (!next && document.fullscreenElement) await document.exitFullscreen?.();
    } catch { /* fullscreen may be blocked (e.g. iframe) — presentation layout still applies */ }
  };
  return { present, toggle };
}

export function PresentToggle({ className = '' }: { className?: string }) {
  const { present, toggle } = usePresentation();
  return (
    <button type="button" onClick={toggle} className={`btn-ghost ${className}`} title={present ? 'Exit presentation mode (Esc)' : 'Full-screen presentation mode — hides navigation for screen recording'}>
      {present ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}{present ? 'Exit full screen' : 'Full screen'}
    </button>
  );
}

export function PageHeader({ title, subtitle, icon, actions, kicker }: { title: string; subtitle?: ReactNode; icon?: ReactNode; actions?: ReactNode; kicker?: string }) {
  return (
    <header className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div>
        {kicker && <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-blue-600">{kicker}</div>}
        <h1 className="flex items-center gap-3 font-display text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{icon}{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-3xl text-[14.5px] text-slate-500">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 no-print">{actions}<PresentToggle /></div>
    </header>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const { compare } = useStore();
  // Close the mobile drawer on any navigation (links, back/forward) — derived during render.
  const [navPath, setNavPath] = useState(loc.pathname);
  if (navPath !== loc.pathname) { setNavPath(loc.pathname); setOpen(false); }
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  useEffect(() => {
    const h = () => { if (!document.fullscreenElement && document.documentElement.dataset.present === 'true') document.documentElement.dataset.present = 'false'; };
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);

  return (
    <div className="min-h-screen">
      <aside className="app-chrome fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <Link to="/" className="px-5 pb-5 pt-6"><Logo /></Link>
        <div className="flex-1 overflow-y-auto px-3 pb-6"><NavList /></div>
        <div className="border-t border-slate-200 px-5 py-3 text-[11px] leading-relaxed text-slate-500">Data: TATA IPL 2027 Auction List, 3 Dec 2026. Reserve prices only — not sale prices.</div>
      </aside>

      <div className="app-chrome sticky top-0 z-40 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 shadow-sm backdrop-blur lg:hidden">
        <Link to="/"><Logo /></Link>
        <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" className="grid h-10 w-10 place-items-center rounded-lg bg-white text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50"><Menu className="h-5 w-5" /></button>
      </div>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[82%] max-w-xs flex-col border-r border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-4"><Logo /><button type="button" aria-label="Close menu" onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>
            <div className="flex-1 overflow-y-auto px-3 py-4"><NavList onNavigate={() => setOpen(false)} /></div>
          </div>
        </div>
      )}

      <main className="main-area px-4 py-6 sm:px-6 lg:ml-64 lg:px-10 lg:py-8">
        <div className="mx-auto max-w-[1500px]"><Outlet /></div>
      </main>

      {compare.length > 0 && loc.pathname !== '/compare' && (
        <Link to="/compare" className="app-chrome fixed bottom-4 right-4 z-40 inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-700 no-print">
          <GitCompareArrows className="h-4 w-4" /> Compare {compare.length} player{compare.length > 1 ? 's' : ''}
        </Link>
      )}
      <PlayerProfileModal />
    </div>
  );
}
