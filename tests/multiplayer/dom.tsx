// Minimal DOM helpers for rendering the real multiplayer screens in happy-dom (no testing-library dependency).
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import MultiplayerRoutes from '../../src/pages/multiplayer/MultiplayerRoutes';
import type { MultiplayerServices } from '../../src/pages/multiplayer/services';
import { RoomApi } from '../../src/multiplayer/api';
import { SessionStore } from '../../src/multiplayer/session';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export interface Rendered {
  container: HTMLElement;
  unmount: () => Promise<void>;
  /** Current router path (e.g. "/multiplayer/room/K7MPQ2HXRA"). */
  path: () => string;
}

export async function render(ui: ReactElement): Promise<Rendered> {
  const container = document.createElement('div');
  document.body.append(container);
  let root: Root | null = createRoot(container);
  await act(async () => { root!.render(ui); });
  return {
    container,
    path: () => container.querySelector('[data-testid="router-path"]')?.getAttribute('data-path') ?? '',
    unmount: async () => {
      await act(async () => { root?.unmount(); });
      root = null;
      container.remove();
    },
  };
}

function PathProbe() {
  const loc = useLocation();
  return <span data-testid="router-path" data-path={loc.pathname} hidden />;
}

/** Services pointing at the page origin (the test sets the page URL to the local Worker). */
export function services(over: Partial<MultiplayerServices> = {}): MultiplayerServices {
  return {
    api: new RoomApi(),
    sessions: new SessionStore(window.localStorage),
    persistent: true,
    confirm: () => true,
    pageHref: () => window.location.href,
    ...over,
  };
}

/** Render the multiplayer section at `path`, exactly as App.tsx mounts it. */
export function renderAt(path: string, svc: MultiplayerServices = services()): Promise<Rendered> {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PathProbe />
      <Routes>
        <Route path="/multiplayer/*" element={<MultiplayerRoutes services={svc} />} />
        <Route path="*" element={<div data-testid="outside-multiplayer" />} />
      </Routes>
    </MemoryRouter>,
  );
}

export const $ = (root: ParentNode, selector: string) => root.querySelector<HTMLElement>(selector);
export const byTestId = (root: ParentNode, id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
export const text = (el: Element | null) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Type into a React-controlled input the way a browser does (native setter + input event). */
export async function type(input: HTMLElement | null, value: string): Promise<void> {
  if (!(input instanceof HTMLInputElement)) throw new Error('not an input');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

export async function click(el: HTMLElement | null): Promise<void> {
  if (!el) throw new Error('nothing to click');
  await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
}

/** Find a button by its visible text. */
export function button(root: ParentNode, label: string | RegExp): HTMLButtonElement | null {
  return [...root.querySelectorAll('button')].find((b) => (typeof label === 'string' ? text(b) === label : label.test(text(b)))) ?? null;
}

/** Poll (inside act) until `check` stops throwing. */
export async function waitFor<T>(check: () => T, timeoutMs = 8000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last: unknown;
  for (;;) {
    try {
      return check();
    } catch (e) {
      last = e;
    }
    if (Date.now() > deadline) throw last instanceof Error ? last : new Error(String(last));
    await act(async () => { await new Promise((r) => setTimeout(r, 25)); });
  }
}
