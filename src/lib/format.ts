import type { Player } from '../types';

/** Reserve price label from lakhs: 200 -> "₹2 Cr", 75 -> "₹75 L". */
export function priceLabel(lakh: number, long = false): string {
  if (lakh >= 100) {
    const cr = lakh / 100;
    return `₹${Number.isInteger(cr) ? cr : cr.toFixed(2).replace(/0$/, '')} ${long ? 'Crore' : 'Cr'}`;
  }
  return `₹${lakh} ${long ? 'Lakh' : 'L'}`;
}
export const priceCrore = (lakh: number) => `₹${(lakh / 100).toFixed(2)} Cr`;

/** ISO date -> "4 Dec 2026". */
export function dateLabel(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
}

export const ROLE_LABEL: Record<Player['specialism'], string> = {
  BATTER: 'Batter',
  'ALL-ROUNDER': 'All-Rounder',
  WICKETKEEPER: 'Wicketkeeper',
  BOWLER: 'Bowler',
};

/** Human-readable role, e.g. "Bowler · Pace" for bowlers. */
export function roleLabel(p: Player): string {
  if (p.specialism === 'BOWLER' && p.bowlingType) return `${p.bowlingType === 'Pace' ? 'Fast' : 'Spin'} Bowler`;
  return ROLE_LABEL[p.specialism];
}

/** Title-case the PDF bowling text: "RIGHT ARM Off Spin" -> "Right-arm Off Spin". */
export function bowlingLabel(s: string | null): string {
  if (!s) return 'Not listed';
  return s.replace(/^RIGHT ARM/, 'Right-arm').replace(/^LEFT ARM/, 'Left-arm');
}
export const battingLabel = (b: Player['battingStyle']) => (b === 'LHB' ? 'Left-hand bat' : 'Right-hand bat');

export const dash = (v: number | string | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));

export function initials(p: Player): string {
  const parts = p.fullName.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const intlCaps = (p: Player) => (p.testCaps ?? 0) + (p.odiCaps ?? 0) + (p.t20iCaps ?? 0);
export const hasAnyIntl = (p: Player) => p.testCaps !== null || p.odiCaps !== null || p.t20iCaps !== null;

export const TEAMS: Record<string, { name: string; color: string; text: string }> = {
  CSK: { name: 'Chennai Super Kings', color: '#f9cd05', text: '#1b1b1b' },
  MI: { name: 'Mumbai Indians', color: '#045093', text: '#ffffff' },
  RCB: { name: 'Royal Challengers Bengaluru', color: '#d11d26', text: '#ffffff' },
  KKR: { name: 'Kolkata Knight Riders', color: '#3a225d', text: '#f2c65c' },
  DC: { name: 'Delhi Capitals', color: '#17449b', text: '#ffffff' },
  SRH: { name: 'Sunrisers Hyderabad', color: '#f26522', text: '#ffffff' },
  RR: { name: 'Rajasthan Royals', color: '#ea1a85', text: '#ffffff' },
  PBKS: { name: 'Punjab Kings', color: '#dd1f2d', text: '#ffffff' },
  GT: { name: 'Gujarat Titans', color: '#1b2133', text: '#d4af6a' },
  LSG: { name: 'Lucknow Super Giants', color: '#2ab0e5', text: '#0b1a33' },
};

export const STATE_ASSOC: Record<string, string> = {
  ACA: 'Andhra Cricket Association', BCA: 'Baroda Cricket Association', BICA: 'Bihar Cricket Association',
  CAB: 'Cricket Association of Bengal', CAM: 'Cricket Association of Mizoram', CAP: 'Cricket Association of Pondicherry',
  CAU: 'Cricket Association of Uttarakhand', CSCSCA: 'Chhattisgarh State Cricket Sangh', DDCA: 'Delhi & District Cricket Association',
  GCA: 'Goa Cricket Association', GUCA: 'Gujarat Cricket Association', HCA: 'Haryana Cricket Association',
  HPCA: 'Himachal Pradesh Cricket Association', HYCA: 'Hyderabad Cricket Association', JKCA: 'Jammu & Kashmir Cricket Association',
  JSCA: 'Jharkhand State Cricket Association', KCA: 'Kerala Cricket Association', KSCA: 'Karnataka State Cricket Association',
  MACA: 'Maharashtra Cricket Association', MCA: 'Mumbai Cricket Association', MPCA: 'Madhya Pradesh Cricket Association',
  OCA: 'Odisha Cricket Association', PCA: 'Punjab Cricket Association', RCA: 'Rajasthan Cricket Association',
  RSPB: 'Railways Sports Promotion Board', SCA: 'Saurashtra Cricket Association', TNCA: 'Tamil Nadu Cricket Association',
  UPCA: 'Uttar Pradesh Cricket Association', UTCA: 'Tripura Cricket Association', VCA: 'Vidarbha Cricket Association',
};
