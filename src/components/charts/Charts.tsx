import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, LabelList } from 'recharts';
import { AXIS, CARD, GRID, LABEL, SEQ, SERIES, TOOLTIP_STYLE } from './palette';

export interface Datum { name: string; value: number; color?: string; key?: string | number }

const tooltipStyle = TOOLTIP_STYLE;
const pct = (v: number, total: number) => (total ? `${((v / total) * 100).toFixed(1)}%` : '0%');

export function Donut({ data, onSelect, centerLabel }: { data: Datum[]; onSelect?: (d: Datum) => void; centerLabel?: string }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  return (
    <div className="flex h-full flex-col sm:flex-row sm:items-center">
      <div className="relative h-full min-h-[180px] flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="60%" outerRadius="88%" paddingAngle={1.5} stroke={CARD} strokeWidth={2}
              onClick={(d) => onSelect?.(d as unknown as Datum)} style={{ cursor: onSelect ? 'pointer' : 'default' }} isAnimationActive={false}>
              {data.map((d, i) => <Cell key={d.name} fill={d.color ?? SERIES[i % SERIES.length]} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: '#0F172A' }} formatter={(v) => [`${v} players (${pct(Number(v), total)})`, '']} separator="" />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="text-center"><div className="font-display text-3xl font-extrabold text-slate-900">{total}</div><div className="text-[11px] uppercase tracking-wider text-slate-500">{centerLabel ?? 'players'}</div></div>
        </div>
      </div>
      <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:mt-0 sm:w-44 sm:grid-cols-1">
        {data.map((d, i) => (
          <li key={d.name}>
            <button type="button" disabled={!onSelect} onClick={() => onSelect?.(d)} className="flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left text-[13px] text-slate-700 enabled:hover:bg-slate-50">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: d.color ?? SERIES[i % SERIES.length] }} />
              <span className="flex-1 truncate">{d.name}</span><span className="font-semibold text-slate-900">{d.value}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Bars({ data, onSelect, horizontal = false, color = SEQ, unit = 'players', labelWidth = 92 }: {
  data: Datum[]; onSelect?: (d: Datum) => void; horizontal?: boolean; color?: string; unit?: string; labelWidth?: number;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const common = { onClick: (d: unknown) => { const p = (d as { payload?: Datum })?.payload; if (p && onSelect) onSelect(p); }, style: { cursor: onSelect ? 'pointer' : 'default' } };
  return (
    <ResponsiveContainer width="100%" height="100%">
      {horizontal ? (
        <BarChart data={data} layout="vertical" margin={{ left: 4, right: 36, top: 4, bottom: 4 }} barCategoryGap={4}>
          <CartesianGrid horizontal={false} stroke={GRID} />
          <XAxis type="number" allowDecimals={false} tick={{ fill: AXIS, fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="name" width={labelWidth} tick={{ fill: LABEL, fontSize: 12.5 }} axisLine={false} tickLine={false} interval={0} />
          <Tooltip cursor={{ fill: 'rgba(37,99,235,0.06)' }} contentStyle={tooltipStyle} itemStyle={{ color: '#0F172A' }} formatter={(v) => [`${v} ${unit} (${pct(Number(v), total)})`, '']} separator="" />
          <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={22} isAnimationActive={false} {...common}>
            {data.map((d) => <Cell key={d.name} fill={d.color ?? color} />)}
            <LabelList dataKey="value" position="right" fill={LABEL} fontSize={12} />
          </Bar>
        </BarChart>
      ) : (
        <BarChart data={data} margin={{ left: -18, right: 8, top: 18, bottom: 4 }} barCategoryGap="18%">
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="name" tick={{ fill: AXIS, fontSize: 11.5 }} axisLine={false} tickLine={false} interval={0} angle={data.length > 12 ? -55 : data.length > 6 ? -35 : 0} textAnchor={data.length > 6 ? 'end' : 'middle'} height={data.length > 12 ? 52 : data.length > 6 ? 46 : 26} />
          <YAxis allowDecimals={false} tick={{ fill: AXIS, fontSize: 12 }} axisLine={false} tickLine={false} />
          <Tooltip cursor={{ fill: 'rgba(37,99,235,0.06)' }} contentStyle={tooltipStyle} itemStyle={{ color: '#0F172A' }} formatter={(v) => [`${v} ${unit} (${pct(Number(v), total)})`, '']} separator="" />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} {...common}>
            {data.map((d) => <Cell key={d.name} fill={d.color ?? color} />)}
            {data.length <= 14 && <LabelList dataKey="value" position="top" fill={LABEL} fontSize={12} />}
          </Bar>
        </BarChart>
      )}
    </ResponsiveContainer>
  );
}
