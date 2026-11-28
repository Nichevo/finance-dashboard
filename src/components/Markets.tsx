import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { guessTicker, priceHistory, valuation } from '../data/companyData';
import type { Valuation } from '../model/fundamentals';
import type { AppConfig } from '../config/appConfig';
import type { MarketMoves } from '../model/markets';
import { CHART_DEFAULT, marketMoves, readMarkets, rebaseTogether } from '../model/markets';
import { membersFor } from '../model/indexMembers';
import { IndexDrivers } from './IndexDrivers';

const CHART_KEY = 'fd.markets.chart';
import type { PriceHistory } from '../model/price';
import { priceSymbol } from '../model/price';
import type { ResearchCompany } from '../model/watchlist';
import { LineChart } from './LineChart';
import { COLOURS, nice, p1, pts } from './investUi';

type Load = { state: 'loading' } | { state: 'done'; h: PriceHistory | null; symbol: string } | { state: 'error'; message: string };

/** One year of daily prices for a symbol, or for a company whose ticker has to be guessed first. */
function useHistory(symbol: string, name?: string, country?: string): Load {
  const [s, setS] = useState<Load>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    setS({ state: 'loading' });
    const sym = symbol ? Promise.resolve(symbol) : name ? guessTicker(name, country).then((g) => g?.symbol ?? '') : Promise.resolve('');
    sym
      .then(async (x) => ({ symbol: x, h: x ? await priceHistory(x, '1y') : null }))
      .then(({ symbol: x, h }) => live && setS({ state: 'done', h, symbol: x }), (e: unknown) => live && setS({ state: 'error', message: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
  }, [symbol, name, country]);
  return s;
}

/** A tiny line of the last three months, green if up over that time. */
export function Sparkline({ h, days = 92 }: { h: PriceHistory; days?: number }) {
  const from = new Date(Date.parse(`${h.dates.at(-1)}T00:00:00Z`) - days * 864e5).toISOString().slice(0, 10);
  const vs = h.closes.filter((_, i) => h.dates[i] >= from);
  if (vs.length < 2) return null;
  const W = 72, H = 24, lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const pts = vs.map((v, i) => `${((i / (vs.length - 1)) * W).toFixed(1)},${(H - 2 - ((v - lo) / span) * (H - 4)).toFixed(1)}`).join(' ');
  return (
    <svg className="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <polyline points={pts} fill="none" stroke={vs.at(-1)! >= vs[0] ? 'var(--good)' : 'var(--bad)'} strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

const move = (x: number | null, rate = false) => <span className={x == null ? 'muted' : x > 0 ? 'good' : x < 0 ? 'bad' : ''}>{rate ? pts(x) : p1(x, true)}</span>;
const level = (n: number, fx: boolean) => n.toLocaleString(undefined, fx ? { minimumFractionDigits: 4, maximumFractionDigits: 4 } : { maximumFractionDigits: n >= 1000 ? 0 : 2, minimumFractionDigits: n >= 1000 ? 0 : 2 });

export type SortKey = 'list' | 'week' | 'month' | 'year' | 'fromHigh';
const SORTS: { id: SortKey; label: string }[] = [
  { id: 'list', label: 'Your order' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }, { id: 'fromHigh', label: 'From high' },
];

export interface MoveRowDef {
  key: string;
  label: ReactNode;
  sub?: string;
  symbol: string;
  /** For companies without a ticker: guess one from the name. */
  name?: string;
  country?: string;
  fx?: boolean;
  rate?: boolean;
  /** Not tappable even when the table is. */
  noOpen?: boolean;
}

/** Dividend yield over the last 12 months of a daily history, or null. */
export function trailingYield(h: PriceHistory | null): number | null {
  if (!h?.dividends?.length || !h.closes.length) return null;
  const from = new Date(Date.parse(`${h.dates.at(-1)}T00:00:00Z`) - 365 * 864e5).toISOString().slice(0, 10);
  const sum = h.dividends.filter((d) => d.date > from).reduce((t, d) => t + d.amount, 0);
  return sum > 0 ? sum / h.closes.at(-1)! : null;
}

/** P/E and forward P/E for a company row, once its symbol is known. */
function useValuation(symbol: string, on: boolean): Valuation | null {
  const [v, setV] = useState<Valuation | null>(null);
  useEffect(() => {
    let live = true;
    setV(null);
    if (on && symbol) valuation(symbol).then((x) => live && setV(x), () => undefined);
    return () => { live = false; };
  }, [symbol, on]);
  return v;
}

/** One table row; reports its moves upward so the table can sort. */
function MoveRow({ row, onMoves, onOpen, open, extras }: { row: MoveRowDef; onMoves: (k: string, m: MarketMoves | null, h: PriceHistory | null) => void; onOpen?: () => void; open?: boolean; extras?: boolean }) {
  const s = useHistory(row.symbol, row.name, row.country);
  const h = s.state === 'done' ? s.h : null;
  const v = useValuation(s.state === 'done' ? s.symbol : '', !!extras);
  const yld = extras ? trailingYield(h) : null;
  const span = extras ? 8 : 6;
  const m = useMemo(() => (h ? marketMoves(h, !!row.rate) : null), [h, row.rate]);
  useEffect(() => { if (s.state !== 'loading') onMoves(row.key, m, h); }, [s.state, m]); // eslint-disable-line react-hooks/exhaustive-deps
  const cells = s.state === 'loading'
    ? <td colSpan={span} className="muted small">Loading…</td>
    : !m
      ? <td colSpan={span} className="muted small">{s.state === 'error' ? 'No price source answered' : 'No share price found'}</td>
      : (
        <>
          <td><Sparkline h={h!} /></td>
          <td className="num">{level(m.last, !!row.fx)}{row.rate ? '%' : ''}{h!.currency && !row.fx && !row.rate ? <small className="muted cur"> {h!.currency}</small> : null}</td>
          <td className="num">{move(m.week, row.rate)}</td>
          <td className="num wide-cell">{move(m.month, row.rate)}</td>
          <td className="num">{move(m.year, row.rate)}</td>
          <td className="num wide-cell">{move(m.fromHigh, row.rate)}</td>
          {extras && <td className="num" title={v?.forwardPe != null ? `Forward P/E ${v.forwardPe.toFixed(1)}` : undefined}>{v?.pe != null ? v.pe.toFixed(1) : <span className="muted">–</span>}</td>}
          {extras && <td className="num wide-cell">{yld != null ? p1(yld) : <span className="muted">–</span>}</td>}
        </>
      );
  return (
    <tr className={onOpen ? `click${open ? ' on' : ''}` : undefined} onClick={onOpen} tabIndex={onOpen ? 0 : undefined} aria-expanded={onOpen ? !!open : undefined}
      onKeyDown={onOpen ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } } : undefined}>
      <th scope="row">{row.label}{row.sub ? <small className="muted"> {row.sub}</small> : null}</th>
      {cells}
    </tr>
  );
}

/** A table of prices with a small graph and week / month / year moves. Rows can be grouped and tapped. */
export function MovesTable({ groups, label, onOpen, openKey, onHistories, extras }: {
  groups: { title?: string; rows: MoveRowDef[] }[];
  /** Company tables: P/E and dividend yield columns too. */
  extras?: boolean;
  label: string;
  onOpen?: (key: string) => void;
  openKey?: string | null;
  onHistories?: (hs: Record<string, PriceHistory | null>) => void;
}) {
  const [sort, setSort] = useState<SortKey>('list');
  const [moves, setMoves] = useState<Record<string, MarketMoves | null>>({});
  const [hs, setHs] = useState<Record<string, PriceHistory | null>>({});
  const report = (k: string, m: MarketMoves | null, h: PriceHistory | null) => {
    setMoves((x) => ({ ...x, [k]: m }));
    setHs((x) => ({ ...x, [k]: h }));
  };
  useEffect(() => { onHistories?.(hs); }, [hs]); // eslint-disable-line react-hooks/exhaustive-deps
  const order = (rows: MoveRowDef[]) => {
    if (sort === 'list') return rows;
    const v = (r: MoveRowDef) => moves[r.key]?.[sort] ?? null;
    // Biggest moves first either way (up or down); falls from the high are already ≤ 0, deepest first.
    return [...rows].sort((a, b) => {
      const x = v(a), y = v(b);
      if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
      return sort === 'fromHigh' ? x - y : Math.abs(y) - Math.abs(x);
    });
  };
  const multi = groups.filter((g) => g.rows.length).length > 1;
  return (
    <>
      <div className="segmented sort-switch" role="group" aria-label={`Sort ${label}`}>
        <span className="muted small">Sort:</span>
        {SORTS.map((s) => <button key={s.id} aria-pressed={sort === s.id} onClick={() => setSort(s.id)}>{s.label}</button>)}
      </div>
      <div className="hscroll">
        <table className="moves" aria-label={label}>
          <thead>
            <tr><th /><th className="small muted">3 months</th><th className="num">Last</th><th className="num">Week</th><th className="num wide-cell">Month</th><th className="num">Year</th><th className="num wide-cell">From high</th>{extras && <><th className="num">P/E</th><th className="num wide-cell">Yield</th></>}</tr>
          </thead>
          {groups.map((g, gi) => g.rows.length > 0 && (
            <tbody key={g.title ?? gi}>
              {multi && g.title && <tr className="group"><th colSpan={extras ? 9 : 7}>{g.title}</th></tr>}
              {order(g.rows).map((r) => <MoveRow key={r.key} row={r} onMoves={report} onOpen={onOpen && !r.noOpen ? () => onOpen(r.key) : undefined} open={openKey === r.key} extras={extras} />)}
            </tbody>
          ))}
        </table>
      </div>
    </>
  );
}

/** Market update: the main share indexes and the dollar, from the `market_indexes` setting. */
export function Markets({ cfg }: { cfg: AppConfig }) {
  const list = useMemo(() => readMarkets(cfg.settings.market_indexes), [cfg.settings.market_indexes]);
  const [hs, setHs] = useState<Record<string, PriceHistory | null>>({});
  const chartable = list.filter((m) => !m.noChart);
  const [picked, setPicked] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(CHART_KEY) ?? 'null') as string[] | null;
      if (Array.isArray(saved)) return saved;
    } catch { /* private mode */ }
    const d = chartable.filter((m) => CHART_DEFAULT.includes(m.symbol)).map((m) => m.symbol);
    return d.length ? d : chartable.slice(0, 4).map((m) => m.symbol);
  });
  const toggle = (sym: string) => {
    const next = picked.includes(sym) ? picked.filter((x) => x !== sym) : [...picked, sym];
    setPicked(next);
    try { localStorage.setItem(CHART_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  };
  const [open, setOpen] = useState<string | null>(null);
  const opened = list.find((m) => m.symbol === open) ?? null;
  const openMembers = useMemo(() => (opened ? membersFor(opened.symbol, cfg.settings) : []), [opened, cfg.settings]);
  const openMoves = useMemo(() => (opened && hs[opened.symbol] ? marketMoves(hs[opened.symbol]!) : null), [opened, hs]);
  const tap = (sym: string) => {
    setOpen(open === sym ? null : sym);
    if (open !== sym) setTimeout(() => document.getElementById('index-drivers')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };
  const chart = useMemo(() => rebaseTogether(chartable.filter((m) => picked.includes(m.symbol) && hs[m.symbol]).map((m) => ({ key: m.symbol, h: hs[m.symbol]! }))), [chartable, picked, hs]);
  if (!list.length) return null;
  const latest = Object.values(hs).map((h) => h?.dates.at(-1)).filter(Boolean).sort().at(-1);
  return (
    <section className="card" id="inv-markets">
      <h2>Market update</h2>
      <p className="muted small">The main share indexes, exchange rates, interest rates and gold{latest ? `, last close ${nice(latest!)}` : ''}. Changes are price only (no dividends); interest rates move in percentage points. Tap a share index to see which sectors and companies moved it.</p>
      <MovesTable
        label="Market update"
        groups={[{ rows: list.map((m) => ({ key: m.symbol, label: m.label, symbol: m.symbol, fx: m.fx, rate: m.rate, noOpen: !membersFor(m.symbol, cfg.settings).length })) }]}
        onHistories={setHs}
        onOpen={tap}
        openKey={open}
      />
      {opened && openMembers.length > 0 && <IndexDrivers key={opened.symbol} label={opened.label} symbol={opened.symbol} members={openMembers} moves={openMoves} onClose={() => setOpen(null)} />}
      <h3 className="small">Last 12 months, start = 100</h3>
      <div className="chips" role="group" aria-label="Indexes on the chart">
        {chartable.map((m) => (
          <button key={m.symbol} className={`chip${picked.includes(m.symbol) ? ' on' : ''}`} aria-pressed={picked.includes(m.symbol)} onClick={() => toggle(m.symbol)}>{m.label}</button>
        ))}
      </div>
      {chart.dates.length > 1 && (
        <>
          <LineChart
            dates={chart.dates}
            lines={chart.lines.map((l, i) => ({ key: l.key, label: list.find((m) => m.symbol === l.key)?.label ?? l.key, values: l.values, colour: COLOURS[i % COLOURS.length] }))}
            fmtY={(n) => n.toFixed(0)}
            zero={100}
            label="Share indexes over the last 12 months, rebased to 100"
          />
        </>
      )}
      <p className="muted small">Choose these in the sheet with the <code>market_indexes</code> setting, e.g. <code>NZX 50 (^NZ50), S&amp;P 500 (^GSPC), NZD/USD (NZDUSD=X)</code>, using Yahoo Finance symbols.</p>
    </section>
  );
}

/** The company table for the Companies card: one row per company, tap to open its drill-down. */
export function companyRows(cs: ResearchCompany[]): MoveRowDef[] {
  return cs.map((c) => {
    const symbol = c.ticker ? priceSymbol(c.ticker, c.country) : '';
    return { key: c.name, label: c.name, sub: symbol || undefined, symbol, name: symbol ? undefined : c.name, country: c.country };
  });
}
