import { Link, Outlet } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import Logo from '../../components/Logo';

/** Slim chrome for the multiplayer section: no analysis sidebar, one clear way back to the analysis site. */
export default function MultiplayerLayout() {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link to="/multiplayer" aria-label="Mini Auction home"><Logo /></Link>
          <Link to="/" className="btn-ghost"><ArrowLeft className="h-4 w-4" aria-hidden />Back to analysis site</Link>
        </div>
      </header>
      <main className="mx-auto max-w-[1200px] px-4 py-6 sm:px-6 lg:py-10">
        <Outlet />
      </main>
    </div>
  );
}
