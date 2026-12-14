import { useEffect } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import Logo from '../../components/Logo';
import { AUCTION_ONLY, AUCTION_ONLY_TITLE } from '../../siteMode';

/**
 * Slim chrome for the multiplayer section: no analysis sidebar. On the full site there is one clear way back to the
 * analysis pages; on the auction-only site there is nothing else to go back to.
 */
export default function MultiplayerLayout() {
  useEffect(() => { if (AUCTION_ONLY) document.title = AUCTION_ONLY_TITLE; }, []);
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/multiplayer" aria-label="Mini Auction home">
            {AUCTION_ONLY ? (
              <span className="flex items-center gap-3">
                <Logo compact />
                <span className="leading-tight">
                  <span className="block font-display text-[15px] font-extrabold tracking-wide text-slate-900">IPL 2027 <span className="text-blue-600">MINI AUCTION</span></span>
                  <span className="block text-[10.5px] font-medium uppercase tracking-[0.14em] text-slate-500">Multiplayer · 10 franchises</span>
                </span>
              </span>
            ) : <Logo />}
          </Link>
          {!AUCTION_ONLY && <Link to="/" className="btn-ghost"><ArrowLeft className="h-4 w-4" aria-hidden />Back to analysis site</Link>}
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 lg:py-10">
        <Outlet />
      </main>
    </div>
  );
}
