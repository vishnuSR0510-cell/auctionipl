// Pure editing logic for a franchise's Playing XI on the formation screen. The draft has 11 positions (empty ones
// allowed while editing); what is saved is the compact batting order the server stores. The server re-checks
// everything: players must be in the owner's squad, captain and vice-captain must be two different XI players.
import { PLAYING_XI_SIZE, type ClientMessage, type FranchiseView, type XiRole } from '../../shared/protocol';

export type SetPlayingXIMessage = Extract<ClientMessage, { type: 'set_playing_xi' }>;

export type Leader = 'C' | 'VC';

export interface XIDraft {
  /** Always 11 entries: index = position, null = empty. */
  slots: (string | null)[];
  roles: (XiRole | null)[];
  captain: string | null;
  viceCaptain: string | null;
}

const pad = <T,>(xs: readonly T[]): (T | null)[] => Array.from({ length: PLAYING_XI_SIZE }, (_, i) => xs[i] ?? null);

/** The saved XI as a draft: saved players fill positions 1…n in order. */
export function draftFromView(view: Pick<FranchiseView, 'playingXI' | 'xiRoles' | 'captain' | 'viceCaptain'> | undefined): XIDraft {
  return {
    slots: pad(view?.playingXI ?? []),
    roles: pad(view?.xiRoles ?? []),
    captain: view?.captain ?? null,
    viceCaptain: view?.viceCaptain ?? null,
  };
}

/** Captain / vice-captain must be in the XI; anyone removed loses the armband. */
function fixLeaders(d: XIDraft): XIDraft {
  const inXI = (id: string | null) => id !== null && d.slots.includes(id);
  return { ...d, captain: inXI(d.captain) ? d.captain : null, viceCaptain: inXI(d.viceCaptain) ? d.viceCaptain : null };
}

/**
 * Put a player at a position (replacing whoever is there). If the player is already elsewhere in the XI, the two
 * positions swap, so nobody appears twice. A newly placed player starts with `role` (the auction list role or none).
 */
export function placePlayer(d: XIDraft, index: number, id: string, role: XiRole | null): XIDraft {
  const slots = [...d.slots];
  const roles = [...d.roles];
  const from = slots.indexOf(id);
  if (from === index) return d;
  if (from >= 0) {
    [slots[from], slots[index]] = [slots[index], slots[from]];
    [roles[from], roles[index]] = [roles[index], roles[from]];
  } else {
    slots[index] = id;
    roles[index] = role;
  }
  return fixLeaders({ ...d, slots, roles });
}

export function removeAt(d: XIDraft, index: number): XIDraft {
  const slots = [...d.slots];
  const roles = [...d.roles];
  slots[index] = null;
  roles[index] = null;
  return fixLeaders({ ...d, slots, roles });
}

/** Move a player to another position; whoever is there takes the old position. */
export function moveTo(d: XIDraft, from: number, to: number): XIDraft {
  if (from === to) return d;
  const slots = [...d.slots];
  const roles = [...d.roles];
  [slots[from], slots[to]] = [slots[to], slots[from]];
  [roles[from], roles[to]] = [roles[to], roles[from]];
  return { ...d, slots, roles };
}

export function setRole(d: XIDraft, index: number, role: XiRole | null): XIDraft {
  const roles = [...d.roles];
  roles[index] = role;
  return { ...d, roles };
}

/** Toggle captain or vice-captain; a player cannot hold both, so taking one clears the other. */
export function toggleLeader(d: XIDraft, id: string, k: Leader): XIDraft {
  if (!d.slots.includes(id)) return d;
  if (k === 'C') return { ...d, captain: d.captain === id ? null : id, viceCaptain: d.viceCaptain === id ? null : d.viceCaptain };
  return { ...d, viceCaptain: d.viceCaptain === id ? null : id, captain: d.captain === id ? null : d.captain };
}

/** First empty position, or null when all 11 are filled. */
export const firstEmpty = (d: XIDraft): number | null => {
  const i = d.slots.indexOf(null);
  return i < 0 ? null : i;
};

export const pickedCount = (d: XIDraft): number => d.slots.filter((x) => x !== null).length;

/** What is sent to the server: the filled positions in order (empty ones close up), with their roles. */
export function toMessage(d: XIDraft): SetPlayingXIMessage {
  const filled = d.slots.flatMap((id, i) => (id === null ? [] : [{ id, role: d.roles[i] ?? null }]));
  return {
    type: 'set_playing_xi',
    playerIds: filled.map((x) => x.id),
    captainId: d.captain,
    viceCaptainId: d.viceCaptain,
    roles: filled.map((x) => x.role),
  };
}

/** True when saving the draft would change nothing on the server. */
export function sameAsSaved(d: XIDraft, view: Pick<FranchiseView, 'playingXI' | 'xiRoles' | 'captain' | 'viceCaptain'> | undefined): boolean {
  const m = toMessage(d);
  const ids = view?.playingXI ?? [];
  const roles = view?.xiRoles ?? [];
  return m.playerIds.length === ids.length
    && m.playerIds.every((id, i) => id === ids[i] && (m.roles![i] ?? null) === (roles[i] ?? null))
    && m.captainId === (view?.captain ?? null)
    && m.viceCaptainId === (view?.viceCaptain ?? null);
}
