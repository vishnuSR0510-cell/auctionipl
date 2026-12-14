import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { RoomApi } from '../../multiplayer/api';
import { MemoryStorage, SessionStore } from '../../multiplayer/session';

/** What the multiplayer screens talk to. Tests swap in a Worker URL and in-memory storage; the app uses defaults. */
export interface MultiplayerServices {
  api: RoomApi;
  sessions: SessionStore;
  /** False when localStorage is blocked: seats then live only until this tab is closed or refreshed. */
  persistent: boolean;
  /** Origin of the Worker for WebSockets; undefined = this page's origin (Vite dev proxy). */
  origin?: string;
  confirm: (message: string) => boolean;
  /** URL of the current page, used to build invitation links. */
  pageHref: () => string;
}

function defaultServices(): MultiplayerServices {
  const sessions = new SessionStore();
  const persistent = sessions.available;
  return {
    api: new RoomApi(),
    sessions: persistent ? sessions : new SessionStore(new MemoryStorage()),
    persistent,
    confirm: (m) => window.confirm(m),
    pageHref: () => window.location.href,
  };
}

const Ctx = createContext<MultiplayerServices | null>(null);

export function MultiplayerServicesProvider({ value, children }: { value?: MultiplayerServices; children: ReactNode }) {
  const services = useMemo(() => value ?? defaultServices(), [value]);
  return <Ctx.Provider value={services}>{children}</Ctx.Provider>;
}

export function useMultiplayer(): MultiplayerServices {
  const s = useContext(Ctx);
  if (!s) throw new Error('useMultiplayer must be used inside MultiplayerServicesProvider');
  return s;
}
