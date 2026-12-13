import { players } from '../data/players';
import type { Player } from '../types';

/** Description is derived from the set code's prefix; the PDF itself prints only the code. */
const PREFIX: Record<string, string> = {
  BA: 'Batters', AL: 'All-Rounders', WK: 'Wicketkeepers', FA: 'Fast Bowlers', SP: 'Spin Bowlers',
};

export interface AuctionSet {
  code: string;
  setNo: number;
  uncapped: boolean;
  category: string; // e.g. "Uncapped All-Rounders"
  roleKey: string; // BA/AL/WK/FA/SP
  index: number; // the trailing number in the code
  description: string; // e.g. "Uncapped All-Rounders — Set 3"
  players: Player[];
}

function parse(code: string) {
  const m = /^(U?)([A-Z]{2})(\d+)$/.exec(code);
  if (!m) return { uncapped: false, roleKey: code, index: 0, category: code };
  const uncapped = m[1] === 'U';
  return { uncapped, roleKey: m[2], index: Number(m[3]), category: `${uncapped ? 'Uncapped ' : 'Capped '}${PREFIX[m[2]] ?? m[2]}` };
}

/** All sets in original PDF order (by set number, then first appearance). */
export const auctionSets: AuctionSet[] = (() => {
  const map = new Map<string, AuctionSet>();
  for (const p of players) {
    let s = map.get(p.setCode);
    if (!s) {
      const meta = parse(p.setCode);
      s = { code: p.setCode, setNo: p.setNo, ...meta, description: `${meta.category} — Set ${meta.index}`, players: [] };
      map.set(p.setCode, s);
    }
    s.players.push(p);
  }
  return [...map.values()].sort((a, b) => a.setNo - b.setNo);
})();

export const setByCode = (code: string) => auctionSets.find((s) => s.code.toLowerCase() === code.toLowerCase());
