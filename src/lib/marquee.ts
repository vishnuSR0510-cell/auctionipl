import { players } from '../data/players';
import { intlCaps } from './format';
import type { Player } from '../types';

/**
 * "Featured players" — an Auction Hub editorial selection, NOT an official IPL marquee designation.
 * The PDF does not mark any player as marquee. The rule below uses only numbers printed in the PDF:
 *   Tier 1 (Headliners): Capped, ₹2 Cr reserve, and ≥ 50 international caps OR ≥ 25 IPL appearances.
 *   Tier 2 (Proven experience): any other capped player with ≥ 150 international caps OR ≥ 100 IPL appearances.
 */
export const FEATURED_RULES = {
  tier1: { price: 200, minIntl: 50, minIpl: 25 },
  tier2: { minIntl: 150, minIpl: 100 },
};

export type FeaturedTier = 1 | 2;
export interface Featured { player: Player; tier: FeaturedTier; reasons: string[] }

export function featuredTier(p: Player): Featured | null {
  if (p.status !== 'Capped') return null;
  const intl = intlCaps(p);
  const ipl = p.iplAppearances ?? 0;
  const reasons: string[] = [];
  const { tier1, tier2 } = FEATURED_RULES;
  if (p.basePriceLakh >= tier1.price && (intl >= tier1.minIntl || ipl >= tier1.minIpl)) {
    reasons.push('₹2 Cr reserve');
    if (intl >= tier1.minIntl) reasons.push(`${intl} international caps`);
    if (ipl >= tier1.minIpl) reasons.push(`${ipl} IPL appearances`);
    return { player: p, tier: 1, reasons };
  }
  if (intl >= tier2.minIntl || ipl >= tier2.minIpl) {
    if (intl >= tier2.minIntl) reasons.push(`${intl} international caps`);
    if (ipl >= tier2.minIpl) reasons.push(`${ipl} IPL appearances`);
    return { player: p, tier: 2, reasons };
  }
  return null;
}

export const featured: Featured[] = players
  .map(featuredTier)
  .filter((f): f is Featured => f !== null)
  .sort((a, b) => a.tier - b.tier || b.player.basePriceLakh - a.player.basePriceLakh || intlCaps(b.player) - intlCaps(a.player));

export const featuredIds = new Set(featured.map((f) => f.player.id));
export const isFeatured = (p: Player) => featuredIds.has(p.id);
export const tierOf = (p: Player): FeaturedTier | null => featured.find((f) => f.player.id === p.id)?.tier ?? null;
