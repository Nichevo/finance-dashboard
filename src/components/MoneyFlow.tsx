import { useEffect, useMemo, useState } from 'react';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES, fromMonthIndex, monthIndex, monthRows, sumGetter } from '../data/ledger';
import type { Fmt } from '../format';
import { change } from '../format';
import type { Flow, FlowNode } from '../model/flow';
import { buildFlow, categoryValues, spendingOnly } from '../model/flow';
import type { Txn, TxnWindow } from '../model/merchants';
import { rangeWindow, yearWindow } from '../model/merchants';
import { Merchants } from './Merchants';
import type { ColourMode } from './Sankey';
import { Sankey } from './Sankey';

interface Period {
  id: string;
  label: string;
  short: string;
  rows: number[];
  previous: number[] | null;
  previousShort: string;
  note: string;
  /** Bank-table comparison for merchants, or null when the period is all forecast. */
  bank: { win: TxnWindow; now: string; was: string; earlier: string[]; actualOnly: boolean } | null;
  /** Periods before "previous", most recent first, for wide screens. */
  earlier: { short: string; rows: number[] }[];
}

const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function periods(ledger: Ledger): Period[] {
  const last = ledger.lastActual;
  const out: Period[] = [];
  if (last) {
    const end = monthIndex(last.year, last.month);
    const rows = monthRows(ledger, end - 11, end);
    const prev = monthRows(ledger, end - 23, end - 12);
    const from = fromMonthIndex(end - 11);
    if (rows.length) {
      out.push({
        id: 'last12',
        label: 'Last 12 months',
        short: 'Last 12 months',
        rows,
        previous: prev.length ? prev : null,
        previousShort: 'Year before',
        note: `${MONTH_NAMES[from.month - 1]} ${from.year} to ${MONTH_NAMES[last.month - 1]} ${last.year}, all actual months.`,
        bank: { win: rangeWindow(end - 11, end), now: 'Last 12m', was: '1y before', earlier: ['2y before', '3y before'], actualOnly: true },
        earlier: [2, 3]
          .map((k) => ({ short: `${k}y before`, rows: monthRows(ledger, end - 12 * k - 11, end - 12 * k) }))
          .filter((e) => e.rows.length === 12),
      });
    }
  }
  const years = [...ledger.years].sort((a, b) => b.year - a.year);
  for (const y of years) {
    const prev = ledger.yearRow(y.year - 1);
    const mixed = last && y.year === last.year && last.month < 12;
    const future = last && y.year > last.year;
    out.push({
      id: `y${y.year}`,
      label: `${y.year}${mixed ? ' (with forecast)' : future ? ' (forecast)' : ''}`,
      short: String(y.year),
      rows: [y.row],
      previous: prev ? [prev.row] : null,
      previousShort: String(y.year - 1),
      note: mixed
        ? `${y.year} mixes actual months to ${MONTH_NAMES[last!.month - 1]} with the sheet's forecast for the rest of the year.`
        : future
          ? `${y.year} is the sheet's forecast.`
          : '',
      bank: future
        ? null
        : mixed
          ? { win: yearWindow(y.year, last!.month), now: `${SHORT[0]}–${SHORT[last!.month - 1]} ${y.year}`, was: String(y.year - 1), earlier: [String(y.year - 2), String(y.year - 3)], actualOnly: false }
          : { win: yearWindow(y.year), now: String(y.year), was: String(y.year - 1), earlier: [String(y.year - 2), String(y.year - 3)], actualOnly: true },
      earlier: [2, 3]
        .map((k) => ledger.yearRow(y.year - k))
        .filter((r): r is NonNullable<typeof r> => !!r)
        .map((r) => ({ short: String(r.year), rows: [r.row] })),
    });
  }
  return out;
}

const defaultPeriod = (list: Period[], ledger: Ledger) =>
  (ledger.lastActual && list.find((p) => p.id === `y${ledger.lastActual!.year}`)?.id) ?? list[0]?.id ?? '';

