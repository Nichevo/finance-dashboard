import { useMemo } from 'react';
import type { Financials } from '../model/company';
import type { CompanyFigure, FigureSeries, FigureSplit, MarginYear } from '../model/companyFigures';
import { changeFrom, figureTables, margins } from '../model/companyFigures';
import { LineChart } from './LineChart';
import { Tile } from './investUi';
import { YearTable } from './YearTable';

const pct = (x: number | null | undefined, dp = 1) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(dp)}%`);
const pts = (x: number | null) => (x == null || !Number.isFinite(x) ? undefined : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} pts on the year before`);
const signed = (x: number | null) => (x == null || !Number.isFinite(x) ? '' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(0)}%`);

/** A figure with its unit: "164,000 people", "$12.3bn", "45%". */
export function showValue(v: number, unit: string): string {
  const u = unit.trim();
  if (/^%$|percent/i.test(u)) return `${v.toFixed(Math.abs(v) < 10 ? 1 : 0)}%`;
  const a = Math.abs(v);
  const n = a >= 1e9 ? `${(v / 1e9).toFixed(1)}bn` : a >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : a >= 1000 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 100) / 100);
  return u ? `${n} ${u}` : n;
}

type Col = { key: keyof MarginYear; label: string; fmt: (m: MarginYear) => string };
const COLS: Col[] = [
  { key: 'gross', label: 'Gross margin', fmt: (m) => pct(m.gross) },
  { key: 'operating', label: 'Operating margin', fmt: (m) => pct(m.operating) },
  { key: 'net', label: 'Net margin', fmt: (m) => pct(m.net) },
  { key: 'costOfSales', label: 'Cost of sales', fmt: (m) => pct(m.costOfSales) },
  { key: 'rnd', label: 'R&D', fmt: (m) => pct(m.rnd) },
  { key: 'sga', label: 'Selling and admin', fmt: (m) => pct(m.sga) },
  { key: 'sbc', label: 'Share-based pay', fmt: (m) => pct(m.sbc) },
  { key: 'stockDays', label: 'Stock on hand', fmt: (m) => (m.stockDays == null ? '–' : `${Math.round(m.stockDays)} days`) },
  { key: 'sharesChange', label: 'Share count', fmt: (m) => (m.sharesChange == null ? '–' : signed(m.sharesChange)) },
];

/** Margins over time, and what costs take out of each dollar of revenue, from the yearly figures. */
export function MarginsAndCosts({ fin }: { fin: Financials }) {
  const ms = useMemo(() => margins(fin).filter((m) => m.operating != null || m.net != null || m.gross != null), [fin]);
  if (!ms.length) return null;
  const last = ms[ms.length - 1], prev = ms.length > 1 ? ms[ms.length - 2] : null;
  const diff = (k: keyof MarginYear) => (prev && last[k] != null && prev[k] != null ? (last[k] as number) - (prev[k] as number) : null);
  const cols = COLS.filter((c) => ms.some((m) => m[c.key] != null));
  const lines = [
    { key: 'gross', label: 'Gross margin', values: ms.map((m) => (m.gross ?? NaN) * 100), colour: 'var(--accent)', bold: true },
    { key: 'op', label: 'Operating margin', values: ms.map((m) => (m.operating ?? NaN) * 100), colour: 'var(--need)' },
    { key: 'net', label: 'Net margin', values: ms.map((m) => (m.net ?? NaN) * 100), colour: 'var(--want)' },
    { key: 'fcf', label: 'Free cash flow margin', values: ms.map((m) => (m.fcf ?? NaN) * 100), colour: 'var(--muted)', dashed: true },
  ].filter((l) => l.values.some(Number.isFinite));
  return (
    <>
      <h3>Margins and costs</h3>
      <div className="tiles">
        {last.gross != null && <Tile label={`Gross margin ${last.year}`} value={pct(last.gross)} sub={pts(diff('gross'))} tone={(diff('gross') ?? 0) < 0 ? 'bad' : undefined} />}
        {last.operating != null && <Tile label="Operating margin" value={pct(last.operating)} sub={pts(diff('operating'))} tone={(diff('operating') ?? 0) < 0 ? 'bad' : undefined} />}
        {last.costOfSales != null && <Tile label="Cost of sales" value={pct(last.costOfSales)} sub="of revenue" />}
        {last.sbc != null && <Tile label="Share-based pay" value={pct(last.sbc)} sub="of revenue, paid to staff in shares" />}
      </div>
      {ms.length > 1 && (
        <LineChart
          dates={ms.map((m) => String(m.year))}
          lines={lines}
          fmtY={(n) => `${Math.round(n)}%`}
          zero={0}
          height={200}
          xEvery={2}
          label="Margins over time"
        />
      )}
      <YearTable
        label="Margins and costs by year"
        cols={ms.map((m) => String(m.year))}
        rows={cols.map((c) => c.key === 'stockDays'
          ? { label: c.label, values: ms.map((m) => m.stockDays), fmt: (n: number) => `${Math.round(n)} days`, change: 'pct' as const, good: 'down' as const }
          : c.key === 'sharesChange'
            ? { label: 'Share count change', values: ms.map((m) => m.sharesChange), fmt: (n: number) => signed(n) }
            : { label: c.label, values: ms.map((m) => m[c.key] as number | null), fmt: (n: number) => pct(n), change: 'pts' as const, good: c.key === 'costOfSales' ? 'down' as const : ['gross', 'operating', 'net'].includes(c.key) ? 'up' as const : 'none' as const })}
      />
      <p className="muted small">
        Margins are profit as a share of revenue. Costs are shown as a share of revenue. Stock on hand is inventory in days of cost of sales.
        The share count is the average number of shares: it goes up when the company issues shares and down with buybacks.
        Blank where the report doesn't give the figure.
      </p>
    </>
  );
}

/** Staff numbers, revenue by market or segment, and other figures from the Company figures tab. */
export function ReportFigures({ figures }: { figures: CompanyFigure[] }) {
  const { series, splits } = useMemo(() => figureTables(figures), [figures]);
  if (!series.length && !splits.length) return null;
  const by = [...new Set(figures.map((f) => f.by).filter(Boolean))];
  return (
    <>
      <h3>More from the annual reports</h3>
      {series.length > 0 && <SeriesTable series={series} />}
      {splits.map((s) => <Split key={s.metric} s={s} />)}
      <p className="muted small">
        From the <code>Company figures</code> tab{by.length ? `, written by ${by.join(', ')}` : ''}. Check the source links before relying on them.
      </p>
    </>
  );
}

/** Short axis labels: 2.2k, 1.3bn, 45%. */
function axis(v: number, unit: string): string {
  if (/^%$|percent/i.test(unit.trim())) return `${Math.round(v)}%`;
  const a = Math.abs(v);
  return a >= 1e9 ? `${(v / 1e9).toFixed(1)}bn` : a >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : a >= 1e3 ? `${(v / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k` : String(Math.round(v * 10) / 10);
}

function SeriesTable({ series }: { series: FigureSeries[] }) {
  return (
    <>
      {series.map((s) => {
        const last = s.points[s.points.length - 1], prev = s.points.length > 1 ? s.points[s.points.length - 2] : undefined;
        const ch = changeFrom(last.value, prev?.value);
        return (
          <div key={s.metric} className="notes-section">
            <h4>{s.metric} <span className="muted small">{last.period}: {showValue(last.value, s.unit)}{ch != null ? `, ${signed(ch)} on ${prev!.period}` : ''}</span></h4>
            {s.points.length >= 3 ? (
              <LineChart
                dates={s.points.map((p) => p.period)}
                lines={[{ key: 'v', label: s.metric, values: s.points.map((p) => p.value), colour: 'var(--accent)', bold: true }]}
                fmtY={(n) => axis(n, s.unit)}
                xFormat={(d) => d}
                xEvery={1}
                height={150}
                label={s.metric}
              />
            ) : s.points.length === 2 && <p className="muted small">{s.points.map((p) => `${p.period}: ${showValue(p.value, s.unit)}`).join(' · ')}</p>}
            {last.url && <p className="muted small"><a href={last.url} target="_blank" rel="noreferrer">Source</a></p>}
          </div>
        );
      })}
    </>
  );
}

const COLOURS = ['var(--accent)', 'var(--need)', 'var(--want)', 'var(--good, #2a9d8f)', 'var(--muted)'];

function Split({ s }: { s: FigureSplit }) {
  const latest = s.periods[s.periods.length - 1];
  const prev = s.periods.length > 1 ? s.periods[s.periods.length - 2] : null;
  const max = Math.max(...latest.parts.map((x) => x.value), 0);
  return (
    <>
      <h4>{s.metric} <span className="muted small">{latest.period}</span></h4>
      <ul className="bars-list">
        {latest.parts.map((x, i) => {
          const before = prev?.parts.find((p) => p.group === x.group)?.value;
          const ch = changeFrom(x.value, before);
          return (
            <li key={x.group}>
              <span className="name">{x.group}<small>{latest.total > 0 ? `${pct(x.value / latest.total, 0)} of the total` : ''}{ch != null ? ` · ${signed(ch)} on ${prev!.period}` : ''}</small></span>
              <span className="bar-track"><span className="bar-fill" style={{ left: 0, width: `${max > 0 ? Math.max(0, (x.value / max) * 100) : 0}%`, background: COLOURS[i % COLOURS.length] }} /></span>
              <span>{showValue(x.value, s.unit)}</span>
            </li>
          );
        })}
      </ul>
      {s.periods.length > 1 && (
        <>
          <div className="mix-bars" role="img" aria-label={`${s.metric} by ${s.groups.join(', ')}, each period as shares of its total`}>
            {s.periods.map((p) => (
              <div key={p.period} className="mix-row">
                <span className="muted small">{p.period}</span>
                <span className="mix-track">
                  {s.groups.map((g, i) => {
                    const v = p.parts.find((x) => x.group === g)?.value ?? 0;
                    return p.total > 0 && v > 0 ? <i key={g} title={`${g}: ${pct(v / p.total, 0)}`} style={{ width: `${(v / p.total) * 100}%`, background: COLOURS[i % COLOURS.length] }} /> : null;
                  })}
                </span>
                <span className="small">{showValue(p.total, s.unit)}</span>
              </div>
            ))}
            <div className="mix-key">{s.groups.map((g, i) => <span key={g}><i style={{ background: COLOURS[i % COLOURS.length] }} />{g}</span>)}</div>
          </div>
        </>
      )}
      {s.periods.length > 1 && (
        <div className="hscroll">
          <table className="grid-table fin">
            <thead><tr><th>Share of total</th>{s.periods.map((p) => <th key={p.period}>{p.period}</th>)}</tr></thead>
            <tbody>
              {s.groups.map((g) => (
                <tr key={g}>
                  <th>{g}</th>
                  {s.periods.map((p) => {
                    const v = p.parts.find((x) => x.group === g)?.value;
                    return <td key={p.period}>{v != null && p.total > 0 ? pct(v / p.total, 0) : '–'}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {latest.url && <p className="muted small"><a href={latest.url} target="_blank" rel="noreferrer">Source</a></p>}
    </>
  );
}
