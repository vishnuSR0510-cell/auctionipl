// @vitest-environment happy-dom
// Stages 4–7 through the real screens: one participant uses the UI (happy-dom, real localStorage, real HTTP and
// WebSockets to the local Worker + Durable Object); the other nine are scripted WebSocket clients.
import { act } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { catalogPlayer } from '../../shared/catalog';
import type { RoomSnapshot, SeatGrant } from '../../shared/protocol';
import { RoomApi } from '../../src/multiplayer/api';
import { auctionPlayer, bidBlocker, franchiseName } from '../../src/multiplayer/roomModel';
import { connect, FAST_CLOCK, newPersistDir, removeDir, startLocalWorker, type LocalWorker, type TestClient } from '../../worker/test/harness';
import { byTestId, click, renderAt, services, text, waitFor, type Rendered } from './dom';

let w: LocalWorker;
let api: RoomApi;
const mounted: Rendered[] = [];
const sockets: TestClient[] = [];

beforeAll(async () => {
  w = await startLocalWorker(newPersistDir(), 0, { ...FAST_CLOCK, DEV_LOT_TIMER_MS: '5000' });
  (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(w.url.href);
  api = new RoomApi();
  const warm = await api.createRoom({ auctionName: 'Warm-up', participantName: 'Warm-up' });
  if (!warm.ok) throw new Error(`local Worker warm-up failed: ${warm.error.code}`);
});
afterAll(async () => { await w?.stop(); if (w) removeDir(w.persistDir); });
afterEach(async () => {
  for (const s of sockets.splice(0)) s.close();
  for (const m of mounted.splice(0)) await m.unmount();
  localStorage.clear();
});

const latest = (c: TestClient): RoomSnapshot | null => {
  for (let i = c.messages.length - 1; i >= 0; i--) { const m = c.messages[i]; if (m.type === 'snapshot') return m.snapshot; }
  return null;
};

async function choose(el: HTMLElement | null, value: string): Promise<void> {
  if (!(el instanceof HTMLSelectElement)) throw new Error('not a select');
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(el, value); el.dispatchEvent(new Event('change', { bubbles: true })); });
}

function remember(g: SeatGrant, participantName: string) {
  localStorage.setItem(`ipl27.mp.session.${g.roomId}`, JSON.stringify({ roomId: g.roomId, token: g.token, seat: g.seat, participantName, auctionName: '', savedAt: Date.now() }));
}

async function openRoom(g: SeatGrant): Promise<Rendered> {
  const r = await renderAt(`/multiplayer/room/${g.roomId}`, services());
  mounted.push(r);
  await waitFor(() => expect(text(byTestId(r.container, 'connection-status'))).toBe('Connected'));
  return r;
}

const stageOf = (r: Rendered) => byTestId(r.container, 'room-stage')?.getAttribute('data-stage') ?? 'waiting';

