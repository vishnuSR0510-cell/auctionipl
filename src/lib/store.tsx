import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

function useLocalList(key: string, max?: number) {
  const [list, setList] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? '[]');
      return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* storage full / private mode */ }
  }, [key, list]);
  const toggle = useCallback((id: string) => setList((l) => {
    if (l.includes(id)) return l.filter((x) => x !== id);
    const next = [...l, id];
    return max && next.length > max ? next.slice(next.length - max) : next;
  }), [max]);
  const remove = useCallback((id: string) => setList((l) => l.filter((x) => x !== id)), []);
  const clear = useCallback(() => setList([]), []);
  return { list, toggle, remove, clear, setList };
}

interface Store {
  shortlist: string[];
  toggleShortlist: (id: string) => void;
  removeShortlist: (id: string) => void;
  clearShortlist: () => void;
  compare: string[];
  toggleCompare: (id: string) => void;
  removeCompare: (id: string) => void;
  clearCompare: () => void;
  setCompare: (ids: string[]) => void;
  profileId: string | null;
  openProfile: (id: string) => void;
  closeProfile: () => void;
}

const Ctx = createContext<Store | null>(null);
export const MAX_COMPARE = 3;

export function StoreProvider({ children }: { children: ReactNode }) {
  const s = useLocalList('ipl27.shortlist');
  const c = useLocalList('ipl27.compare', MAX_COMPARE);
  const [profileId, setProfileId] = useState<string | null>(null);
  const value = useMemo<Store>(() => ({
    shortlist: s.list, toggleShortlist: s.toggle, removeShortlist: s.remove, clearShortlist: s.clear,
    compare: c.list, toggleCompare: c.toggle, removeCompare: c.remove, clearCompare: c.clear, setCompare: c.setList,
    profileId, openProfile: setProfileId, closeProfile: () => setProfileId(null),
  }), [s.list, s.toggle, s.remove, s.clear, c.list, c.toggle, c.remove, c.clear, c.setList, profileId]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside StoreProvider');
  return v;
}
