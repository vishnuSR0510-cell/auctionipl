import { useState, type ReactNode } from 'react';
import { Table2, BarChart3 } from 'lucide-react';

/** Card wrapper with an accessible table view toggle for every chart. */
export default function ChartCard({ title, subtitle, children, table, className = '', height = 280 }: {
  title: string; subtitle?: string; children: ReactNode; table: { head: string[]; rows: (string | number)[][] }; className?: string; height?: number;
}) {
  const [showTable, setShowTable] = useState(false);
  return (
    <div className={`glass flex flex-col rounded-xl p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-[16px] font-bold text-slate-900">{title}</h3>
          {subtitle && <p className="text-[12.5px] text-slate-500">{subtitle}</p>}
        </div>
        <button type="button" onClick={() => setShowTable((s) => !s)} className="no-print grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-slate-900" title={showTable ? 'Show chart' : 'Show data table'} aria-label={showTable ? 'Show chart' : 'Show data table'}>
          {showTable ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
        </button>
      </div>
      {showTable ? (
        <div className="overflow-auto" style={{ maxHeight: height }}>
          <table className="w-full text-[13px]">
            <thead><tr className="text-left text-[11px] uppercase tracking-wider text-slate-500">{table.head.map((h) => <th key={h} className="py-1.5 pr-3">{h}</th>)}</tr></thead>
            <tbody>{table.rows.map((r, i) => <tr key={i} className="border-t border-slate-200 text-slate-700">{r.map((c, j) => <td key={j} className="py-1.5 pr-3">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div style={{ height }} className="w-full">{children}</div>
      )}
    </div>
  );
}
