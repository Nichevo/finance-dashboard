import { useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import type { Fmt } from '../format';
import { change } from '../format';
import type { Txn } from '../model/merchants';
import type { NeedsWantsYear, TrendLine, YearInfo } from '../model/spending';
import { categoryTrends, columnTrends, merchantTrends, needsWantsByYear, yearInfo } from '../model/spending';

type Range = '5' | '10' | 'all';

/** Spending over the years: needs and wants, then a drill-down to columns and merchants. */
export function Trends({ ledger, txns, fmt }: { ledger: Ledger; txns: Txn[]; fmt: Fmt }) {
  const [range, setRange] = useState<Range>('10');
  const [forecast, setForecast] = useState(false);
  const all = useMemo(() => yearInfo(ledger), [ledger]);
  const years = useMemo(() => {
    const ys = all.filter((y) => forecast || y.kind !== 'forecast');
    return range === 'all' ? ys : ys.slice(-Number(range));
  }, [all, range, forecast]);
  const nw = useMemo(() => needsWantsByYear(ledger), [ledger]);

  if (!all.length) return <section className="card"><p className="muted">No year rows found in the sheet yet.</p></section>;
  const shown = nw.filter((y) => years.some((x) => x.year === y.year));

  return (
    <>
      <div className="controls-row">
        <div className="select">
          <span>Years</span>
          <div className="segmented" role="group" aria-label="Years to show">
            <button aria-pressed={range === '5'} onClick={() => setRange('5')}>Last 5</button>
            <button aria-pressed={range === '10'} onClick={() => setRange('10')}>Last 10</button>
            <button aria-pressed={range === 'all'} onClick={() => setRange('all')}>All</button>
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={forecast} onChange={(e) => setForecast(e.target.checked)} />
          Include forecast years
        </label>
      </div>
      <NeedsWants rows={shown} fmt={fmt} />
      <Drill ledger={ledger} txns={txns} years={years} fmt={fmt} />
    </>
  );
}

const mark = (y: YearInfo) => `${y.year}${y.kind === 'mixed' ? '*' : y.kind === 'forecast' ? ' f' : ''}`;

function NeedsWants({ rows, fmt }: { rows: NeedsWantsYear[]; fmt: Fmt }) {
  if (!rows.length) return null;
  const last = rows[rows.length - 1];
  const first = rows[0];
  const share = (y: NeedsWantsYear) => (y.total ? y.needs / y.total : 0);
  return (
    <section className="card">
      <h2>Needs and wants</h2>
      <p className="lead">
        In {last.year} needs were <strong>{fmt.pct(share(last))}</strong> of spending
        {rows.length > 1 && <> (in {first.year} they were {fmt.pct(share(first))})</>}, and wants came to <strong>{fmt.money(last.wants)}</strong>.
      </p>
      <Bars rows={rows} fmt={fmt} />
      <div className="legend">
        <span><i style={{ background: 'var(--need)' }} />Needs</span>
        <span><i style={{ background: 'var(--want)' }} />Wants</span>
        <span><i style={{ background: 'var(--mixed)' }} />Not grouped</span>
      </div>
      <div className="ytable" style={{ gridTemplateColumns: 'minmax(0,1fr) repeat(4, auto)' }} role="table">
        <div className="mrow mhead" role="row">
          <span role="columnheader">Year</span>
          <span role="columnheader" className="num">Needs</span>
          <span role="columnheader" className="num">Wants</span>
          <span role="columnheader" className="num">Not grouped</span>
          <span role="columnheader" className="num">Needs share</span>
        </div>
        {[...rows].reverse().map((y) => (
          <div className="mrow" role="row" key={y.year}>
            <span role="cell">{mark(y)}</span>
            <span role="cell" className="num">{fmt.money(y.needs)}</span>
            <span role="cell" className="num">{fmt.money(y.wants)}</span>
            <span role="cell" className="num muted">{fmt.money(y.other)}</span>
            <span role="cell" className="num">{fmt.pct(share(y))}</span>
          </div>
        ))}
      </div>
      <p className="muted small">* has forecast months from the sheet. "Not grouped" is spending the sheet doesn't put in a needs or wants bucket.</p>
    </section>
  );
}

function Bars({ rows, fmt }: { rows: NeedsWantsYear[]; fmt: Fmt }) {
  const W = 420, H = 200, padL = 44, padB = 24, padT = 8;
  const max = Math.max(1, ...rows.map((r) => Math.max(0, r.needs) + Math.max(0, r.wants) + Math.max(0, r.other)));
  const step = (W - padL) / rows.length;
  const bw = Math.min(48, step * 0.7);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, 0.5, 1].map((f) => f * max);
  return (
    <svg className="bars" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Needs, wants and other spending per year">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} x2={W} y1={y(t)} y2={y(t)} style={{ stroke: 'var(--grid)' }} />
          <text x={padL - 6} y={y(t) + 4} textAnchor="end" className="axis">{fmt.short(t)}</text>
        </g>
      ))}
      {rows.map((r, i) => {
        const x = padL + step * i + (step - bw) / 2;
        let base = 0;
        const seg = (v: number, colour: string, key: string) => {
          const h = Math.max(0, v);
          const el = <rect key={key} x={x} width={bw} y={y(base + h)} height={y(base) - y(base + h)} style={{ fill: colour, opacity: r.kind === 'actual' ? 1 : 0.55 }} />;
          base += h;
          return el;
        };
        return (
          <g key={r.year}>
            <title>{`${r.year}: needs ${fmt.money(r.needs)}, wants ${fmt.money(r.wants)}, not grouped ${fmt.money(r.other)}`}</title>
            {seg(r.needs, 'var(--need)', 'n')}
            {seg(r.wants, 'var(--want)', 'w')}
            {seg(r.other, 'var(--mixed)', 'o')}
            <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="axis">{mark(r)}</text>
          </g>
        );
      })}
    </svg>
  );
}