export function MoneyFlow({ ledger, fmt, txns }: { ledger: Ledger; fmt: Fmt; txns: Txn[] }) {
  const cfg = ledger.data.config;
  const list = useMemo(() => periods(ledger), [ledger]);
  const [periodId, setPeriodId] = useState(() => defaultPeriod(list, ledger));
  const [mode, setMode] = useState<ColourMode>('needs');
  const [detail, setDetail] = useState<'none' | 'columns' | 'merchants'>('none');
  const [only, setOnly] = useState(false);
  const [selected, setSelected] = useState<FlowNode | null>(null);

  const period = list.find((p) => p.id === periodId) ?? list[0];
  const opts = useMemo(() => (detail === 'merchants' ? { details: 'merchants' as const, txns } : { details: detail === 'columns' }), [detail, txns]);
  const flow = useMemo(
    () => (period ? buildFlow(cfg, sumGetter(ledger, period.rows), { ...opts, inPeriod: period.bank?.win.now }) : null),
    [cfg, ledger, period, opts],
  );
  const before = useMemo(
    () => (period?.previous ? buildFlow(cfg, sumGetter(ledger, period.previous), { ...opts, inPeriod: period.bank?.win.was }) : null),
    [cfg, ledger, period, opts],
  );
  const shown = useMemo(() => (flow && only ? spendingOnly(flow) : flow), [flow, only]);
  const changes = useMemo(() => {
    const m = new Map<string, number | null>();
    if (!flow) return m;
    const was = new Map(before?.nodes.map((n) => [n.id, n.value]) ?? []);
    for (const n of flow.nodes) m.set(n.id, before ? change(n.value, was.get(n.id) ?? null) : null);
    return m;
  }, [flow, before]);

  if (!period || !flow) return <section className="card"><p className="muted">No year or month rows found in the sheet yet.</p></section>;
  const t = flow.totals;
  const b = before?.totals;

  return (
    <>
      <div className="controls-row">
        <label className="select">
          <span>Period</span>
          <select value={period.id} onChange={(e) => { setPeriodId(e.target.value); setSelected(null); }}>
            {list.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <div className="select">
          <span>Colour by</span>
          <div className="segmented" role="group" aria-label="Colour by">
            <button aria-pressed={mode === 'needs'} onClick={() => setMode('needs')}>Needs / wants</button>
            <button aria-pressed={mode === 'category'} onClick={() => setMode('category')}>Category</button>
          </div>
        </div>
      </div>
      <div className="controls-row">
        <div className="select">
          <span>Show</span>
          <div className="segmented" role="group" aria-label="Show">
            <button aria-pressed={!only} onClick={() => setOnly(false)}>Whole flow</button>
            <button aria-pressed={only} onClick={() => setOnly(true)}>Spending only</button>
          </div>
        </div>
        <div className="select">
          <span>Break categories into</span>
          <div className="segmented" role="group" aria-label="Break categories into">
            <button aria-pressed={detail === 'none'} onClick={() => setDetail('none')}>Nothing</button>
            <button aria-pressed={detail === 'columns'} onClick={() => setDetail('columns')}>Columns</button>
            <button aria-pressed={detail === 'merchants'} onClick={() => setDetail('merchants')}>Merchants</button>
          </div>
        </div>
      </div>
      {detail === 'merchants' && (
        <p className="muted small">
          {period.bank
            ? `The biggest merchants in each category from the bank tables${period.bank.actualOnly ? '' : ', for the actual months only'}; the rest of the category is grouped as "Other".`
            : `${period.short} is all forecast, so there are no bank rows to split by merchant.`}
        </p>
      )}

      <p className="lead">
        In {period.short === 'Last 12 months' ? 'the last 12 months' : period.short}, spending took{' '}
        <strong>{t.income ? fmt.pct(t.spending / t.income) : '–'} of income</strong>
        {t.leftover >= 0
          ? <>, and <strong>{fmt.money(t.leftover)}</strong> was left over after spending and investing.</>
          : <>, and <strong>{fmt.money(-t.leftover)}</strong> more went out than came in.</>}
      </p>
      {period.note && <p className="muted small">{period.note}</p>}

      <div className="tiles">
        <Tile label="Income after tax" value={t.income} was={b?.income} fmt={fmt} upIsGood />
        <Tile label="Spending" value={t.spending} was={b?.spending} fmt={fmt} upIsGood={false} />
        <Tile label="Invested, incl. principal" value={t.investedTotal} was={b?.investedTotal} fmt={fmt} upIsGood />
        <Tile label="Left over" value={t.leftover} was={b?.leftover} fmt={fmt} upIsGood />
      </div>

      <section className="card flush">
        <div className="card-head">
          <h2>Money flow</h2>
          <span className="muted small only-narrow">Swipe sideways</span>
        </div>
        <Sankey
          flow={shown ?? flow}
          fmt={fmt}
          mode={mode}
          changes={changes}
          selected={selected?.id ?? null}
          onSelect={(n) => setSelected(selected?.id === n.id ? null : n)}
          label={only ? `Spending for ${period.short} by category${detail === 'none' ? '' : `, then ${detail}`}` : `Money flow for ${period.short}: income into money in, then spending, investing and left over, then spending categories`}
        />
        <Legend mode={mode} />
        <p className="muted small pad">Tap a category to see what's inside it.{before ? ` Changes are against ${period.previousShort}.` : ''}</p>
      </section>

      {selected && <Inside node={selected} txns={txns} flow={flow} before={before} ledger={ledger} period={period} fmt={fmt} onClose={() => setSelected(null)} />}

      <YearBefore flow={flow} before={before} period={period} fmt={fmt} />
    </>
  );
}

function Tile({ label, value, was, fmt, upIsGood }: { label: string; value: number; was?: number; fmt: Fmt; upIsGood: boolean }) {
  const c = change(value, was);
  const cls = c == null || Math.abs(c) < 0.005 ? 'neutral' : (c > 0) === upIsGood ? 'good' : 'bad';
  return (
    <div className="tile">
      <span className="tile-label">{label}</span>
      <span className="tile-value">{fmt.money(value)}</span>
      {was != null && <span className={`tile-sub ${cls}`}>{c != null ? `${fmt.pct(c, true)} · ` : ''}was {fmt.money(was)}</span>}
    </div>
  );
}

function Legend({ mode }: { mode: ColourMode }) {
  if (mode === 'category') return null;
  return (
    <div className="legend">
      <span><i style={{ background: 'var(--need)' }} />Needs</span>
      <span><i style={{ background: 'var(--want)' }} />Wants</span>
      <span><i style={{ background: 'var(--mixed)' }} />Mixed</span>
      <span><i style={{ background: 'var(--accent)' }} />Income</span>
      <span><i style={{ background: 'var(--good)' }} />Saving</span>
    </div>
  );
}

function Inside({ node, txns, flow, before, ledger, period, fmt, onClose }: {
  node: FlowNode; txns: Txn[]; flow: Flow; before: Flow | null; ledger: Ledger; period: Period; fmt: Fmt; onClose: () => void;
}) {
  const cfg = ledger.data.config;
  const fields = Object.values(cfg.fields).filter((f) => f.parent === node.category);
  const mapped = new Set(cfg.bankCategories.map((b) => b.column));
  const now = sumGetter(ledger, period.rows);
  const was = period.previous ? sumGetter(ledger, period.previous) : null;
  const total = flow.nodes.find((n) => n.id === node.id)?.value ?? 0;
  const totalWas = before?.nodes.find((n) => n.id === node.id)?.value ?? null;
  const wide = useWide();
  const older = wide ? period.earlier : [];
  const olderGet = older.map((e) => sumGetter(ledger, e.rows));
  const catTotal = (get: (k: string) => number) => categoryValues(cfg, get).find((c) => c.key === node.category)?.value ?? 0;
  const rows = fields.map((f) => ({ key: f.key, label: f.label, now: now(f.key), was: was ? was(f.key) : null, old: olderGet.map((g) => g(f.key)) }))
    .filter((r) => r.now !== 0 || (r.was ?? 0) !== 0 || r.old.some((v) => v !== 0))
    .sort((a, b) => b.now - a.now);
  return (
    <section className="card">
      <div className="card-head">
        <h2>Inside {node.label.toLowerCase()}</h2>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <YearsTable
        head={['Column', period.short, period.previous ? period.previousShort : '', ...older.map((e) => e.short)]}
        rows={[
          ...rows.map((r) => ({ name: r.label, values: [r.now, r.was, ...r.old], bold: false })),
          { name: 'Total', values: [total, totalWas, ...olderGet.map(catTotal)], bold: true },
        ]}
        fmt={fmt}
      />
      {rows.length === 0 && <p className="muted small">No columns are linked to this category in AppConfig (set Parent on its field rows).</p>}
      {fields.length > 0 && (
        <>
          <h3>Merchants</h3>
          {period.bank ? (
            <>
              {!period.bank.actualOnly && <p className="muted small">Bank rows only go to the last actual month, so earlier years show the same months.</p>}
              <Merchants
                txns={txns}
                columns={fields.map((f) => f.key)}
                win={period.bank.win}
                cfg={cfg}
                fmt={fmt}
                nowLabel={period.bank.now}
                wasLabel={period.bank.was}
                earlierLabels={wide ? period.bank.earlier : []}
                sheetTotal={period.bank.actualOnly ? fields.filter((f) => mapped.has(f.key)).reduce((s, f) => s + now(f.key), 0) : undefined}
              />
            </>
          ) : (
            <p className="muted small">{period.short} is all forecast, so there are no bank rows yet.</p>
          )}
        </>
      )}
    </section>
  );
}

function YearBefore({ flow, before, period, fmt }: { flow: Flow; before: Flow | null; period: Period; fmt: Fmt }) {
  if (!before) return null;
  const was = new Map(before.nodes.map((n) => [n.id, n.value]));
  const cats = flow.nodes.filter((n) => n.col === 3);
  const rows = [
    { name: 'Spending', now: flow.totals.spending, was: before.totals.spending, bold: true, upIsGood: false },
    ...cats.map((n) => ({ name: n.label, now: n.value, was: was.get(n.id) ?? 0, bold: false, upIsGood: false })),
    { name: 'Saving and investing', now: flow.totals.investedTotal, was: before.totals.investedTotal, bold: true, upIsGood: true },
    { name: 'Income after tax', now: flow.totals.income, was: before.totals.income, bold: true, upIsGood: true },
  ];
  return (
    <section className="card">
      <h2>Against {period.previousShort === 'Year before' ? 'the 12 months before' : period.previousShort}</h2>
      <Table head={['Line', period.short === 'Last 12 months' ? 'Last 12m' : period.short, period.previousShort === 'Year before' ? 'Before' : period.previousShort, '']} rows={rows} fmt={fmt} />
    </section>
  );
}

/** Like Table, with more than one earlier period; the change is against the first earlier one. */
function YearsTable({ head, rows, fmt }: {
  head: string[];
  rows: { name: string; values: (number | null)[]; bold: boolean }[];
  fmt: Fmt;
}) {
  const n = head.length - 1;
  return (
    <div className="cmp" style={{ gridTemplateColumns: `minmax(0, 1fr) repeat(${n}, auto) 56px`, maxWidth: 420 + n * 90 }}>
      {head.map((h, i) => <span key={i} className="cmp-head">{h}</span>)}
      <span className="cmp-head" />
      {rows.map((r) => {
        const c = change(r.values[0] ?? 0, r.values[1]);
        const cls = c == null || Math.abs(c) < 0.005 ? 'neutral' : c > 0 ? 'bad' : 'good';
        return (
          <div key={r.name} className={`cmp-row${r.bold ? ' bold' : ''}`}>
            <span>{r.name}</span>
            {r.values.map((v, i) => <span key={i} className={`num${i ? ' muted' : ''}`}>{v == null ? '' : fmt.money(v)}</span>)}
            <span className={`num ${cls}`}>{c == null ? '' : fmt.pct(c, true)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** True on screens wide enough for extra year columns. */
export function useWide(query = '(min-width: 900px)'): boolean {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches;
  const [wide, setWide] = useState(get);
  useEffect(() => {
    const m = window.matchMedia?.(query);
    if (!m) return;
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return wide;
}

export function Table({ head, rows, fmt }: {
  head: string[];
  rows: { name: string; now: number; was: number | null; bold: boolean; upIsGood: boolean }[];
  fmt: Fmt;
}) {
  return (
    <div className="cmp">
      {head.map((h, i) => <span key={i} className="cmp-head">{h}</span>)}
      {rows.map((r) => {
        const c = change(r.now, r.was);
        const cls = c == null || Math.abs(c) < 0.005 ? 'neutral' : (c > 0) === r.upIsGood ? 'good' : 'bad';
        return (
          <div key={r.name} className={`cmp-row${r.bold ? ' bold' : ''}`}>
            <span>{r.name}</span>
            <span className="num">{fmt.money(r.now)}</span>
            <span className="num muted">{r.was == null ? '' : fmt.money(r.was)}</span>
            <span className={`num ${cls}`}>{c == null ? '' : fmt.pct(c, true)}</span>
          </div>
        );
      })}
    </div>
  );
}
