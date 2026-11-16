import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ledger } from '../data/ledger';
import type { Fmt } from '../format';
import { change } from '../format';
import type { Txn } from '../model/merchants';
import type { NeedsWantsYear, TrendLine, YearInfo } from '../model/spending';
import { bucketColumnTrends, bucketTrends, categoryTrends, columnTrends, merchantTrends, monthlyTrends, needsWantsByYear, yearInfo } from '../model/spending';
import { LineChart } from './LineChart';
import { CATEGORY_COLOURS } from './Sankey';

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
      <NeedsWants rows={shown} ledger={ledger} fmt={fmt} />
      <Drill ledger={ledger} txns={txns} years={years} fmt={fmt} />
    </>
  );
}

const mark = (y: YearInfo) => `${y.year}${y.kind === 'mixed' ? '*' : y.kind === 'forecast' ? ' f' : ''}`;

/** Colour and dash for a needs/wants bucket code: needs green, wants amber, premium and other blue; one-offs dashed. */
function bucketStyle(code: string): { colour: string; dashed: boolean } {
  const c = code.toLowerCase();
  const colour = c.startsWith('n') ? 'var(--need)' : /^w[px]/.test(c) ? 'var(--mixed)' : c.startsWith('w') ? 'var(--want)' : 'var(--muted)';
  return { colour, dashed: /^.[ox]/.test(c) };
}

