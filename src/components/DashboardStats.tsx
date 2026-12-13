import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Users, Award, CircleDashed, Globe, Swords, Shuffle, Hand, Target, Flag as FlagIcon, Layers } from 'lucide-react';
import { players } from '../data/players';

/** Every number is computed from the dataset at render time — nothing is hard-coded. */
export function computeStats(list = players) {
  const by = (f: (p: (typeof players)[number]) => boolean) => list.filter(f).length;
  return {
    total: list.length,
    capped: by((p) => p.status === 'Capped'),
    uncapped: by((p) => p.status === 'Uncapped'),
    associate: by((p) => p.status === 'Associate'),
    batters: by((p) => p.specialism === 'BATTER'),
    allRounders: by((p) => p.specialism === 'ALL-ROUNDER'),
    keepers: by((p) => p.specialism === 'WICKETKEEPER'),
    bowlers: by((p) => p.specialism === 'BOWLER'),
    countries: new Set(list.map((p) => p.country)).size,
    sets: new Set(list.map((p) => p.setCode)).size,
    indian: by((p) => p.country === 'India'),
  };
}

export default function DashboardStats() {
  const s = computeStats();
  const tiles = [
    { label: 'Registered players', value: s.total, icon: Users, to: '/players', accent: 'bg-blue-600 text-white', big: true },
    { label: 'Capped', value: s.capped, icon: Award, to: '/capped', accent: 'bg-blue-50 text-blue-600' },
    { label: 'Uncapped', value: s.uncapped, icon: CircleDashed, to: '/uncapped', accent: 'bg-slate-100 text-slate-600' },
    { label: 'Associate', value: s.associate, icon: Globe, to: '/associate', accent: 'bg-sky-50 text-sky-600' },
    { label: 'Batters', value: s.batters, icon: Swords, to: '/batters', accent: 'bg-blue-50 text-blue-600' },
    { label: 'All-rounders', value: s.allRounders, icon: Shuffle, to: '/all-rounders', accent: 'bg-sky-50 text-sky-600' },
    { label: 'Wicketkeepers', value: s.keepers, icon: Hand, to: '/wicketkeepers', accent: 'bg-green-50 text-green-600' },
    { label: 'Bowlers', value: s.bowlers, icon: Target, to: '/bowlers', accent: 'bg-amber-50 text-amber-600' },
    { label: 'Countries', value: s.countries, icon: FlagIcon, to: '/analytics', accent: 'bg-blue-50 text-blue-600' },
    { label: 'Auction sets', value: s.sets, icon: Layers, to: '/sets', accent: 'bg-sky-50 text-sky-600' },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {tiles.map((t, i) => (
        <motion.div key={t.label} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.025 }}>
          <Link to={t.to} className="glass group relative block h-full overflow-hidden rounded-xl p-4 transition hover:border-blue-300 hover:shadow-md">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-wider text-slate-500">{t.label}</span>
              <span className={`grid h-8 w-8 place-items-center rounded-lg ${t.accent}`}><t.icon className="h-4 w-4" /></span>
            </div>
            <div className="mt-2 font-display text-4xl font-extrabold tracking-tight text-slate-900">{t.value}</div>
            {t.big && <div className="text-[12px] text-slate-500">{s.indian} Indian · {s.total - s.indian} overseas</div>}
          </Link>
        </motion.div>
      ))}
    </div>
  );
}
