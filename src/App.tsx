import { lazy, Suspense } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { StoreProvider } from './lib/store';
import { CATEGORIES } from './lib/nav';
import PlayersPage from './pages/PlayersPage';
import NotFound from './pages/NotFound';
import { AUCTION_ONLY } from './siteMode';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Featured = lazy(() => import('./pages/Featured'));
const PriceAnalysis = lazy(() => import('./pages/PriceAnalysis'));
const DataReport = lazy(() => import('./pages/DataReport'));
const Present = lazy(() => import('./pages/Present'));
const AuctionSetsPage = lazy(() => import('./pages/AuctionSets').then((m) => ({ default: m.AuctionSetsPage })));
const AuctionSetDetail = lazy(() => import('./pages/AuctionSets').then((m) => ({ default: m.AuctionSetDetail })));
const ComparePage = lazy(() => import('./pages/Simple').then((m) => ({ default: m.ComparePage })));
const ShortlistPage = lazy(() => import('./pages/Simple').then((m) => ({ default: m.ShortlistPage })));
const PlayerPage = lazy(() => import('./pages/Simple').then((m) => ({ default: m.PlayerPage })));
const FranchisesPage = lazy(() => import('./pages/Franchises').then((m) => ({ default: m.FranchisesPage })));
const FranchiseDetail = lazy(() => import('./pages/Franchises').then((m) => ({ default: m.FranchiseDetail })));
const RetainedPlayers = lazy(() => import('./pages/RetainedPlayers'));
const DreamXI = lazy(() => import('./pages/DreamXI'));
const MultiplayerRoutes = lazy(() => import('./pages/multiplayer/MultiplayerRoutes'));

const Loading = () => <div className="grid min-h-[40vh] place-items-center text-slate-500">Loading…</div>;

export default function App() {
  return (
    <StoreProvider>
      {/* Hash routing: every route works on any static host and from the file system, with no server rewrites. */}
      <HashRouter>
        <Suspense fallback={<Loading />}>
          {AUCTION_ONLY ? (
            // Auction-only site: the analysis pages are hidden (not removed); every other address opens the auction.
            <Routes>
              <Route path="/multiplayer/*" element={<MultiplayerRoutes />} />
              <Route path="*" element={<Navigate to="/multiplayer" replace />} />
            </Routes>
          ) : (
          <Routes>
            <Route path="/present/:kind/:key?" element={<Present />} />
            {/* Multiplayer mini auction: its own slim layout, loaded only when visited. */}
            <Route path="/multiplayer/*" element={<MultiplayerRoutes />} />
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              {CATEGORIES.map((c) => <Route key={c.path} path={c.path} element={<PlayersPage category={c} />} />)}
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/featured" element={<Featured />} />
              <Route path="/marquee" element={<Featured />} />
              <Route path="/sets" element={<AuctionSetsPage />} />
              <Route path="/sets/:code" element={<AuctionSetDetail />} />
              <Route path="/prices" element={<PriceAnalysis />} />
              <Route path="/prices/:lakh" element={<PriceAnalysis />} />
              <Route path="/franchises" element={<FranchisesPage />} />
              <Route path="/franchises/:code" element={<FranchiseDetail />} />
              <Route path="/retained" element={<RetainedPlayers />} />
              <Route path="/dream-xi" element={<DreamXI />} />
              <Route path="/compare" element={<ComparePage />} />
              <Route path="/shortlist" element={<ShortlistPage />} />
              <Route path="/player/:id" element={<PlayerPage />} />
              <Route path="/data-report" element={<DataReport />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          )}
        </Suspense>
      </HashRouter>
    </StoreProvider>
  );
}