function NeedsWants({ rows, ledger, fmt }: { rows: NeedsWantsYear[]; ledger: Ledger; fmt: Fmt }) {
  if (!rows.length) return null;
  const buckets = ledger.data.config.buckets;
  const last = [...rows].reverse().find((y) => y.kind !== 'forecast') ?? rows[rows.length - 1];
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
      {buckets.length > 0 && rows.length > 1 && (
        <>
          <h3>Each part over the years</h3>
          <LineChart
            dates={rows.map((r) => String(r.year))}
            lines={buckets.map((b) => ({ key: b.key, label: b.label, values: rows.map((r) => r.buckets[b.key] ?? NaN), ...bucketStyle(b.group || b.key) }))}
            fmtY={fmt.short}
            xEvery={Math.max(1, Math.ceil(rows.length / 6))}
            label="Needs and wants by part, per year"
          />
          <p className="muted small">Solid lines are continuous spending, dashed are one-offs. Tap a part in "Over the years" below to see its columns and merchants.</p>
        </>
      )}
      <div className="ytable narrow" style={{ gridTemplateColumns: 'minmax(0,1fr) repeat(4, auto)' }} role="table">
        <div className="mrow mhead" role="row">
          <span role="columnheader">Year</span>
          <span role="columnheader" className="num">Needs</span>
          <span role="columnheader" className="num">Wants</span>
          <span role="columnheader" className="num">Not grouped</span>
          <span role="columnheader" className="num">Needs share</span>
        </div>
        {[...rows].reverse().map((y) => (
          <div className="mrow" role="row" key={y.year}>
            <span role="cell" className="nowrap">{mark(y)}</span>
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
  // Drawn at the real pixel width so text stays the same size on every screen.
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(360);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = 220, padL = 48, padR = 14, padB = 22, padT = 8;
  const max = Math.max(1, ...rows.map((r) => Math.max(0, r.needs) + Math.max(0, r.wants) + Math.max(0, r.other))) * 1.05;
  const step = (W - padL - padR) / rows.length;
  const bw = Math.min(40, step * 0.72);
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / max);
  const ticks = [0, 0.5, 1].map((f) => (f * max) / 1.05);
  // Short labels ('05) when space is tight, and only every n-th year when even those don't fit.
  const short = step < 40;
  const every = Math.max(1, Math.ceil((short ? 30 : 40) / step));
  const showLabel = (i: number) => (rows.length - 1 - i) % every === 0;
  const label = (r: NeedsWantsYear) => (short ? `'${String(r.year).slice(2)}` : String(r.year)) + (r.kind === 'mixed' ? '*' : '');
  return (
    <div ref={box} className="bars-box">
      <svg className="bars" width={W} height={H} role="img" aria-label="Needs, wants and other spending per year">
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
              {showLabel(i) && <text x={x + bw / 2} y={H - 6} textAnchor="middle" className="axis">{label(r)}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

interface Crumb { id: string; label: string }

function Drill({ ledger, txns, years, fmt }: { ledger: Ledger; txns: Txn[]; years: YearInfo[]; fmt: Fmt }) {
  const cfg = ledger.data.config;
  const [path, setPath] = useState<Crumb[]>([]);
  const [by, setBy] = useState<'cat' | 'bkt'>('cat');
  const hasBuckets = cfg.buckets.length > 0;
  const at = path[path.length - 1];
  const lines: TrendLine[] = useMemo(() => {
    if (!at) return by === 'bkt' ? bucketTrends(ledger) : categoryTrends(ledger);
    if (at.id.startsWith('cat:')) return columnTrends(ledger, at.id.slice(4));
    if (at.id.startsWith('bkt:')) return bucketColumnTrends(ledger, at.id.slice(4));
    return merchantTrends(txns, at.id.slice(4)).map((l) => ({ ...l, id: '' }));
  }, [at, by, ledger, txns]);
  const rootLabel = by === 'bkt' ? 'Needs and wants' : 'All spending';
  // Skip years with nothing in them (e.g. a forecast year the sheet hasn't filled yet).
  const cols = years.filter((y) => lines.some((l) => Math.abs(l.byYear[y.year] ?? 0) >= 0.5)).slice(-8);
  // "Change" compares the latest year that isn't all forecast with the year before it.
  const latest = ([...cols].reverse().find((y) => y.kind !== 'forecast') ?? cols[cols.length - 1])?.year;
  const yy = (y: number) => `'${String(y).slice(2)}`;
  const sorted = [...lines]
    .filter((l) => cols.some((y) => Math.abs(l.byYear[y.year] ?? 0) >= 0.5))
    .sort((a, b) => (at?.id.startsWith('col:') ? 0 : (b.byYear[latest] ?? 0) - (a.byYear[latest] ?? 0)));
  const total: TrendLine = { id: '', label: at ? `All ${at.label.toLowerCase()}` : by === 'bkt' ? 'All needs and wants' : 'All spending', byYear: {} };
  for (const y of cols) total.byYear[y.year] = at || by === 'bkt' ? lines.reduce((s, l) => s + (l.byYear[y.year] ?? 0), 0) : ledger.num('expenses_total', ledger.yearRow(y.year)!.row);
  const [chart, setChart] = useState<'year' | 'month'>('year');
  const level = at ? at.id : by === 'bkt' ? 'bkt' : '';
  const monthly = useMemo(() => (chart === 'month' ? monthlyTrends(ledger, level, txns) : null), [chart, ledger, level, txns]);
  const mapped = at?.id.startsWith('col:') && cfg.bankCategories.some((b) => b.column === at.id.slice(4));

  return (
    <section className="card">
      <h2>Over the years</h2>
      {hasBuckets && (
        <div className="segmented" role="group" aria-label="Group spending by">
          <button aria-pressed={by === 'cat'} onClick={() => { setBy('cat'); setPath([]); }}>By category</button>
          <button aria-pressed={by === 'bkt'} onClick={() => { setBy('bkt'); setPath([]); }}>By needs and wants</button>
        </div>
      )}
      <nav className="crumbs" aria-label="Drill-down">
        <button className="link-btn" disabled={!at} onClick={() => setPath([])}>{rootLabel}</button>
        {path.map((c, i) => (
          <span key={c.id}> › <button className="link-btn" disabled={i === path.length - 1} onClick={() => setPath(path.slice(0, i + 1))}>{c.label}</button></span>
        ))}
      </nav>
      <p className="muted small">
        {!at ? (by === 'bkt' ? 'Tap a part to see its columns.' : 'Tap a category to see its columns.') : at.id.startsWith('cat:') || at.id.startsWith('bkt:') ? 'Tap a column to see its merchants.' : mapped ? `Merchants from the bank tables, so only the years those cover${ledger.lastActual && ledger.lastActual.month < 12 ? ` (${ledger.lastActual.year} runs to month ${ledger.lastActual.month})` : ''}.` : 'This column has no bank categories linked, so there are no merchants.'}
      </p>
      {sorted.length > 0 && cols.length > 0 && (
        <>
          <div className="segmented" role="group" aria-label="Chart by">
            <button aria-pressed={chart === 'year'} onClick={() => setChart('year')}>Yearly</button>
            <button aria-pressed={chart === 'month'} onClick={() => setChart('month')}>Monthly</button>
          </div>
          <TrendChart
            dates={chart === 'year' ? cols.map((y) => String(y.year)) : monthly?.dates ?? []}
            series={chart === 'year'
              ? sorted.map((l) => ({ label: l.label, values: cols.map((y) => l.byYear[y.year] ?? 0) }))
              : at?.id.startsWith('col:')
                ? monthly?.lines ?? []
                : sorted.map((l) => monthly?.lines.find((m) => m.label === l.label)).filter((x): x is { label: string; values: number[] } => !!x)}
            monthly={chart === 'month'}
            fmt={fmt}
            label={`${at ? at.label : rootLabel}, ${chart === 'year' ? 'per year' : 'per month'}`}
          />
        </>
      )}
      <div className="hscroll">
        <div className="ytable" style={{ gridTemplateColumns: `minmax(140px,1fr) repeat(${cols.length}, auto) auto` }} role="table">
          <div className="mrow mhead" role="row">
            <span role="columnheader">{!at ? (by === 'bkt' ? 'Part' : 'Category') : at.id.startsWith('col:') ? 'Merchant' : 'Column'}</span>
            {cols.map((y) => <span key={y.year} role="columnheader" className="num">{mark(y)}</span>)}
            <span role="columnheader" className="num">{latest ? `${yy(latest)} vs ${yy(latest - 1)}` : ''}</span>
          </div>
          {[...sorted, total].map((l, i) => {
            const n = l.byYear[latest] ?? 0;
            const prev = l.byYear[latest - 1] ?? null;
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
      {latest && <p className="muted small">The last column compares {latest}{cols.find((y) => y.year === latest)?.kind === 'mixed' ? ' (actual months plus the forecast for the rest of the year)' : ''} with {latest - 1}.</p>}
    </section>
  );
}


/** Up to seven lines (the biggest first) for the current drill-down level. */
function TrendChart({ dates, series, monthly, fmt, label }: { dates: string[]; series: { label: string; values: number[] }[]; monthly: boolean; fmt: Fmt; label: string }) {
  const shown = series.slice(0, 7);
  if (!dates.length || !shown.length) return null;
  return (
    <>
      <LineChart
        dates={dates}
        lines={shown.map((l, i) => ({ key: l.label, label: l.label, values: l.values, colour: CATEGORY_COLOURS[i % CATEGORY_COLOURS.length], bold: i === 0 }))}
        fmtY={fmt.short}
        zero={0}
        xEvery={monthly ? undefined : Math.max(1, Math.ceil(dates.length / 6))}
        xFormat={monthly ? (d) => `${d.slice(5)}/${d.slice(0, 4)}` : undefined}
        label={label}
      />
      {series.length > shown.length && <p className="muted small">The {shown.length} biggest are drawn; the table has them all.</p>}
      {monthly && <p className="muted small">The last three years to the latest actual month.</p>}
    </>
  );
}
