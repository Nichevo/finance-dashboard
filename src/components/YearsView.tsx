/**
 * Investments → Companies → Years: the long story behind today's numbers.
 * - "Where this year sits": every calendar year of a market stacked in return bands, this year outlined.
 * - "Year by year": markets and commodities ranked best to worst each year; tap a name to follow it.
 * Yearly returns come from each market's whole monthly price history (see data/yearsData.ts),
 * plus any series in the sheet's optional `yearlyreturns` tab.
 */
import { useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import { readMarkets } from '../model/markets';
import { defaultsOf, sanitise } from '../model/scenario';
import type { Assumptions } from '../model/scenario';
import type { YearReturn } from '../model/yearlyReturns';
import {
  DEFAULT_YEARS_COMPARE, DEFAULT_YEARS_MARKETS, YEARS_ASSUMPTIONS, bandIndex, bands, inNzd, leadCount, nzdPair, quilt, readYearlyTab, yearStory,
} from '../model/yearlyReturns';
import { useYearly } from '../data/yearsData';
import { AssumptionControls } from './AssumptionControls';
import { Block, Help } from './Fold';

const KEY = 'fd.years.settings.v1';
const PICK_KEY = 'fd.years.market';
/** Indexes Yahoo gives with dividends added back in; the rest are price only. */
const WITH_DIVIDENDS = new Set(['^NZ50']);

type Series = { key: string; name: string; rows: YearReturn[]; currency: string; sheet?: boolean; long?: { added: number; from: number | null } };

function readA(): Assumptions {
  try { return sanitise(YEARS_ASSUMPTIONS, { ...defaultsOf(YEARS_ASSUMPTIONS), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Assumptions) }); } catch { return defaultsOf(YEARS_ASSUMPTIONS); }
}
const pct = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x).toFixed(1)}%`;
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** Red to grey to green by return; ±40% is full strength, within ±2% is grey. */
export function yearHeat(ret: number): string {
  if (Math.abs(ret) < 2) return 'var(--grid)';
  const a = Math.min(1, Math.abs(ret) / 40);
  return `color-mix(in srgb, ${ret > 0 ? 'var(--good)' : 'var(--bad)'} ${Math.round(14 + 56 * a)}%, var(--card))`;
}

export function YearsView({ cfg, grid, hidden }: { cfg: AppConfig; grid?: string[][]; hidden: boolean }) {
  const [on, setOn] = useState(false);
  const [a, setA0] = useState<Assumptions>(readA);
  const setA = (k: string, v: number) => {
    const n = sanitise(YEARS_ASSUMPTIONS, { ...a, [k]: v });
    setA0(n);
    try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* this visit only */ }
  };
  const [nzd, setNzd] = useState(false);
  const stackList = useMemo(() => readMarkets(cfg.settings.years_markets || DEFAULT_YEARS_MARKETS).filter((m) => !m.rate), [cfg.settings.years_markets]);
  const compareList = useMemo(() => readMarkets(cfg.settings.years_compare || DEFAULT_YEARS_COMPARE).filter((m) => !m.rate), [cfg.settings.years_compare]);
  const sheet = useMemo(() => readYearlyTab(grid), [grid]);

  const symbols = useMemo(() => [...stackList, ...compareList].map((m) => m.symbol), [stackList, compareList]);
  const got = useYearly(symbols, on);
  const pairs = useMemo(() => (nzd ? Object.values(got.data).map((d) => nzdPair(d?.currency ?? '')).filter(Boolean) : []), [nzd, got.data]);
  const fx = useYearly(pairs, on && nzd);

  const series = (list: typeof stackList): Series[] => [
    ...list.flatMap((m) => {
      const d = got.data[m.symbol];
      if (!d?.rows.length) return [];
      if (!nzd || !nzdPair(d.currency)) return [{ key: m.symbol, name: m.label, rows: d.rows, currency: d.currency, long: d.long }];
      const f = fx.data[nzdPair(d.currency)];
      return f?.rows.length ? [{ key: m.symbol, name: m.label, rows: inNzd(d.rows, f.rows), currency: 'NZD' }] : [];
    }),
    ...sheet.map((s) => ({ key: `sheet:${s.name}`, name: s.name, rows: s.rows, currency: '', sheet: true })),
  ];
  const stack = series(stackList);
  const compare = series(compareList);
  const waiting = got.loading > 0 || fx.loading > 0;
  const failed = symbols.filter((s) => got.errors[s]);

  const currency = (
    <div className="segmented yr-seg" role="group" aria-label="Currency">
      <button aria-pressed={!nzd} onClick={() => setNzd(false)}>Local</button>
      <button aria-pressed={nzd} onClick={() => setNzd(true)}>In NZD</button>
    </div>
  );
  const status = (n: number) => (n ? null : waiting ? <p className="muted small">Loading yearly returns…</p>
    : <p className="muted small">{failed.length ? `No price history came back (${got.errors[failed[0]]}).` : 'No yearly returns yet.'}</p>);

  return (
    <div hidden={hidden} className="yr-grid">
      <Block title="Where this year sits" hidden={hidden} onOpen={() => setOn(true)}>
        {() => <>{currency}{status(stack.length) ?? <Stack list={stack} a={a} nzd={nzd} />}</>}
      </Block>
      <Block title="Year by year" hidden={hidden}>
        {() => <>{currency}{status(compare.length) ?? <Quilt list={compare} count={a.quiltYears} />}</>}
      </Block>
      <Block title="Settings for this tab" size="full" hidden={hidden}>
        {() => (
          <>
            <AssumptionControls defs={YEARS_ASSUMPTIONS} values={a} onChange={setA} />
            <Help>
              Each year's return is its last close against the year before's, from the market's whole monthly history (Yahoo Finance, through this site).
              The S&P 500 goes back to 1872: years its price history doesn't reach come from Robert Shiller's public long-run data (December monthly averages, so a little different from closing prices). Share indexes are price only, so they leave out dividends (about 2 to 4% a year), except the NZX 50, which includes them.
              "In NZD" converts overseas markets with the NZ dollar's change against their currency that year, so it is the return a New Zealander got.
              The lists come from the sheet settings <code>years_markets</code> and <code>years_compare</code>; an optional <code>yearlyreturns</code> tab adds
              your own series (a Year column, then one column per series in percent, e.g. NZ cash or a KiwiSaver fund).
              "Highlight years from" marks the years from a year you choose, kept on this device only.
            </Help>
          </>
        )}
      </Block>
    </div>
  );
}

function Stack({ list, a, nzd }: { list: Series[]; a: Assumptions; nzd: boolean }) {
  const [want, setWant] = useState(() => { try { return localStorage.getItem(PICK_KEY) ?? ''; } catch { return ''; } });
  const [hl, setHl] = useState<'now' | 'recent' | 'since'>('now');
  const [pick, setPick] = useState<number | null>(null);
  const s = list.find((x) => x.key === want) ?? list[0];
  const choose = (k: string) => { setWant(k); setPick(null); try { localStorage.setItem(PICK_KEY, k); } catch { /* this visit only */ } };
  const width = a.band;
  const story = yearStory(s.rows, width);
  const picked = pick != null ? yearStory(s.rows, width, pick) : null;
  const bs = bands(s.rows, width);
  const latest = s.rows[s.rows.length - 1];
  const short = bs.length > 12;
  const dim = (y: number) => (hl === 'recent' ? y <= latest.year - a.recent : hl === 'since' ? y < a.since : false);
  const curIdx = bandIndex(latest.ret, width, -50, bs.length);
  const longNote = !nzd && s.long?.added ? ` ${s.long.added} years (from ${s.long.from}) from long-run monthly averages (Shiller), the rest from closing prices.` : '';
  const note = s.sheet ? 'From your sheet.' : `${WITH_DIVIDENDS.has(s.key) ? 'Includes dividends.' : 'Price only (no dividends).'}${nzd ? ' In NZ dollars, so only years with exchange rates.' : ''}${longNote}`;
  return (
    <div className="yr-stack">
      <div className="segmented yr-seg yr-markets" role="group" aria-label="Market">
        {list.map((x) => <button key={x.key} aria-pressed={x.key === s.key} onClick={() => choose(x.key)}>{x.name}</button>)}
      </div>
      {story && (
        <>
          <p className="yr-big"><b>{pct(story.ret)}</b> <span className="muted">{s.name} in {story.year}{story.partial ? ' so far' : ''}</span></p>
          {story.lines.map((l, i) => <p key={i} className="small yr-line">{l}</p>)}
          <div className="yr-facts">
            <div><b>{Math.round(story.upShare * 100)}%</b><span>of years were up</span></div>
            <div><b>{pct(story.median)}</b><span>typical year (median)</span></div>
            <div><b>{ordinal(story.rank)}</b><span>best of {story.of}</span></div>
          </div>
        </>
      )}
      <div className="segmented yr-seg" role="group" aria-label="Highlight">
        <button aria-pressed={hl === 'now'} onClick={() => setHl('now')}>This year</button>
        <button aria-pressed={hl === 'recent'} onClick={() => setHl('recent')}>Last {a.recent} years</button>
        {a.since > 0 && <button aria-pressed={hl === 'since'} onClick={() => setHl('since')}>Since {a.since}</button>}
      </div>
      <div className="yr-hist" style={{ ['--yr-cols' as string]: bs.length }}>
        <div className="yr-cols">
          {bs.map((b, i) => (
            <div key={b.from} className="yr-col">
              {b.rows.map((r) => (
                <button key={r.year} className={`yr-chip${r.partial ? ' now' : ''}${dim(r.year) ? ' dim' : ''}${pick === r.year ? ' pick' : ''}`}
                  style={{ background: r.partial ? undefined : yearHeat(b.from + width / 2) }} aria-label={`${r.year}: ${pct(r.ret)}`}
                  onClick={() => setPick(pick === r.year ? null : r.year)}>
                  {short ? `’${String(r.year).slice(2)}` : r.year}
                </button>
              ))}
              {i === curIdx && latest.partial && <div className="yr-flag">{latest.year}<br />so far</div>}
            </div>
          ))}
        </div>
        <div className="yr-axis">
          {bs.slice(1).map((b, i) => (short && (i + 1) % 4 !== 0 ? null
            : <span key={b.from} style={{ left: `${((i + 1) / bs.length) * 100}%` }} className={!short && i % 2 === 1 ? 'yr-odd' : ''}>{b.from > 0 ? '+' : ''}{b.from}%</span>))}
        </div>
      </div>
      <p className="small yr-tip">
        {picked ? <><b>{picked.year}{picked.partial ? ' so far' : ''}: {pct(picked.ret)}</b> <span className="muted">· {ordinal(picked.rank)} best of {picked.of} · tap again to clear</span></>
          : <span className="muted">Tap a year to see its return.</span>}
      </p>
      <p className="muted small">{s.rows.filter((r) => !r.partial).length} full years since {s.rows[0].year}. {note}</p>
    </div>
  );
}

function Quilt({ list, count }: { list: Series[]; count: number }) {
  const [sel, setSel] = useState<string | null>(null);
  const q = useMemo(() => quilt(list.map((s) => ({ name: s.name, rows: s.rows })), count), [list, count]);
  const rows = Math.max(0, ...q.map((y) => y.cells.length));
  const lead = sel ? leadCount(q, sel) : null;
  const scroller = (el: HTMLDivElement | null) => { if (el && !el.dataset.done) { el.scrollLeft = el.scrollWidth; el.dataset.done = '1'; } };
  return (
    <div className="yr-quilt-box">
      <p className="small">{lead ? <><b>{sel}</b> came top in {lead.top} of {lead.years} years ({lead.lastFive} of the last {Math.min(5, lead.years)}). Tap it again to clear.</> : 'Best at the top of each year. Tap a name to follow it.'}</p>
      <div className="yr-quilt-scroll" ref={scroller}>
        <div className="yr-quilt" style={{ gridTemplateRows: `auto repeat(${rows}, auto)` }}>
          {q.map((y) => [
            <div key={`h${y.year}`} className="yr-qh">{y.year}{y.cells.some((c) => c.partial) ? '*' : ''}</div>,
            ...y.cells.map((c) => (
              <button key={`${y.year}${c.name}`} className={`yr-qc${sel === c.name ? ' sel' : sel ? ' dim' : ''}`} style={{ background: yearHeat(c.ret) }}
                aria-label={`${y.year} ${c.name}: ${pct(c.ret)}`} onClick={() => setSel(sel === c.name ? null : c.name)}>
                <b>{c.name}</b><span>{Math.abs(c.ret) >= 1000 ? `${c.ret > 0 ? '+' : '−'}${Math.round(Math.abs(c.ret))}%` : pct(c.ret)}</span>
              </button>
            )),
            ...Array.from({ length: rows - y.cells.length }, (_, i) => <div key={`e${y.year}${i}`} />),
          ])}
        </div>
      </div>
      <div className="yr-legend small muted">
        <span>Worse</span>{[-40, -15, 0, 15, 40].map((r) => <i key={r} style={{ background: yearHeat(r) }} />)}<span>Better</span>
        {q.some((y) => y.cells.some((c) => c.partial)) && <span>· * so far this year</span>}
      </div>
    </div>
  );
}
