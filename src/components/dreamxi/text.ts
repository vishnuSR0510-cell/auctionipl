import { priceLabel, roleLabel } from '../../lib/format';
import type { PoolPlayer } from '../../lib/dreamXi';

export const roleText = (p: PoolPlayer) => (p.auction ? roleLabel(p.auction) : 'Role not in retention list');
export const priceText = (p: PoolPlayer) =>
  p.basePriceLakh !== null ? `Base ${priceLabel(p.basePriceLakh)}` : p.salaryLakh !== null ? `Retained at ${priceLabel(p.salaryLakh)}` : '';
export const dateTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
