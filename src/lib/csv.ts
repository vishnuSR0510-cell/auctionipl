import type { Player, RetainedPlayer } from '../types';
import { priceLabel } from './format';

const COLS: [string, (p: Player) => string | number | null][] = [
  ['Sr No', (p) => p.sr], ['Set No', (p) => p.setNo], ['Set Code', (p) => p.setCode],
  ['First Name', (p) => p.firstName], ['Surname', (p) => p.surname], ['Full Name', (p) => p.fullName],
  ['Country', (p) => p.country], ['State Association', (p) => p.stateAssociation], ['DOB', (p) => p.dob], ['Age', (p) => p.age],
  ['Specialism', (p) => p.specialism], ['Batting', (p) => p.battingStyle], ['Bowling', (p) => p.bowlingStyle],
  ['Test Caps', (p) => p.testCaps], ['ODI Caps', (p) => p.odiCaps], ['T20I Caps', (p) => p.t20iCaps],
  ['IPL Appearances', (p) => p.iplAppearances], ['IPL 2026 Team', (p) => p.ipl2026Team], ['IPL 2026 Matches', (p) => p.ipl2026Matches],
  ['C/U/A', (p) => p.status], ['Reserve Price (Lakh)', (p) => p.basePriceLakh], ['Reserve Price', (p) => priceLabel(p.basePriceLakh, true)],
];

const esc = (v: string | number | null) => {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCSV(list: Player[]): string {
  return [COLS.map((c) => c[0]).join(','), ...list.map((p) => COLS.map(([, f]) => esc(f(p))).join(','))].join('\n');
}

export function downloadCSV(list: Player[], filename: string) {
  saveCSV(toCSV(list), filename);
}

/** Retained players (2027 retention list) — only the fields the official PDF prints. */
export function downloadRetainedCSV(list: RetainedPlayer[], filename: string) {
  const head = ['Franchise', 'Player', 'Overseas', 'Traded', 'Salary (Lakh)', 'Salary', 'Season'];
  const rows = list.map((p) => [p.franchise, p.name, p.isOverseas ? 'Yes' : 'No', p.isTraded ? 'Yes' : 'No', p.salaryLakh, priceLabel(p.salaryLakh, true), p.season].map(esc).join(','));
  saveCSV([head.join(','), ...rows].join('\n'), filename);
}

function saveCSV(text: string, filename: string) {
  // BOM so Excel reads ₹ correctly
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
