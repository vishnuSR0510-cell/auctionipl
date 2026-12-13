import { useNavigate } from 'react-router-dom';
import type { Player } from '../types';
import { players as all } from '../data/players';
import ChartCard from './charts/ChartCard';
import { Bars, Donut, type Datum } from './charts/Charts';
import { ROLE_COLOR, STATUS_COLOR, SERIES, GOLD, SEQ, ALT } from './charts/palette';
import { countBy } from '../lib/stats';
import { priceLabel, ROLE_LABEL, TEAMS } from '../lib/format';
import { auctionSets } from '../lib/sets';

const tbl = (d: Datum[], first = 'Category') => {
  const t = d.reduce((s, x) => s + x.value, 0);
  return { head: [first, 'Players', 'Share'], rows: d.map((x) => [x.name, x.value, `${((x.value / t) * 100).toFixed(1)}%`]) };
};

export function useChartData(list: Player[] = all) {
  const roles: Datum[] = (['BATTER', 'ALL-ROUNDER', 'WICKETKEEPER', 'BOWLER'] as const).map((r) => ({ name: ROLE_LABEL[r], value: list.filter((p) => p.specialism === r).length, color: ROLE_COLOR[ROLE_LABEL[r]], key: r }));
  const countries: Datum[] = countBy(list, (p) => p.country).sort((a, b) => b.count - a.count).map((c) => ({ name: c.key, value: c.count, key: c.key }));
  const status: Datum[] = (['Capped', 'Uncapped', 'Associate'] as const).map((s) => ({ name: s, value: list.filter((p) => p.status === s).length, color: STATUS_COLOR[s], key: s })).filter((d) => d.value > 0);
  const prices: Datum[] = countBy(list, (p) => p.basePriceLakh).sort((a, b) => b.key - a.key).map((c) => ({ name: priceLabel(c.key), value: c.count, key: c.key, color: c.key >= 200 ? GOLD : undefined }));
  const sets: Datum[] = auctionSets.map((s) => ({ name: s.code, value: list.filter((p) => p.setCode === s.code).length, key: s.code, color: s.uncapped ? ALT : SEQ })).filter((d) => d.value > 0);
  const indian: Datum[] = [{ name: 'Indian', value: list.filter((p) => p.country === 'India').length, color: SERIES[1], key: 'India' }, { name: 'Overseas', value: list.filter((p) => p.country !== 'India').length, color: SERIES[0], key: 'overseas' }];
  const paceSpin: Datum[] = [
    { name: 'Fast / pace bowlers', value: list.filter((p) => p.specialism === 'BOWLER' && p.bowlingType === 'Pace').length, color: SERIES[1], key: 'Pace' },
    { name: 'Spin bowlers', value: list.filter((p) => p.specialism === 'BOWLER' && p.bowlingType === 'Spin').length, color: SERIES[6], key: 'Spin' },
  ];
  const batHand: Datum[] = [
    { name: 'Right-hand bat', value: list.filter((p) => p.battingStyle === 'RHB').length, color: SERIES[0], key: 'RHB' },
    { name: 'Left-hand bat', value: list.filter((p) => p.battingStyle === 'LHB').length, color: SERIES[3], key: 'LHB' },
  ];
  const teams: Datum[] = countBy(list, (p) => p.ipl2026Team).sort((a, b) => b.count - a.count).map((c) => ({ name: c.key, value: c.count, key: c.key, color: TEAMS[c.key]?.color }));
  const bowlCats: Datum[] = countBy(list, (p) => p.bowlingCategory).sort((a, b) => b.count - a.count).map((c) => ({ name: c.key, value: c.count, key: c.key }));
  return { roles, countries, status, prices, sets, indian, paceSpin, batHand, teams, bowlCats };
}

/** The five dashboard charts. Clicking a mark jumps to the matching filtered page. */
export default function AnalyticsCharts() {
  const d = useChartData();
  const nav = useNavigate();
  const rolePath: Record<string, string> = { BATTER: '/batters', 'ALL-ROUNDER': '/all-rounders', WICKETKEEPER: '/wicketkeepers', BOWLER: '/bowlers' };
  const statusPath: Record<string, string> = { Capped: '/capped', Uncapped: '/uncapped', Associate: '/associate' };
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
      <ChartCard title="Players by role" subtitle="PDF Specialism · click a slice to open" table={tbl(d.roles, 'Role')}>
        <Donut data={d.roles} onSelect={(x) => nav(rolePath[String(x.key)])} />
      </ChartCard>
      <ChartCard title="Capped vs Uncapped" subtitle="C/U/A column · click to open" table={tbl(d.status, 'Status')}>
        <Donut data={d.status} onSelect={(x) => nav(statusPath[String(x.key)])} />
      </ChartCard>
      <ChartCard title="Players by base price" subtitle="Reserve price · click a bar to open" table={tbl(d.prices, 'Reserve price')}>
        <Bars data={d.prices} onSelect={(x) => nav(`/prices/${x.key}`)} />
      </ChartCard>
      <ChartCard title="Players by country" subtitle="Click a bar to filter All Players" table={tbl(d.countries, 'Country')} className="xl:col-span-1" height={300}>
        <Bars data={d.countries} horizontal onSelect={(x) => nav(`/players?country=${encodeURIComponent(String(x.key))}`)} />
      </ChartCard>
      <ChartCard title="Players by auction set" subtitle="In PDF order · blue = capped sets, violet = uncapped sets" table={tbl(d.sets, 'Set')} className="lg:col-span-2" height={300}>
        <Bars data={d.sets} onSelect={(x) => nav(`/sets/${x.key}`)} />
      </ChartCard>
    </div>
  );
}
