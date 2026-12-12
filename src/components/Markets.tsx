import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { guessTicker, priceHistory, valuation } from '../data/companyData';
import type { Valuation } from '../model/fundamentals';
import type { AppConfig } from '../config/appConfig';
import type { MarketMoves } from '../model/markets';
import { CHART_DEFAULT, marketMoves, readMarkets, rebaseTogether } from '../model/markets';
import { membersFor } from '../model/indexMembers';
import type { HolidayData, MarketStatus } from '../model/marketHours';
import { EXCHANGES, holidayCountries, marketStatus, whenText } from '../model/marketHours';
import { publicHolidays } from '../data/econData';
import { IndexDrivers } from './IndexDrivers';

const CHART_KEY = 'fd.markets.chart';
import type { PriceHistory } from '../model/price';
import { priceSymbol } from '../model/price';
import type { ResearchCompany } from '../model/watchlist';
import { LineChart } from './LineChart';
import { range52 } from '../model/glance';
import type { ChartPeriod, Kind, MoodInfo, Period, Region } from '../model/marketView';
import { CHART_PERIODS, KINDS, kindOf, marketSummary, movesInNzd, nearHighs, nzdPair, periodStart, quoteCurrency, regionMoves, regionOf, usualRange } from '../model/marketView';
import type { Holding } from '../model/invest';
import type { Fmt } from '../format';
import { MarketExtras } from './MarketExtras';
import type { LookItem } from '../model/lookScore';
import { scoreColour } from './LookView';
import type { ExtrasTab } from './MarketExtras';
import { readCompanyNotes } from '../model/events';
import { COLOURS, nice, p1, pts } from './investUi';
import { Help } from './Fold';

type Load = { state: 'loading' } | { state: 'done'; h: PriceHistory | null; symbol: string; missed?: string } | { state: 'error'; message: string };

/**
 * One year of daily prices for a symbol, or for a company whose ticker has to be guessed first.
 * With `fallback` (the company's name), a ticker that finds no prices is replaced by a name search,
 * and `missed` says which ticker wasn't found.
 */
