// @vitest-environment happy-dom
// Auction-only site: the real App opens the Multiplayer Mini Auction at any address, and the analysis pages are
// hidden (their files stay in the project, unchanged).
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import App from '../../src/App';
import { AUCTION_ONLY } from '../../src/siteMode';
import { render, text, waitFor, type Rendered } from './dom';

const mounted: Rendered[] = [];
afterEach(async () => { while (mounted.length) await mounted.pop()!.unmount(); });

async function openAt(hash: string): Promise<Rendered> {
  window.location.hash = hash;
  const r = await render(<App />);
  mounted.push(r);
  return r;
}

describe('auction-only site', () => {
  it('is switched on', () => {
    expect(AUCTION_ONLY).toBe(true);
  });

  it.each(['#/', '#/analytics', '#/dream-xi', '#/players', '#/player/001-x', '#/sets', '#/no-such-page', '#/present/set/BA1'])(
    '%s opens the multiplayer auction instead of an analysis page', async (hash) => {
      const r = await openAt(hash);
      await waitFor(() => expect(window.location.hash).toBe('#/multiplayer'), 10_000);
      await waitFor(() => expect(text(r.container)).toContain('IPL 2027 Mini Auction Hub'), 10_000);
      expect(text(r.container)).not.toContain('Back to analysis site');
      expect(text(r.container)).not.toContain('Cricket Analytics'); // analysis sidebar not shown
      expect(document.title).toBe('IPL 2027 Mini Auction');
    }, 20_000);

  it('multiplayer addresses still open directly', async () => {
    const r = await openAt('#/multiplayer/create');
    await waitFor(() => expect(text(r.container)).toContain('Create an auction room'), 10_000);
    expect(window.location.hash).toBe('#/multiplayer/create');
  }, 20_000);

  it('the analysis pages are hidden, not deleted', () => {
    for (const f of ['Dashboard', 'Analytics', 'DreamXI', 'PlayersPage', 'AuctionSets', 'PriceAnalysis', 'Franchises', 'RetainedPlayers']) {
      expect(existsSync(resolve(__dirname, `../../src/pages/${f}.tsx`))).toBe(true);
    }
  });
});
