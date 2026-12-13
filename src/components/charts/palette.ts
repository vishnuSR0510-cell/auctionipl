/**
 * Light-theme chart palette for white (#FFFFFF) chart cards. Blue (#2563EB) and cyan (#0EA5E9) lead;
 * the remaining categorical colours stay clearly distinguishable from each other. Fixed order — never cycled.
 */
export const SERIES = ['#2563EB', '#0EA5E9', '#16A34A', '#D97706', '#DB2777', '#7C3AED', '#0D9488', '#DC2626'];
export const ROLE_COLOR: Record<string, string> = { Batter: '#2563EB', 'All-Rounder': '#0EA5E9', Wicketkeeper: '#16A34A', Bowler: '#D97706' };
export const STATUS_COLOR: Record<string, string> = { Capped: '#2563EB', Uncapped: '#94A3B8', Associate: '#0EA5E9' };
export const SEQ = '#2563EB';
/** Secondary series colour (e.g. uncapped sets, the selected bracket). */
export const ALT = '#0EA5E9';
export const GOLD = '#D97706';
export const AXIS = '#64748B';
export const LABEL = '#334155';
export const GRID = '#E2E8F0';
export const CARD = '#FFFFFF';
export const TOOLTIP_STYLE = {
  background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 10, color: '#0F172A', fontSize: 13,
  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.10)',
};