function useHistory(symbol: string, name?: string, country?: string, fallback?: string): Load {
  const [s, setS] = useState<Load>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    setS({ state: 'loading' });
    const byName = (n: string) => guessTicker(n, country).then(async (g) => ({ symbol: g?.symbol ?? '', h: g?.symbol ? await priceHistory(g.symbol, '1y') : null }));
    const load = async (): Promise<{ symbol: string; h: PriceHistory | null; missed?: string }> => {
      if (!symbol) return name ? byName(name) : { symbol: '', h: null };
      const h = await priceHistory(symbol, '1y');
      if (h || !fallback) return { symbol, h };
      const g = await byName(fallback).catch(() => ({ symbol: '', h: null }));
      return g.h && g.symbol !== symbol ? { ...g, missed: symbol } : { symbol, h: null, missed: symbol };
    };
    load().then((x) => live && setS({ state: 'done', ...x }), (e: unknown) => live && setS({ state: 'error', message: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
  }, [symbol, name, country, fallback]);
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

export type SortKey = 'list' | 'day' | 'week' | 'month' | 'year' | 'fromHigh';
const SORTS: { id: SortKey; label: string }[] = [
  { id: 'list', label: 'Your order' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }, { id: 'fromHigh', label: 'From high' },
];
const MARKET_SORTS: { id: SortKey; label: string }[] = [
  { id: 'list', label: 'Your order' }, { id: 'day', label: 'Today' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }, { id: 'fromHigh', label: 'From high' },
];

/** Market tables: a Today column, a 52-week range bar, and moves in NZD when `nzd` is on. */
export interface MarketCols { nzd: boolean; fx: Record<string, MarketMoves | null> }

export interface MoveRowDef {
  key: string;
  label: ReactNode;
  sub?: string;
  symbol: string;
  /** For companies without a ticker: guess one from the name. */
  name?: string;
  /** For companies with a ticker: the name to search for if that ticker finds no prices. */
  fallback?: string;
  /** What to say when there's no price (instead of "No share price found"). */
  empty?: string;
  country?: string;
  fx?: boolean;
  rate?: boolean;
  /** Not tappable even when the table is. */
  noOpen?: boolean;
  /** Open / closed line under the name. */
  status?: ReactNode;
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
function MoveRow({ row, onMoves, onOpen, open, extras, market, score }: { row: MoveRowDef; onMoves: (k: string, m: MarketMoves | null, h: PriceHistory | null) => void; onOpen?: () => void; open?: boolean; extras?: boolean; market?: MarketCols; score?: number | null }) {
  const s = useHistory(row.symbol, row.name, row.country, row.fallback);
  const missed = s.state === 'done' ? s.missed : undefined;
  const h = s.state === 'done' ? s.h : null;
  const v = useValuation(s.state === 'done' ? s.symbol : '', !!extras);
  const yld = extras ? trailingYield(h) : null;
  const span = (extras ? 8 : market ? 7 : 6) + (score !== undefined ? 1 : 0);
  const raw = useMemo(() => (h ? marketMoves(h, !!row.rate) : null), [h, row.rate]);
  const cur = h ? quoteCurrency(s.state === 'done' && s.symbol ? s.symbol : row.symbol, h.currency) : '';
  const convert = !!market?.nzd && !!raw && !row.fx && !row.rate && row.symbol !== '^VIX';
  const pair = convert ? nzdPair(cur) : null;
  const m = useMemo(() => (raw && convert ? movesInNzd(raw, cur, pair ? market!.fx[pair] ?? null : null) : raw), [raw, convert, cur, pair, market]);
  const r52 = market && h ? range52(h) : null;
  useEffect(() => { if (s.state !== 'loading') onMoves(row.key, m, h); }, [s.state, m]); // eslint-disable-line react-hooks/exhaustive-deps
  const cells = s.state === 'loading'
    ? <td colSpan={span} className="muted small">Loading…</td>
    : !m
      ? <td colSpan={span} className="muted small">{s.state === 'error' ? 'No price source answered' : missed ? `Ticker ${missed} not found: check it in the watchlist` : row.empty ?? 'No share price found'}</td>
      : (
        <>
          <td><Sparkline h={h!} /></td>
          <td className="num">{level(m.last, !!row.fx)}{row.rate ? '%' : ''}{h!.currency && !row.fx && !row.rate ? <small className="muted cur"> {h!.currency}</small> : null}</td>
          {market && <td className="num">{move(m.day, row.rate)}</td>}
          <td className={`num${market ? ' wide-cell' : ''}`}>{move(m.week, row.rate)}</td>
          <td className="num wide-cell">{move(m.month, row.rate)}</td>
          <td className="num">{move(m.year, row.rate)}</td>
          {market
            ? <td className="range-cell">{r52 && <span className="range-bar small-bar" role="img" aria-label={`52-week range ${level(r52.low, !!row.fx)} to ${level(r52.high, !!row.fx)}`}><span className="range-mark" style={{ left: `${r52.at * 100}%` }} /></span>}</td>
            : <td className="num wide-cell">{move(m.fromHigh, row.rate)}</td>}
          {extras && <td className="num" title={v?.forwardPe != null ? `Forward P/E ${v.forwardPe.toFixed(1)}` : undefined}>{v?.pe != null ? v.pe.toFixed(1) : <span className="muted">–</span>}</td>}
          {extras && <td className="num wide-cell">{yld != null ? p1(yld) : <span className="muted">–</span>}</td>}
          {score !== undefined && <td className="num">{score != null ? <b style={{ color: scoreColour(score) }} title="Look score">{score}</b> : <span className="muted">–</span>}</td>}
        </>
      );
  return (
    <tr data-row={row.key} className={onOpen ? `click${open ? ' on' : ''}` : undefined} onClick={onOpen} tabIndex={onOpen ? 0 : undefined} aria-expanded={onOpen ? !!open : undefined}
      onKeyDown={onOpen ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } } : undefined}>
      <th scope="row">{row.label}{missed && s.state === 'done' && s.h
        ? <small className="warn" title={`${missed} wasn't found, so this shows ${s.symbol} (found by name). Put ${s.symbol} in the watchlist's Ticker column.`}> {s.symbol} ({missed} not found)</small>
        : row.sub ? <small className="muted"> {row.sub}</small> : null}{row.status}</th>
      {cells}
    </tr>
  );
}

/** A table of prices with a small graph and week / month / year moves. Rows can be grouped and tapped. */
export function MovesTable({ groups, label, onOpen, openKey, onHistories, onOrder, extras, market, sortBy, scores }: {
  /** Look scores by row key: adds a Score column. */
  scores?: Record<string, number | null>;
  groups: { title?: string; rows: MoveRowDef[] }[];
  /** Market update: Today column, range bar, NZD moves. */
  market?: MarketCols;
  /** Start sorted this way (the table keeps its own choice after that). */
  sortBy?: SortKey;
  /** Company tables: P/E and dividend yield columns too. */
  extras?: boolean;
  label: string;
  onOpen?: (key: string) => void;
  openKey?: string | null;
  onHistories?: (hs: Record<string, PriceHistory | null>) => void;
  /** The row keys in the order shown (after sorting), for previous / next. */
  onOrder?: (keys: string[]) => void;
}) {
  const [sort, setSort] = useState<SortKey>(sortBy ?? 'list');
  useEffect(() => { if (sortBy) setSort(sortBy); }, [sortBy]);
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
  const shownKeys = groups.flatMap((g) => order(g.rows).map((r) => r.key)).join('\n');
  useEffect(() => { onOrder?.(shownKeys ? shownKeys.split('\n') : []); }, [shownKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="segmented sort-switch" role="group" aria-label={`Sort ${label}`}>
        <span className="muted small">Sort:</span>
        {(market ? MARKET_SORTS : SORTS).map((s) => <button key={s.id} aria-pressed={sort === s.id} onClick={() => setSort(s.id)}>{s.label}</button>)}
      </div>
      <div className="hscroll">
        <table className="moves" aria-label={label}>
          <thead>
            <tr><th /><th className="small muted">3 months</th><th className="num">Last</th>{market && <th className="num">Today</th>}<th className={`num${market ? ' wide-cell' : ''}`}>Week</th><th className="num wide-cell">Month</th><th className="num">Year</th>{market ? <th className="small muted range-cell">52 weeks</th> : <th className="num wide-cell">From high</th>}{extras && <><th className="num">P/E</th><th className="num wide-cell">Yield</th></>}{scores && <th className="num" title="Look score, 0 to 100">Score</th>}</tr>
          </thead>
          {groups.map((g, gi) => g.rows.length > 0 && (
            <tbody key={g.title ?? gi}>
              {multi && g.title && <tr className="group"><th colSpan={(extras ? 9 : market ? 8 : 7) + (scores ? 1 : 0)}>{g.title}</th></tr>}
              {order(g.rows).map((r) => <MoveRow key={r.key} row={r} onMoves={report} onOpen={onOpen && !r.noOpen ? () => onOpen(r.key) : undefined} open={openKey === r.key} extras={extras} market={market} score={scores ? scores[r.key] ?? null : undefined} />)}
            </tbody>
          ))}
        </table>
      </div>
    </>
  );
}

const NZD_KEY = 'fd.markets.nzd';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

/** Histories for symbols that aren't rows of the table (exchange rates for NZD moves, 5-year chart lines). */
function useHistories(symbols: string[], range: '1y' | '5y'): Record<string, PriceHistory | null> {
  const [out, setOut] = useState<Record<string, PriceHistory | null>>({});
  const key = symbols.join(',');
  useEffect(() => {
    let live = true;
    symbols.forEach((s) => priceHistory(s, range).then((h) => live && setOut((x) => ({ ...x, [s]: h })), () => live && setOut((x) => ({ ...x, [s]: null }))));
    return () => { live = false; };
  }, [key, range]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

const PERIODS: { id: Period; label: string }[] = [{ id: 'day', label: 'Today' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }, { id: 'year', label: 'Year' }];

/** The time now, updated every minute so open / closed labels stay right. */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60e3);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Public holidays for the exchanges of these symbols, this year and next (so the next opening is right in late December). */
function useHolidays(symbols: string[]): HolidayData {
  const [out, setOut] = useState<HolidayData>({});
  const key = holidayCountries(symbols).join(',');
  useEffect(() => {
    if (!key) return;
    let live = true;
    const y = new Date().getFullYear();
    const region = (c: string) => Object.values(EXCHANGES).map((e) => e.holidays).find((h) => h && 'country' in h && h.country === c) as { region?: string } | undefined;
    Promise.all(key.split(',').map((c) => Promise.all([y, y + 1].map((yy) => publicHolidays(c, yy, region(c)?.region).catch(() => [] as string[])))
      .then((lists) => [c, lists.flat()] as const)))
      .then((pairs) => live && setOut(Object.fromEntries(pairs)));
    return () => { live = false; };
  }, [key]);
  return out;
}

/** "Open · closes in 2h 10m" or "Closed · opens Mon 11:30 am" under a market's name. */
function StatusLine({ s, now }: { s: MarketStatus | undefined; now: Date }) {
  if (!s) return null;
  const when = s.next ? ` · ${s.open ? 'closes' : 'opens'} ${whenText(s.next, now)}` : '';
  return <small className={`mstat ${s.open ? 'open' : 'shut'}`} title={`${s.exchange} regular hours and holidays (early closes not included)`}>{s.open ? 'Open' : s.holiday ? 'Closed for a holiday' : 'Closed'}{when}</small>;
}

/** One line on which share markets are trading now and which opens next. */
function OpenNow({ statuses, now }: { statuses: (MarketStatus | undefined)[]; now: Date }) {
  const ss = statuses.filter((s): s is MarketStatus => !!s);
  if (!ss.length) return null;
  const open = [...new Set(ss.filter((s) => s.open).map((s) => s.exchange))];
  const next = ss.filter((s) => !s.open && s.next).sort((a, b) => a.next!.getTime() - b.next!.getTime())[0];
  return (
    <p className="small open-now">
      <span className={`dot ${open.length ? 'open' : 'shut'}`} aria-hidden="true" />
      {open.length ? <>Trading now: {open.join(', ')}.</> : <>All share markets are closed.</>}
      {next ? <> Next to open: {next.exchange} {whenText(next.next!, now)}.</> : null}
      <small className="muted"> Regular hours and holidays; early closes aren't included.</small>
    </p>
  );
}

/** Market update: a written summary, regions, the main share indexes, the dollar, rates and more, from the `market_indexes` setting. */
export function Markets({ cfg, holdings = [], fmt, notes, tab = 'markets', hideAll = false, onTab, lookItems = [] }: { cfg: AppConfig; holdings?: Holding[]; fmt?: Fmt; notes?: string[][]; tab?: ExtrasTab; hideAll?: boolean; onTab?: (t: ExtrasTab) => void; lookItems?: LookItem[] }) {
  const companyNotes = useMemo(() => readCompanyNotes(notes), [notes]);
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
    write(CHART_KEY, JSON.stringify(next));
  };
  const [period, setPeriod] = useState<Period>('day');
  const [region, setRegion] = useState<Region | null>(null);
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [nzd, setNzd] = useState(() => read(NZD_KEY) === '1');
  const [cp, setCp] = useState<ChartPeriod>('1y');
  const [open, setOpen] = useState<string | null>(null);
  const now = useNow();
  const holidays = useHolidays(list.map((m) => m.symbol));
  const statuses = useMemo(() => Object.fromEntries(list.map((m) => [m.symbol, marketStatus(m.symbol, now, holidays)])), [list, now, holidays]);
  const opened = list.find((m) => m.symbol === open) ?? null;
  const openMembers = useMemo(() => (opened ? membersFor(opened.symbol, cfg.settings) : []), [opened, cfg.settings]);
  const openMoves = useMemo(() => (opened && hs[opened.symbol] ? marketMoves(hs[opened.symbol]!) : null), [opened, hs]);
  const tap = (sym: string) => {
    setOpen(open === sym ? null : sym);
    if (open !== sym) setTimeout(() => document.getElementById('index-drivers')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 50);
  };

  // Moves of every row (as loaded), for the summary, region tiles and mood.
  const rowMoves = useMemo(() => list.map((m) => ({ ...m, kind: kindOf(m), moves: hs[m.symbol] ? marketMoves(hs[m.symbol]!, m.rate) : null })), [list, hs]);
  // NZD against each currency the share rows are priced in (for "In NZD" and the currency effect).
  const currencies = useMemo(() => [...new Set(['USD', 'AUD', ...list.filter((m) => kindOf(m) === 'shares' || kindOf(m) === 'commodities').map((m) => (hs[m.symbol] ? quoteCurrency(m.symbol, hs[m.symbol]!.currency) : '')).filter((c) => c && c !== 'NZD')])], [list, hs]);
  const fxHs = useHistories(currencies.map((c) => nzdPair(c)!).filter((p) => !(p in hs)), '1y');
  const fx = useMemo(() => {
    const out: Record<string, MarketMoves | null> = {};
    for (const c of currencies) { const p = nzdPair(c)!; const h = hs[p] ?? fxHs[p]; out[p] = h ? marketMoves(h) : null; }
    return out;
  }, [currencies, hs, fxHs]);
  const market = useMemo(() => ({ nzd, fx }), [nzd, fx]);

  const regions = useMemo(() => regionMoves(rowMoves.filter((r) => r.kind === 'shares').map((r) => ({ symbol: r.symbol, moves: r.moves })), period), [rowMoves, period]);
  const vixH = hs['^VIX'];
  const vixRange = vixH ? usualRange(vixH.closes) : null;
  const near = nearHighs(rowMoves);
  const mood: MoodInfo | null = vixH ? { vix: vixH.closes.at(-1) ?? null, vixLow: vixRange?.low ?? null, vixHigh: vixRange?.high ?? null, nearHigh: near.near, shareCount: near.count } : null;
  const summary = marketSummary({ regions, nzdUsd: fx['NZDUSD=X']?.[period] ?? null, us10: rowMoves.find((r) => r.symbol === '^TNX')?.moves?.[period] ?? null, mood, period });

  const shown = list.filter((m) => (kind === 'all' || kindOf(m) === kind) && (!region || regionOf(m.symbol) === region));
  const pickRegion = (r: Region) => { if (region === r) setRegion(null); else { setRegion(r); setKind('shares'); } };
  const pickKind = (k: Kind | 'all') => { setKind(k); if (k !== 'shares') setRegion(null); };

  const long = useHistories(cp === '5y' ? picked : [], '5y');
  const chart = useMemo(() => {
    const src = cp === '5y' ? long : hs;
    const lines = chartable.filter((m) => picked.includes(m.symbol) && src[m.symbol]).map((m) => ({ key: m.symbol, h: src[m.symbol]! }));
    if (!lines.length) return { dates: [] as string[], lines: [] as { key: string; values: number[] }[] };
    const last = lines.map((l) => l.h.dates.at(-1) ?? '').sort().at(-1)!;
    const from = periodStart(cp, last);
    const cut = lines.map((l) => {
      const i = l.h.dates.findIndex((d) => d >= from);
      const start = Math.max(0, i - 1);
      return { key: l.key, h: { ...l.h, dates: l.h.dates.slice(start), closes: l.h.closes.slice(start) } };
    });
    return rebaseTogether(cut);
  }, [chartable, picked, hs, long, cp]);
  if (!list.length) return null;
  const latest = Object.values(hs).map((h) => h?.dates.at(-1)).filter(Boolean).sort().at(-1);
  const fmtMove = (x: number | null) => (x == null ? '–' : p1(x, true));
  return (
    <>
    <section className="card" id="inv-markets" hidden={hideAll || tab !== 'markets'} data-jump="Market update">
      <h2>Market update</h2>
      <div className="segmented sort-switch" role="group" aria-label="Period for the summary and regions">
        {PERIODS.map((p) => <button key={p.id} aria-pressed={period === p.id} onClick={() => setPeriod(p.id)}>{p.label}</button>)}
      </div>
      {summary && <p className="market-summary">{summary}</p>}
      {regions.length > 0 && (
        <div className="region-tiles" role="group" aria-label="Regions">
          {regions.map((r) => (
            <button key={r.region} className={`region-tile${region === r.region ? ' on' : ''}`} aria-pressed={region === r.region} onClick={() => pickRegion(r.region)}
              style={{ background: heat(r.move) }}>
              <b>{r.region}</b><span>{fmtMove(r.move)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="chips" role="group" aria-label="Show">
        <button className={`chip${kind === 'all' && !region ? ' on' : ''}`} aria-pressed={kind === 'all' && !region} onClick={() => { setKind('all'); setRegion(null); }}>All {list.length}</button>
        {KINDS.filter((k) => list.some((m) => kindOf(m) === k.id)).map((k) => (
          <button key={k.id} className={`chip${kind === k.id ? ' on' : ''}`} aria-pressed={kind === k.id} onClick={() => pickKind(k.id)}>{k.label}{region && k.id === 'shares' ? `: ${region}` : ''}</button>
        ))}
        <button className={`chip${nzd ? ' on' : ''}`} aria-pressed={nzd} onClick={() => { setNzd(!nzd); write(NZD_KEY, nzd ? '0' : '1'); }}>In NZD</button>
      </div>
      <p className="muted small">{latest ? `Last close ${nice(latest)}. ` : ''}Price only. Tap a share index for what moved it.</p>
      <Help>
        Changes are price only (no dividends); interest rates move in percentage points.
        {nzd ? ' In NZD: overseas moves are converted to what a NZ investor got, after the NZD’s own move.' : ''} The bar shows where each sits between its 52-week low and high. Tap a share index to see which sectors and companies moved it.
      </Help>
      <OpenNow statuses={list.filter((m) => kindOf(m) === 'shares').map((m) => statuses[m.symbol])} now={now} />
      <MovesTable
        label="Market update"
        groups={[{ rows: shown.map((m) => ({ key: m.symbol, label: m.label, symbol: m.symbol, fx: m.fx, rate: m.rate, noOpen: !membersFor(m.symbol, cfg.settings).length, status: <StatusLine s={statuses[m.symbol]} now={now} /> })) }]}
        onHistories={(x) => setHs((old) => ({ ...old, ...x }))}
        onOpen={tap}
        openKey={open}
        market={market}
      />
      {opened && openMembers.length > 0 && <IndexDrivers key={opened.symbol} label={opened.label} symbol={opened.symbol} members={openMembers} moves={openMoves} onClose={() => setOpen(null)} />}
      <div className="chart-head" data-jump="Chart">
        <h3 className="small">Start = 100</h3>
        <div className="segmented sort-switch" role="group" aria-label="Chart period">
          {CHART_PERIODS.map((p) => <button key={p.id} aria-pressed={cp === p.id} onClick={() => setCp(p.id)}>{p.label}</button>)}
        </div>
      </div>
      <div className="chips" role="group" aria-label="Indexes on the chart">
        {chartable.map((m) => (
          <button key={m.symbol} className={`chip${picked.includes(m.symbol) ? ' on' : ''}`} aria-pressed={picked.includes(m.symbol)} onClick={() => toggle(m.symbol)}>{m.label}</button>
        ))}
      </div>
      {chart.dates.length > 1 && (
        <LineChart
          dates={chart.dates}
          lines={chart.lines.map((l, i) => ({ key: l.key, label: list.find((m) => m.symbol === l.key)?.label ?? l.key, values: l.values, colour: COLOURS[i % COLOURS.length] }))}
          fmtY={(n) => n.toFixed(0)}
          zero={100}
          label={`Share indexes, rebased to 100 at the start of the period`}
        />
      )}
      {cp === '5y' && picked.some((s) => !(s in long)) && <p className="muted small">Loading five years…</p>}
      <Help label="Choosing these">Choose these in the sheet with the <code>market_indexes</code> setting, e.g. <code>NZX 50 (^NZ50), S&amp;P 500 (^GSPC), NZD/USD (NZDUSD=X)</code>, using Yahoo Finance symbols.</Help>
    </section>
    <section className="card" hidden={hideAll}>
      <MarketExtras cfg={cfg} hs={hs} rows={rowMoves} fx={fx} holdings={holdings} fmt={fmt} vix={mood} notes={companyNotes} tab={tab} onTab={onTab} lookItems={lookItems} />
    </section>
    </>
  );
}

/** A tile colour from a move: green up, red down, stronger with size (±3% is full). */
export function heat(move: number | null, full = 0.03): string {
  if (move == null || !Number.isFinite(move)) return 'var(--grid)';
  const a = Math.min(1, Math.abs(move) / full);
  return `color-mix(in srgb, ${move >= 0 ? 'var(--good)' : 'var(--bad)'} ${Math.round(25 + 60 * a)}%, var(--card))`;
}

/** The company table for the Companies card: one row per company, tap to open its drill-down. */
export function companyRows(cs: ResearchCompany[]): MoveRowDef[] {
  return cs.map((c) => {
    if (c.unlisted) return { key: c.name, label: c.name, sub: 'private', symbol: '', country: c.country, empty: 'Not listed: no share price' };
    const symbol = c.ticker ? priceSymbol(c.ticker, c.country) : '';
    return { key: c.name, label: c.name, sub: symbol || undefined, symbol, name: symbol ? undefined : c.name, fallback: symbol ? c.name : undefined, country: c.country };
  });
}
