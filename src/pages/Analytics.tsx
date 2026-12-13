import { useNavigate } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { PageHeader } from '../components/Layout';
import ChartCard from '../components/charts/ChartCard';
import { Bars, Donut, type Datum } from '../components/charts/Charts';
import { ALT, SEQ } from '../components/charts/palette';
import { useChartData } from '../components/AnalyticsCharts';
import { players } from '../data/players';
import { auctionSets } from '../lib/sets';
import { countBy } from '../lib/stats';
import { priceLabel, TEAMS } from '../lib/format';

const tbl = (d: Datum[], first: string) => ({ head: [first, 'Players'], rows: d.map((x) => [x.name, x.value]) });

export default function Analytics() {
  const d = useChartData();
  const nav = useNavigate();
  const overseas = countBy(players.filter((p) => p.country !== 'India'), (p) => p.country).sort((a, b) => b.count - a.count).map((c) => ({ name: c.key, value: c.count, key: c.key }));
  const states = countBy(players, (p) => p.stateAssociation).sort((a, b) => b.count - a.count).map((c) => ({ name: c.key, value: c.count, key: c.key }));
  const ages = countBy(players, (p) => (p.age <= 20 ? '≤20' : p.age <= 24 ? '21–24' : p.age <= 28 ? '25–28' : p.age <= 32 ? '29–32' : p.age <= 35 ? '33–35' : '36+'));
  const ageOrder = ['≤20', '21–24', '25–28', '29–32', '33–35', '36+'];
  const ageData = ageOrder.map((k) => ({ name: k, value: ages.find((a) => a.key === k)?.count ?? 0 }));
  const setAvg = auctionSets.map((s) => ({ name: s.code, value: Math.round(s.players.reduce((a, p) => a + p.basePriceLakh, 0) / s.players.length), key: s.code, color: s.uncapped ? ALT : SEQ }));
  const teamRows = d.teams.map((t) => [`${t.name} — ${TEAMS[String(t.key)]?.name ?? ''}`, t.value]);
  return (
    <div>
      <PageHeader kicker="Overview" title="Cricket Analytics" icon={<BarChart3 className="h-8 w-8 text-blue-600" />} subtitle="Every chart is computed live from the 282-player dataset. Click marks to drill into the matching players; use the table icon for exact numbers." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <ChartCard title="Indian vs overseas" table={tbl(d.indian, 'Group')}>
          <Donut data={d.indian} onSelect={(x) => nav(x.key === 'India' ? '/players?country=India' : '/players')} />
        </ChartCard>
        <ChartCard title="Fast bowlers vs spin bowlers" subtitle="Specialism BOWLER, split by PDF bowling style" table={tbl(d.paceSpin, 'Type')}>
          <Donut data={d.paceSpin} centerLabel="bowlers" onSelect={(x) => nav(x.key === 'Pace' ? '/fast-bowlers' : '/spin-bowlers')} />
        </ChartCard>
        <ChartCard title="Left- vs right-handed batters" subtitle="Batting style of all 282 players" table={tbl(d.batHand, 'Batting')}>
          <Donut data={d.batHand} />
        </ChartCard>
        <ChartCard title="Role-wise distribution" table={tbl(d.roles, 'Role')}>
          <Bars data={d.roles} />
        </ChartCard>
        <ChartCard title="Capped vs uncapped" table={tbl(d.status, 'Status')}>
          <Bars data={d.status} />
        </ChartCard>
        <ChartCard title="Age profile" subtitle="Ages as printed in the PDF" table={tbl(ageData, 'Age band')}>
          <Bars data={ageData} />
        </ChartCard>
        <ChartCard title="Overseas players by country" table={tbl(overseas, 'Country')} height={300}>
          <Bars data={overseas} horizontal onSelect={(x) => nav(`/players?country=${encodeURIComponent(String(x.key))}`)} />
        </ChartCard>
        <ChartCard title="IPL 2026 team of listed players" subtitle={`${players.filter((p) => p.ipl2026Team).length} players have a 2026 team in the PDF`} table={{ head: ['Team', 'Players'], rows: teamRows }} height={300}>
          <Bars data={d.teams} horizontal labelWidth={48} onSelect={(x) => nav(`/players?team=${x.key}`)} />
        </ChartCard>
        <ChartCard title="Bowling style categories" subtitle="All players with a bowling style listed" table={tbl(d.bowlCats, 'Style')} height={300}>
          <Bars data={d.bowlCats} horizontal labelWidth={128} />
        </ChartCard>
        <ChartCard title="Indian players by state association" table={tbl(states, 'Association')} className="lg:col-span-2 xl:col-span-3" height={300}>
          <Bars data={states} onSelect={(x) => nav(`/players?state=${x.key}`)} />
        </ChartCard>
        <ChartCard title="Average reserve price by set" subtitle="In Lakh · blue = capped sets, violet = uncapped" table={{ head: ['Set', 'Average reserve'], rows: setAvg.map((s) => [s.name, priceLabel(s.value)]) }} className="lg:col-span-2 xl:col-span-3" height={300}>
          <Bars data={setAvg} unit="Lakh avg." onSelect={(x) => nav(`/sets/${x.key}`)} />
        </ChartCard>
      </div>
      <p className="mt-4 text-[12px] text-slate-500">“Previous IPL team” distribution uses the only team field in the PDF — the IPL 2026 team. Earlier franchises are not in the source and are not inferred.</p>
    </div>
  );
}