describe('the room after the lobby, through the real screens', () => {
  it('number selection → allocation reveal → live bidding → Playing XI → results, as seen by one participant', async () => {
    const host = await api.createRoom({ auctionName: 'Screens Auction', participantName: 'Host' });
    if (!host.ok) throw new Error(host.error.message);
    const grants: SeatGrant[] = [host.value];
    for (let i = 2; i <= 10; i++) {
      const j = await api.joinRoom(host.value.roomId, `P${i}`);
      if (!j.ok) throw new Error(j.error.message);
      grants.push(j.value);
    }
    for (const g of grants.slice(1)) sockets.push(await connect(w, g));
    const others = sockets; // seats 2–10
    remember(host.value, 'Host');
    let r = await openRoom(host.value);

    // ---- Stage 4: lucky numbers
    await waitFor(() => expect((byTestId(r.container, 'start-selection') as HTMLButtonElement).disabled).toBe(false));
    await click(byTestId(r.container, 'start-selection'));
    await waitFor(() => expect(stageOf(r)).toBe('selecting'));
    others[0].send({ type: 'select_number', number: 3 });
    await waitFor(() => expect(byTestId(r.container, 'number-3')?.getAttribute('data-state')).toBe('taken'));
    expect((byTestId(r.container, 'number-3') as HTMLButtonElement).disabled).toBe(true);
    expect(text(byTestId(r.container, 'number-3'))).toContain('P2');
    await click(byTestId(r.container, 'number-7'));
    await waitFor(() => expect(byTestId(r.container, 'number-7')?.getAttribute('data-state')).toBe('mine'));
    expect(text(byTestId(r.container, 'select-reason'))).toBe('You picked number 7. It is locked in.');
    // Every other number is now locked for this participant.
    expect([...byTestId(r.container, 'numbers')!.querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
    await waitFor(() => expect(text(byTestId(r.container, 'picked-count'))).toBe('2/10 picked'));

    const free = [1, 2, 4, 5, 6, 8, 9, 10];
    others.slice(1).forEach((c, i) => c.send({ type: 'select_number', number: free[i] }));
    await waitFor(() => expect(stageOf(r)).toBe('allocated'));
    const allocation = latest(others[0])!.allocation!;
    const mine = allocation[6];
    const skip = byTestId(r.container, 'skip-reveal');
    if (skip) await click(skip);
    await waitFor(() => expect(text(byTestId(r.container, 'my-franchise'))).toBe(franchiseName(mine)));
    for (let n = 1; n <= 10; n++) expect(text(byTestId(r.container, `allocation-${n}-franchise`))).toBe(franchiseName(allocation[n - 1]));
    expect(text(byTestId(r.container, 'allocation-7-owner'))).toBe('Host (you)');

    // ---- Stage 5: start, bid, sold
    await click(byTestId(r.container, 'continue-auction'));
    await waitFor(() => expect(stageOf(r)).toBe('auction'));
    const s0 = await waitFor(() => { const s = latest(others[0])!; expect(s.lot).not.toBeNull(); return s; });
    const lot = s0.lot!;
    await waitFor(() => expect(text(byTestId(r.container, 'lot-player'))).toBe(auctionPlayer(lot.playerId)!.fullName));
    expect(Number(text(byTestId(r.container, 'timer-seconds')))).toBeGreaterThan(0);
    const blocker = bidBlocker(s0.franchises.find((f) => f.code === mine)!, lot.playerId, lot.basePriceLakh);
    if (blocker === null) {
      await waitFor(() => expect((byTestId(r.container, 'bid-button') as HTMLButtonElement).disabled).toBe(false));
      await click(byTestId(r.container, 'bid-button'));
      await waitFor(() => expect(text(byTestId(r.container, 'highest-bidder'))).toContain(franchiseName(mine)));
      expect(text(byTestId(r.container, 'bid-reason'))).toBe('You hold the highest bid.');
      const before = s0.franchises.find((f) => f.code === mine)!.purseLakh;
      await waitFor(() => expect(byTestId(r.container, 'lot-result')?.getAttribute('data-outcome')).toBe('sold'), 10_000);
      const after = await waitFor(() => { const f = latest(others[0])!.franchises.find((x) => x.code === mine)!; expect(f.purchases).toHaveLength(1); return f; });
      expect(after.purseLakh).toBe(before - lot.basePriceLakh);
    } else {
      expect(text(byTestId(r.container, 'bid-reason'))).toBe(blocker);
    }

    // ---- current set panel and the host's Hold / Resume
    expect(text(byTestId(r.container, 'set-title'))).toContain(`Set ${catalogPlayer(lot.playerId)!.setNo}`);
    expect(byTestId(r.container, `set-player-${lot.playerId}`)).not.toBeNull();
    await click(byTestId(r.container, 'hold-button'));
    await waitFor(() => expect(byTestId(r.container, 'hold-banner')).not.toBeNull());
    await waitFor(() => expect(latest(others[0])!.held).toBe(true));
    expect(text(byTestId(r.container, 'hold-button'))).toContain('Resume auction');
    await click(byTestId(r.container, 'hold-button'));
    await waitFor(() => expect(byTestId(r.container, 'hold-banner')).toBeNull());
    await waitFor(() => expect(latest(others[0])!.held).toBe(false));

    // ---- Stage 6: Playing XI (own franchise only)
    await click(byTestId(r.container, 'tab-teams'));
    await waitFor(() => expect(text(byTestId(r.container, 'team-name'))).toBe(franchiseName(mine)));
    expect(byTestId(r.container, 'xi-formation')).not.toBeNull();
    const addButtons = () => [...byTestId(r.container, 'squad')!.querySelectorAll<HTMLButtonElement>('button[data-testid^="xi-add-"]')];
    expect(addButtons().length).toBeGreaterThan(2);
    const firstId = addButtons()[0].dataset.testid!.slice('xi-add-'.length);
    await click(addButtons()[0]);
    const secondId = addButtons()[0].dataset.testid!.slice('xi-add-'.length);
    await click(addButtons()[0]);
    expect(byTestId(r.container, 'xi-slot-0')!.getAttribute('data-player')).toBe(firstId);
    expect(byTestId(r.container, 'xi-slot-1')!.getAttribute('data-player')).toBe(secondId);
    await click(byTestId(r.container, 'xi-c-1')); // second batter is captain
    await click(byTestId(r.container, 'save-xi'));
    await waitFor(() => expect(latest(others[0])!.franchises.find((f) => f.code === mine)!).toMatchObject({ playingXI: [firstId, secondId], captain: secondId, viceCaptain: null }));
    await waitFor(() => expect(text(byTestId(r.container, 'xi-count'))).toBe('2/11'));
    expect(text(byTestId(r.container, 'xi-list'))).toContain('(C)');
    const tags = [...byTestId(r.container, 'squad')!.querySelectorAll('[data-testid="squad-tag"]')].map((e) => text(e));
    expect(tags.filter((t) => t === 'R').length).toBeGreaterThan(0);
    if (blocker === null) expect(tags).toContain('NEW');
    const otherCode = allocation.find((c) => c !== mine)!;
    await click(byTestId(r.container, `team-tab-${otherCode}`));
    await waitFor(() => expect(text(byTestId(r.container, 'team-name'))).toBe(franchiseName(otherCode)));
    expect(byTestId(r.container, 'save-xi')).toBeNull();
    expect(byTestId(r.container, 'squad')!.querySelectorAll('button')).toHaveLength(0);
    expect(byTestId(r.container, 'xi-formation')!.querySelectorAll('button, select')).toHaveLength(0); // read-only field

    // ---- Stage 7: results, filters and the server's history
    await click(byTestId(r.container, 'tab-results'));
    await waitFor(() => expect(byTestId(r.container, 'history-table')).not.toBeNull());
    const filters = byTestId(r.container, 'result-filters')!;
    await choose(filters.querySelectorAll('select')[3] as HTMLElement, 'purchased');
    await waitFor(() => expect(text(byTestId(r.container, 'result-count'))).toBe(blocker === null ? '1 player' : '0 players'));
    await choose(filters.querySelectorAll('select')[3] as HTMLElement, 'retained');
    await waitFor(() => expect(text(byTestId(r.container, 'result-count'))).toBe('183 players (showing the first 150)'));
    if (blocker === null) {
      await waitFor(() => expect(text(byTestId(r.container, 'history-table'))).toMatch(/SOLD · /));
    }

    // ---- refresh: the same seat comes back to the same franchise and the running auction
    await mounted.pop()!.unmount();
    r = await openRoom(host.value);
    await waitFor(() => expect(stageOf(r)).toBe('auction'));
    await waitFor(() => expect(text(byTestId(r.container, `franchise-${mine}`))).toContain('You'));
  }, 90_000);
});