interface Crumb { id: string; label: string }

function Drill({ ledger, txns, years, fmt }: { ledger: Ledger; txns: Txn[]; years: YearInfo[]; fmt: Fmt }) {
  const cfg = ledger.data.config;
  const [path, setPath] = useState<Crumb[]>([]);
  const at = path[path.length - 1];
  const lines: TrendLine[] = useMemo(() => {
    if (!at) return categoryTrends(ledger);
    if (at.id.startsWith('cat:')) return columnTrends(ledger, at.id.slice(4));
    return merchantTrends(txns, at.id.slice(4)).map((l) => ({ ...l, id: '' }));
  }, [at, ledger, txns]);
  const cols = years.slice(-8);
  const latest = cols[cols.length - 1]?.year;
  const sorted = [...lines]
    .filter((l) => cols.some((y) => Math.abs(l.byYear[y.year] ?? 0) >= 0.5))
    .sort((a, b) => (at?.id.startsWith('col:') ? 0 : (b.byYear[latest] ?? 0) - (a.byYear[latest] ?? 0)));
  const total: TrendLine = { id: '', label: at ? `All ${at.label.toLowerCase()}` : 'All spending', byYear: {} };
  for (const y of cols) total.byYear[y.year] = at ? lines.reduce((s, l) => s + (l.byYear[y.year] ?? 0), 0) : ledger.num('expenses_total', ledger.yearRow(y.year)!.row);
  const mapped = at?.id.startsWith('col:') && cfg.bankCategories.some((b) => b.column === at.id.slice(4));

  return (
    <section className="card">
      <h2>Over the years</h2>
      <nav className="crumbs" aria-label="Drill-down">
        <button className="link-btn" disabled={!at} onClick={() => setPath([])}>All spending</button>
        {path.map((c, i) => (
          <span key={c.id}> › <button className="link-btn" disabled={i === path.length - 1} onClick={() => setPath(path.slice(0, i + 1))}>{c.label}</button></span>
        ))}
      </nav>
      <p className="muted small">
        {!at ? 'Tap a category to see its columns.' : at.id.startsWith('cat:') ? 'Tap a column to see its merchants.' : mapped ? `Merchants from the bank tables, so only the years those cover${ledger.lastActual && ledger.lastActual.month < 12 ? ` (${ledger.lastActual.year} runs to month ${ledger.lastActual.month})` : ''}.` : 'This column has no bank categories linked, so there are no merchants.'}
      </p>
      <div className="hscroll">
        <div className="ytable" style={{ gridTemplateColumns: `minmax(140px,1fr) repeat(${cols.length}, auto) 56px` }} role="table">
          <div className="mrow mhead" role="row">
            <span role="columnheader">{!at ? 'Category' : at.id.startsWith('cat:') ? 'Column' : 'Merchant'}</span>
            {cols.map((y) => <span key={y.year} role="columnheader" className="num">{mark(y)}</span>)}
            <span role="columnheader" className="num">Last yr</span>
          </div>
          {[...sorted, total].map((l, i) => {
            const n = l.byYear[latest] ?? 0;
            const prev = cols.length > 1 ? l.byYear[cols[cols.length - 2].year] ?? null : null;
            const c = change(n, prev);
            const cls = c == null || Math.abs(c) < 0.005 ? 'neutral' : c > 0 ? 'bad' : 'good';
            return (
              <div className={`mrow${i === sorted.length ? ' bold' : ''}`} role="row" key={l.label + i}>
                <span role="cell" className="mname">
                  {l.id ? <button className="link-btn" onClick={() => setPath([...path, { id: l.id, label: l.label }])}>{l.label}</button> : l.label}
                </span>
                {cols.map((y) => <span key={y.year} role="cell" className="num">{l.byYear[y.year] ? fmt.short(l.byYear[y.year]) : '–'}</span>)}
                <span role="cell" className={`num ${cls}`}>{c == null ? '' : fmt.pct(c, true)}</span>
              </div>
            );
          })}
        </div>
      </div>
      <p className="muted small">"Last yr" compares {latest} with the year before it.</p>
    </section>
  );
}
