// @vitest-environment happy-dom
// The real multiplayer screens, rendered in happy-dom, talking to the real Worker + Durable Object (local workerd)
// over real HTTP and WebSockets, with the real localStorage. The page URL is set to the Worker's origin, which is
// what the Vite dev proxy gives the browser.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SeatGrant } from '../../shared/protocol';
import { AUCTION_ONLY } from '../../src/siteMode';
import { RoomApi } from '../../src/multiplayer/api';
import { connect, newPersistDir, removeDir, startLocalWorker, type LocalWorker, type TestClient } from '../../worker/test/harness';
import { RoomConnection, roomSocketUrl } from '../../src/multiplayer/connection';
import { LobbyView } from '../../src/pages/multiplayer/Lobby';
import { $, button, byTestId, click, render, renderAt, services, text, type, waitFor, type Rendered } from './dom';

let w: LocalWorker;
let api: RoomApi;
const mounted: Rendered[] = [];
const sockets: TestClient[] = [];

beforeAll(async () => {
  w = await startLocalWorker(newPersistDir());
  (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL(w.url.href);
  api = new RoomApi();
  // Warm the freshly started local runtime once (script load + first Durable Object), so the UI tests'
  // waitFor windows measure the screens, not workerd's cold start. Seen >8 s with three suites in parallel.
  const warm = await api.createRoom({ auctionName: 'Warm-up', participantName: 'Warm-up' });
  if (!warm.ok) throw new Error(`local Worker warm-up failed: ${warm.error.code}`);
});
afterAll(async () => { await w?.stop(); if (w) removeDir(w.persistDir); });
beforeEach(() => localStorage.clear());
afterEach(async () => {
  for (const s of sockets.splice(0)) s.close();
  for (const m of mounted.splice(0)) await m.unmount();
});

async function show(path: string, svc = services()): Promise<Rendered> {
  const r = await renderAt(path, svc);
  mounted.push(r);
  return r;
}

async function createViaApi(auctionName = 'Screens', participantName = 'Host'): Promise<SeatGrant> {
  const r = await api.createRoom({ auctionName, participantName });
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

async function joinViaApi(roomId: string, name: string): Promise<SeatGrant> {
  const r = await api.joinRoom(roomId, name);
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
}

/** Save a seat the way the create/join screens do, so a lobby can be opened for it. */
function remember(g: SeatGrant, participantName: string) {
  localStorage.setItem(`ipl27.mp.session.${g.roomId}`, JSON.stringify({ roomId: g.roomId, token: g.token, seat: g.seat, participantName, auctionName: '', savedAt: Date.now() }));
}

async function lobbyFor(g: SeatGrant, name: string): Promise<Rendered> {
  remember(g, name);
  const r = await show(`/multiplayer/room/${g.roomId}`);
  await waitFor(() => expect(text(byTestId(r.container, 'connection-status'))).toBe('Connected'));
  // `welcome` arrives before the first snapshot: wait for the seats too.
  await waitFor(() => expect(byTestId(r.container, 'seats')).not.toBeNull());
  return r;
}

const summary = async (roomId: string) => { const s = await api.getRoom(roomId); if (!s.ok) throw new Error(); return s.value; };

// ====================================================================== landing page
describe('multiplayer landing page', () => {
  it('offers create and join; a way back to the analysis site only when the full site is on', async () => {
    const r = await show('/multiplayer');
    expect(text(r.container)).toContain('IPL 2027 Mini Auction Hub');
    const links = [...r.container.querySelectorAll('a')].map((a) => text(a));
    expect(links).toEqual(expect.arrayContaining(['Create Auction Room', 'Join Auction Room']));
    const back = [...r.container.querySelectorAll('a')].find((a) => text(a) === 'Back to analysis site');
    if (AUCTION_ONLY) {
      expect(back).toBeUndefined();
      expect([...r.container.querySelectorAll('a')].every((a) => (a.getAttribute('href') ?? '').startsWith('/multiplayer'))).toBe(true);
    } else {
      await click(back!);
      expect(byTestId(r.container, 'outside-multiplayer')).not.toBeNull();
    }
  });
});

// ====================================================================== create
describe('create room screen', () => {
  it('creates a room, saves the seat, and opens the lobby connected as host', async () => {
    const r = await show('/multiplayer/create');
    await type($(r.container, '#auctionName'), '  Office League  ');
    await type($(r.container, '#participantName'), 'Asha');
    await click(button(r.container, 'Create room'));
    await waitFor(() => expect(r.path()).toMatch(/^\/multiplayer\/room\/[A-Z2-9]{10}$/));
    const roomId = r.path().split('/').pop()!;
    await waitFor(() => expect(text(byTestId(r.container, 'connection-status'))).toBe('Connected'));
    await waitFor(() => expect(text(byTestId(r.container, 'auction-name'))).toBe('Office League'));
    await waitFor(() => expect(byTestId(r.container, 'seats')).not.toBeNull()); // first snapshot rendered
    expect(text(byTestId(r.container, 'room-id'))).toBe(roomId);
    expect(text(byTestId(r.container, 'seat-1-name'))).toBe('Asha');
    expect(byTestId(r.container, 'seat-1-host')).not.toBeNull();
    const saved = JSON.parse(localStorage.getItem(`ipl27.mp.session.${roomId}`)!);
    expect(saved).toMatchObject({ roomId, seat: 1, participantName: 'Asha', auctionName: 'Office League' });
    expect(r.container.innerHTML).not.toContain(saved.token); // the token is never rendered
  });

  it('requires an auction name and sends nothing', async () => {
    let calls = 0;
    const r = await show('/multiplayer/create', services({ api: new RoomApi({ fetch: (i, init) => { calls++; return fetch(i, init); } }) }));
    await type($(r.container, '#participantName'), 'Asha');
    await click(button(r.container, 'Create room'));
    expect(text($(r.container, '#auctionName-error'))).toBe('Enter an auction name.');
    expect($(r.container, '#auctionName')?.getAttribute('aria-invalid')).toBe('true');
    expect(calls).toBe(0);
  });

  it('requires a participant name, treats spaces as empty, and enforces the maximum length', async () => {
    const r = await show('/multiplayer/create');
    await type($(r.container, '#auctionName'), 'X');
    await type($(r.container, '#participantName'), '     ');
    await click(button(r.container, 'Create room'));
    expect(text($(r.container, '#participantName-error'))).toBe('Enter your name.');
    await type($(r.container, '#participantName'), 'N'.repeat(25));
    await click(button(r.container, 'Create room'));
    expect(text($(r.container, '#participantName-error'))).toBe('Your name must be at most 24 characters.');
    await type($(r.container, '#auctionName'), 'A'.repeat(41));
    await click(button(r.container, 'Create room'));
    expect(text($(r.container, '#auctionName-error'))).toBe('Auction name must be at most 40 characters.');
  });

  it('shows an API failure and lets the person try again', async () => {
    const r = await show('/multiplayer/create', services({ api: new RoomApi({ baseUrl: 'http://127.0.0.1:1' }) }));
    await type($(r.container, '#auctionName'), 'X');
    await type($(r.container, '#participantName'), 'Asha');
    await click(button(r.container, 'Create room'));
    await waitFor(() => expect(text(byTestId(r.container, 'form-error'))).toMatch(/Could not reach the auction server/));
    expect(r.path()).toBe('/multiplayer/create');
    expect(button(r.container, 'Create room')?.disabled).toBe(false);
  });

  it('ignores a double submission: exactly one room is created', async () => {
    let calls = 0;
    const r = await show('/multiplayer/create', services({ api: new RoomApi({ fetch: (i, init) => { calls++; return fetch(i, init); } }) }));
    await type($(r.container, '#auctionName'), 'Double');
    await type($(r.container, '#participantName'), 'Asha');
    const submit = button(r.container, 'Create room')!;
    await click(submit);
    await click(submit);
    await click(submit);
    await waitFor(() => expect(r.path()).toMatch(/^\/multiplayer\/room\//));
    expect(calls).toBe(1);
  });
});

// ====================================================================== join
describe('join room screen', () => {
  async function joinAs(roomId: string, name: string) {
    const r = await show('/multiplayer/join');
    await type($(r.container, '#roomId'), roomId);
    await type($(r.container, '#participantName'), name);
    await click(button(r.container, 'Join room'));
    return r;
  }

  it('joins a room and opens the lobby in the next seat; everyone sees it live', async () => {
    const host = await createViaApi('Join test', 'Host');
    const hostSocket = await connect(w, host); sockets.push(hostSocket);
    const r = await joinAs(host.roomId.toLowerCase(), 'Ravi');
    await waitFor(() => expect(r.path()).toBe(`/multiplayer/room/${host.roomId}`));
    await waitFor(() => expect(text(byTestId(r.container, 'participant-count'))).toBe('Participants joined: 2/10'));
    expect(text(byTestId(r.container, 'seat-2-name'))).toBe('Ravi');
    expect(r.container.querySelector('[data-testid="seat-2"]')?.className).toContain('ring-blue-500'); // "you"
    await hostSocket.snapshot((s) => s.participants[1]?.connected === true);
  });

  it('room full', async () => {
    const host = await createViaApi('Full', 'P1');
    for (let i = 2; i <= 10; i++) await joinViaApi(host.roomId, `P${i}`);
    const r = await joinAs(host.roomId, 'Eleven');
    await waitFor(() => expect(text($(r.container, '#roomId-error'))).toBe('This room already has all 10 participants.'));
  });

  it('room not found', async () => {
    const r = await joinAs('ZZZZZZZZZZ', 'Ravi');
    await waitFor(() => expect(text($(r.container, '#roomId-error'))).toMatch(/No auction room has that ID/));
  });

  it('duplicate participant name', async () => {
    const host = await createViaApi('Dup', 'Asha');
    const r = await joinAs(host.roomId, 'asha');
    await waitFor(() => expect(text($(r.container, '#participantName-error'))).toMatch(/already uses that name/));
  });

  it('already-started room', async () => {
    const host = await createViaApi('Started', 'P1');
    for (let i = 2; i <= 10; i++) await joinViaApi(host.roomId, `P${i}`);
    const s = await connect(w, host); sockets.push(s);
    s.send({ type: 'start_selection' });
    await s.snapshot((x) => x.stage === 'selecting');
    const r = await joinAs(host.roomId, 'Late');
    await waitFor(() => expect(text($(r.container, '#roomId-error'))).toMatch(/already started/));
  });

  it('invalid room ID format is caught before any request', async () => {
    let calls = 0;
    const r = await show('/multiplayer/join', services({ api: new RoomApi({ fetch: (i, init) => { calls++; return fetch(i, init); } }) }));
    await type($(r.container, '#roomId'), 'abc');
    await type($(r.container, '#participantName'), 'Ravi');
    await click(button(r.container, 'Join room'));
    expect(text($(r.container, '#roomId-error'))).toMatch(/10 letters and numbers/);
    expect(calls).toBe(0);
  });

  it('an invitation link shows the room before joining', async () => {
    const host = await createViaApi('Invite Cup', 'Host');
    const r = await show(`/multiplayer/join/${host.roomId}`);
    await waitFor(() => expect(text(byTestId(r.container, 'room-preview'))).toMatch(/Invite Cup.*1 of 10 seats taken/));
    expect(($(r.container, '#roomId') as HTMLInputElement).value).toBe(host.roomId);
  });

  it('a device that already has a seat goes back to its lobby instead of joining again', async () => {
    const host = await createViaApi('Again', 'Host');
    const me = await joinViaApi(host.roomId, 'Ravi');
    remember(me, 'Ravi');
    const r = await show(`/multiplayer/join/${host.roomId}`);
    expect(byTestId(r.container, 'existing-seat')).not.toBeNull();
    await type($(r.container, '#participantName'), 'Ravi again');
    await click(button(r.container, 'Join room'));
    await waitFor(() => expect(r.path()).toBe(`/multiplayer/room/${host.roomId}`));
    expect((await summary(host.roomId)).seatsTaken).toBe(2); // no new participant
  });
});

// ====================================================================== lobby
describe('waiting lobby', () => {
  it('renders ten seat cards with names, empty seats, host badge, count and connection status', async () => {
    const host = await createViaApi('Lobby', 'Host');
    await joinViaApi(host.roomId, 'Ravi');
    await joinViaApi(host.roomId, 'Meera');
    const r = await lobbyFor(host, 'Host');
    await waitFor(() => expect(text(byTestId(r.container, 'participant-count'))).toBe('Participants joined: 3/10'));
    const seats = byTestId(r.container, 'seats')!.querySelectorAll('li');
    expect(seats).toHaveLength(10);
    expect([...seats].map((s) => s.getAttribute('data-status'))).toEqual(['connected', 'disconnected', 'disconnected', ...Array(7).fill('empty')]);
    expect([1, 2, 3].map((n) => text(byTestId(r.container, `seat-${n}-name`)))).toEqual(['Host', 'Ravi', 'Meera']);
    expect(byTestId(r.container, 'seat-4')?.textContent).toBe('Seat 4Waiting…');
    expect(byTestId(r.container, 'seat-1-host')).not.toBeNull();
    expect(byTestId(r.container, 'seat-2-host')).toBeNull();
    expect(text(byTestId(r.container, 'remaining'))).toMatch(/Waiting for 7 more participants · 1 online/);
    expect(r.container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('3');
  });

  it('updates live from server snapshots as people join, connect and disconnect', async () => {
    const host = await createViaApi('Live', 'Host');
    const r = await lobbyFor(host, 'Host');
    const ravi = await joinViaApi(host.roomId, 'Ravi');
    await waitFor(() => expect(text(byTestId(r.container, 'participant-count'))).toBe('Participants joined: 2/10'));
    expect(byTestId(r.container, 'seat-2')?.getAttribute('data-status')).toBe('disconnected');
    const raviSocket = await connect(w, ravi);
    await waitFor(() => expect(text(byTestId(r.container, 'seat-2-status'))).toBe('Online'));
    raviSocket.close();
    await waitFor(() => expect(text(byTestId(r.container, 'seat-2-status'))).toBe('Offline'));
  });

  it('shows an acting host while the original host is away, and hands control back', async () => {
    const host = await createViaApi('Acting', 'Host');
    const ravi = await joinViaApi(host.roomId, 'Ravi');
    const hostSocket = await connect(w, host);
    const r = await lobbyFor(ravi, 'Ravi');
    await waitFor(() => expect(byTestId(r.container, 'seat-1')?.getAttribute('data-status')).toBe('connected'));
    expect(byTestId(r.container, 'seat-2-acting-host')).toBeNull();
    hostSocket.close();
    await waitFor(() => expect(byTestId(r.container, 'seat-2-acting-host')).not.toBeNull());
    expect(byTestId(r.container, 'seat-1-host')).not.toBeNull(); // still the original host
    expect(byTestId(r.container, 'start-selection')).toBeNull(); // acting host gets no start button
    const back = await connect(w, host); sockets.push(back);
    await waitFor(() => expect(byTestId(r.container, 'seat-2-acting-host')).toBeNull());
  });
});

// ====================================================================== host controls
describe('host controls', () => {
  it('the original host sees Start, disabled with a reason below 10, enabled at 10, and it starts selection', async () => {
    const host = await createViaApi('Start', 'Host');
    const r = await lobbyFor(host, 'Host');
    const start = () => byTestId(r.container, 'start-selection') as HTMLButtonElement;
    expect(start()).not.toBeNull();
    expect(start().disabled).toBe(true);
    expect(text(byTestId(r.container, 'start-reason'))).toBe('Waiting for 9 more participants (1/10 joined).');
    for (let i = 2; i <= 9; i++) await joinViaApi(host.roomId, `P${i}`);
    await waitFor(() => expect(text(byTestId(r.container, 'participant-count'))).toBe('Participants joined: 9/10'));
    expect(start().disabled).toBe(true);
    await joinViaApi(host.roomId, 'P10');
    await waitFor(() => expect(start().disabled).toBe(false)); // enabled by the server snapshot, not a local count
    await click(start());
    // The lobby gives way to lucky-number selection (Stage 4); the Start button is gone with it.
    await waitFor(() => expect(byTestId(r.container, 'room-stage')?.getAttribute('data-stage')).toBe('selecting'));
    expect(byTestId(r.container, 'start-selection')).toBeNull();
    expect(byTestId(r.container, 'numbers')!.querySelectorAll('button')).toHaveLength(10);
    expect((await summary(host.roomId)).stage).toBe('selecting');
  });

  it('a participant who is not the host does not see the Start button', async () => {
    const host = await createViaApi('NoStart', 'Host');
    const ravi = await joinViaApi(host.roomId, 'Ravi');
    const r = await lobbyFor(ravi, 'Ravi');
    expect(byTestId(r.container, 'start-selection')).toBeNull();
    expect(text(byTestId(r.container, 'waiting-for-host'))).toMatch(/host will start number selection/);
  });

  it('a server rejection is shown to the host', async () => {
    // A real rejection from the real server: the original host asks to start with only 2 of 10 seated.
    const host = await createViaApi('Reject', 'Host');
    await joinViaApi(host.roomId, 'Ravi');
    const conn = new RoomConnection({ url: roomSocketUrl(location.origin, host.roomId), token: host.token });
    conn.start();
    await waitFor(() => expect(conn.getState().snapshot?.participants.length).toBe(2));
    const result = await conn.request({ type: 'start_selection' });
    expect(result.ok).toBe(false);
    const message = result.ok ? '' : result.error.message;
    expect(message).toBe('Need exactly 10 participants, have 2');
    // The lobby view shows what the server said.
    const r = await render(
      <LobbyView roomId={host.roomId} snapshot={conn.getState().snapshot} state={conn.getState()} pending={false}
        actionError={message} invite="http://x/#/multiplayer/join/X" onStart={() => {}} onLeave={() => {}} onRetry={() => {}} />,
    );
    mounted.push(r);
    expect(byTestId(r.container, 'action-error')?.textContent).toBe('The server did not accept thatNeed exactly 10 participants, have 2');
    conn.stop();
  });
});

// ====================================================================== session / refresh
describe('session persistence and recovery', () => {
  it('a refresh reuses the saved token and keeps the same seat (no new participant)', async () => {
    const host = await createViaApi('Refresh', 'Host');
    const ravi = await joinViaApi(host.roomId, 'Ravi');
    const first = await lobbyFor(ravi, 'Ravi');
    const tokenBefore = JSON.parse(localStorage.getItem(`ipl27.mp.session.${host.roomId}`)!).token;
    await first.unmount(); // page unload
    mounted.splice(mounted.indexOf(first), 1);
    const second = await show(`/multiplayer/room/${host.roomId}`); // page load
    await waitFor(() => expect(text(byTestId(second.container, 'connection-status'))).toBe('Connected'));
    // `welcome` (Connected) arrives before the first snapshot: wait for the seats, not just the badge.
    await waitFor(() => expect(second.container.querySelector('[data-testid="seat-2"]')?.className).toContain('ring-blue-500'));
    expect(JSON.parse(localStorage.getItem(`ipl27.mp.session.${host.roomId}`)!).token).toBe(tokenBefore);
    expect((await summary(host.roomId)).seatsTaken).toBe(2);
  });

  it('leaving the lobby closes the connection: others see the seat go offline', async () => {
    const host = await createViaApi('Leave', 'Host');
    const ravi = await joinViaApi(host.roomId, 'Ravi');
    const hostSocket = await connect(w, host); sockets.push(hostSocket);
    const r = await lobbyFor(ravi, 'Ravi');
    await hostSocket.snapshot((s) => s.participants[1]?.connected === true);
    await click(button(r.container, 'Leave lobby'));
    await waitFor(() => expect(r.path()).toBe('/multiplayer'));
    await hostSocket.snapshot((s) => s.participants[1]?.connected === false);
    expect(localStorage.getItem(`ipl27.mp.session.${host.roomId}`)).not.toBeNull(); // seat kept on this device
  });

  it('an unrecognised token shows a recovery message and can be removed', async () => {
    const host = await createViaApi('Bad token', 'Host');
    remember({ roomId: host.roomId, token: 'B'.repeat(43), seat: 2 }, 'Ghost');
    const r = await show(`/multiplayer/room/${host.roomId}`);
    await waitFor(() => expect(text(byTestId(r.container, 'ended-panel'))).toMatch(/Your saved seat was not accepted/));
    await click(button(r.container, 'Remove saved seat'));
    await waitFor(() => expect(r.path()).toBe(`/multiplayer/join/${host.roomId}`));
    expect(localStorage.getItem(`ipl27.mp.session.${host.roomId}`)).toBeNull();
  });

  it('a lobby URL without a saved seat offers to join instead of connecting', async () => {
    const host = await createViaApi('Stranger', 'Host');
    const r = await show(`/multiplayer/room/${host.roomId}`);
    expect(text(r.container)).toMatch(/No seat on this device/);
    expect([...r.container.querySelectorAll('a')].some((a) => text(a) === 'Join this room')).toBe(true);
  });
});
