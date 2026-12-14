// @vitest-environment happy-dom
// Development-only "Add 9 Demo Participants", through the real screens: the host uses the UI (happy-dom, real
// localStorage, real HTTP and WebSockets to the local Worker + Durable Object); the demos join from the same page.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { RoomApi } from '../../src/multiplayer/api';
import { DEMO_NAMES, existingDemoParticipants } from '../../src/multiplayer/demoParticipants';
import { FAST_CLOCK, newPersistDir, removeDir, startLocalWorker, type LocalWorker } from '../../worker/test/harness';
import { byTestId, click, renderAt, services, text, waitFor, type Rendered } from './dom';

let w: LocalWorker;
let api: RoomApi;
const mounted: Rendered[] = [];
const rooms: string[] = [];

beforeAll(async () => {
  w = await startLocalWorker(newPersistDir(), 0, { ...FAST_CLOCK, DEV_LOT_TIMER_MS: '5000' });
  (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(w.url.href);
  api = new RoomApi();
});
afterAll(async () => { await w?.stop(); if (w) removeDir(w.persistDir); });
afterEach(async () => {
  for (const id of rooms.splice(0)) existingDemoParticipants(id)?.stop();
  for (const m of mounted.splice(0)) await m.unmount();
  localStorage.clear();
  sessionStorage.clear();
});

const stageOf = (r: Rendered) => byTestId(r.container, 'room-stage')?.getAttribute('data-stage') ?? 'waiting';

describe('demo participants in the real lobby (development only)', () => {
  it('host adds 9 demos, starts, picks number 1, demos pick 2-10, allocation, auction with opt-in demo bidding', async () => {
    const host = await api.createRoom({ auctionName: 'Demo UI check', participantName: 'Vishnu' });
    if (!host.ok) throw new Error(host.error.message);
    const g = host.value;
    rooms.push(g.roomId);
    localStorage.setItem(`ipl27.mp.session.${g.roomId}`, JSON.stringify({ roomId: g.roomId, token: g.token, seat: g.seat, participantName: 'Vishnu', auctionName: '', savedAt: Date.now() }));
    const r = await renderAt(`/multiplayer/room/${g.roomId}`, services());
    mounted.push(r);
    await waitFor(() => expect(text(byTestId(r.container, 'connection-status'))).toBe('Connected'));

    // The button is on the lobby, for the original host.
    const add = await waitFor(() => { const b = byTestId(r.container, 'add-demo-participants'); expect(b).not.toBeNull(); return b!; });
    expect(text(add)).toBe('Add 9 Demo Participants');
    await click(add);

    // The lobby fills to 10/10 in real time; the host stays seat 1 and host.
    await waitFor(() => expect(text(byTestId(r.container, 'demo-status'))).toBe('9 of 9 demo participants connected'), 15_000);
    await waitFor(() => expect((byTestId(r.container, 'start-selection') as HTMLButtonElement).disabled).toBe(false), 15_000);
    const seats = text(byTestId(r.container, 'seats'));
    for (const name of ['Vishnu', ...DEMO_NAMES]) expect(seats).toContain(name);
    expect(byTestId(r.container, 'seat-1-host')).not.toBeNull();
    expect(byTestId(r.container, 'add-demo-participants')).toBeNull(); // room is full

    // Start → lucky numbers: the demos take 2-10, number 1 is left for the host.
    await click(byTestId(r.container, 'start-selection'));
    await waitFor(() => expect(stageOf(r)).toBe('selecting'));
    await waitFor(() => expect(text(byTestId(r.container, 'picked-count'))).toBe('9/10 picked'), 20_000);
    for (let n = 2; n <= 10; n++) expect(byTestId(r.container, `number-${n}`)?.getAttribute('data-state')).toBe('taken');
    expect(byTestId(r.container, 'number-1')?.getAttribute('data-state')).toBe('free');
    await click(byTestId(r.container, 'number-1'));

    // The real allocation screen.
    await waitFor(() => expect(stageOf(r)).toBe('allocated'));
    const skip = byTestId(r.container, 'skip-reveal');
    if (skip) await click(skip);
    await waitFor(() => expect(text(byTestId(r.container, 'allocation-1-owner'))).toBe('Vishnu (you)'));
    for (let n = 2; n <= 10; n++) expect(text(byTestId(r.container, `allocation-${n}-owner`))).toBe(DEMO_NAMES[n - 2]);

    // Live auction: the panel stays, bidding is off until the host switches it on.
    await click(byTestId(r.container, 'continue-auction'));
    await waitFor(() => expect(stageOf(r)).toBe('auction'));
    const toggle = await waitFor(() => { const t = byTestId(r.container, 'demo-auto-bid') as HTMLInputElement | null; expect(t).not.toBeNull(); return t!; });
    expect(toggle.checked).toBe(false);
    await click(toggle);
    await waitFor(() => expect(text(byTestId(r.container, 'demo-bid-count'))).not.toBe('(0 accepted so far)'), 20_000);
    await waitFor(() => expect(text(byTestId(r.container, 'current-bid'))).not.toContain('No bids'), 10_000);
  }, 120_000);
});
