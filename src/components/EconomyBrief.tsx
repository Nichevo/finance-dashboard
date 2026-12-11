/**
 * Companies → Economy as a brief that never folds: what's worth knowing now, the next two weeks,
 * and the figures as small tiles. A tile opens its own page with the chart, the history and the
 * detail tables that used to sit in the folding cards.
 */
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { fredSeries } from '../data/econData';
import { priceHistory } from '../data/companyData';
import type { EconDate, EconKey, Figure, Obs } from '../model/economy';
import { COMMODITY_WHY, DEFAULT_COMMODITIES, IMF_INDICATORS, countryTable, figure, figureText, imfYears, indicatorsFor, ocrPath, rankText, readGdt, readLabelled, readOcrTrack, shape, trendText } from '../model/economy';
import type { BriefSeries, Highlight } from '../model/econBrief';
import { BRIEF_ASSUMPTIONS, calendarHighlights, dayLabel, flagFor, lastYears, levelsFromChanges, moveSize, nextFor, pickHighlights, rangeOver, relDay, seriesFromIndicator, seriesHighlights } from '../model/econBrief';
import type { MarketMoves } from '../model/markets';
import { marketMoves, readMarkets } from '../model/markets';
import type { PriceHistory } from '../model/price';
import type { MoodInfo } from '../model/marketView';
import type { Assumptions } from '../model/scenario';
import { defaultsOf, sanitise } from '../model/scenario';
import { AssumptionControls } from './AssumptionControls';
import { Commodities, EconCalendar, NzEconomy, WorldTable, useImf } from './EconomyView';
import { Help } from './Fold';
import { LineChart } from './LineChart';
import { p1 } from './investUi';

const today = () => new Date().toISOString().slice(0, 10);
const SERIES_KEYS: EconKey[] = ['nz_3m', 'nz_10y', 'us_10y', 'nz_unemp', 'nz_cpi', 'nz_gdp', 'nz_house', 'us_cpi', 'us_fed', 'us_jobs', 'us_unemp'];

// ── Thresholds, kept per device ───────────────────────────────────────────────

const KEY = 'fd.brief.v1';
function loadA(): Assumptions {
  try { return sanitise(BRIEF_ASSUMPTIONS, { ...defaultsOf(BRIEF_ASSUMPTIONS), ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Assumptions) }); } catch { return defaultsOf(BRIEF_ASSUMPTIONS); }
}
function useBriefAssumptions(): [Assumptions, (k: string, v: number) => void, () => void] {
  const [a, setA] = useState<Assumptions>(loadA);
  const save = (n: Assumptions) => { setA(n); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch { /* this visit only */ } };
  return [a, (k, v) => save({ ...a, [k]: v }), () => save(defaultsOf(BRIEF_ASSUMPTIONS))];
}

// ── Data ──────────────────────────────────────────────────────────────────────

/** Every FRED series the tab uses, shaped as shown (e.g. house prices as a yearly change), once `on`. */
function useSeries(settings: Record<string, string>, on: boolean): Partial<Record<EconKey, Obs[] | null>> | null {
  const inds = useMemo(() => indicatorsFor(settings), [settings]);
  const [out, setOut] = useState<Partial<Record<EconKey, Obs[] | null>> | null>(null);
  const key = SERIES_KEYS.map((k) => inds[k].series).join(',');
  useEffect(() => {
    if (!on) return;
    let live = true;
    Promise.all(SERIES_KEYS.map((k) => fredSeries(inds[k].series).then((o) => [k, o.length ? shape(inds[k], o) : null] as const, () => [k, null] as const)))
      .then((pairs) => live && setOut(Object.fromEntries(pairs)));
    return () => { live = false; };
  }, [key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

function useHistories(symbols: string[], on: boolean): Record<string, PriceHistory | null> | null {
  const [out, setOut] = useState<Record<string, PriceHistory | null> | null>(null);
  const key = symbols.join(',');
  useEffect(() => {
    if (!on || !symbols.length) return;
    let live = true;
    Promise.all(symbols.map((s) => priceHistory(s, '1y').then((h) => [s, h] as const, () => [s, null] as const))).then((pairs) => live && setOut(Object.fromEntries(pairs)));
    return () => { live = false; };
  }, [key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

/** Monthly-spaced closes (about every 21 trading days, newest last). */
const monthly = (h: PriceHistory) => { const out: number[] = []; for (let i = h.closes.length - 1; i >= 0; i -= 21) out.unshift(h.closes[i]); return out; };

// ── Tiles ─────────────────────────────────────────────────────────────────────

type Group = 'Rates' | 'NZ economy' | 'Trade and prices' | 'World';
const GROUPS: Group[] = ['Rates', 'NZ economy', 'Trade and prices', 'World'];

interface Tile {
  id: string;
  group: Group;
  label: string;
  value: string;
  sub: string;
  tone?: 'good' | 'bad' | '';
  /** For the sparkline and the page's chart. */
  obs?: Obs[];
  band?: [number, number];
  why: string;
  source: string;
  /** Calendar key for "next figure". */
  calKey?: string;
  unit?: string;
  /** Extra lines on its page. */
  facts?: [string, string][];
}

const signed = (d: number, digits = 2) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(digits)}`;

function Spark({ obs, band, tone }: { obs: Obs[]; band?: [number, number]; tone?: string }) {
  const v = obs.map((o) => o.value);
  if (v.length < 2) return null;
  const lo = Math.min(...v, ...(band ?? [])), hi = Math.max(...v, ...(band ?? [])), r = hi - lo || 1;
  const y = (x: number) => 23 - ((x - lo) / r) * 20;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * 100).toFixed(1)},${y(x).toFixed(1)}`).join(' ');
  return (
    <svg className={`spark ${tone ?? ''}`} viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
      {band && <rect x="0" width="100" y={y(band[1])} height={Math.max(0, y(band[0]) - y(band[1]))} className="spark-band" />}
      <polyline points={pts} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const TAG_CLASS: Record<Highlight['kind'], string> = { changed: 'hl-changed', unusual: 'hl-unusual', streak: 'hl-streak', next: 'hl-next' };

function TileCard({ t, flag, onOpen }: { t: Tile; flag: Highlight | null; onOpen: () => void }) {
  return (
    <button type="button" className={`econ-tile${flag ? ` flagged ${TAG_CLASS[flag.kind]}` : ''}`} onClick={onOpen} title={t.why}>
      <span className="econ-tile-name">{t.label}</span>
      <span className="econ-tile-value">{t.value}{flag && <i className={`hl-tag ${TAG_CLASS[flag.kind]}`}>{flag.tag}</i>}</span>
      <span className={`econ-tile-sub ${t.tone ?? ''}`}>{t.sub}</span>
      {t.obs && t.obs.length > 1 && <Spark obs={lastYears(t.obs, 2)} band={t.band} tone={flag?.kind === 'unusual' ? 'bad' : flag?.kind === 'streak' ? 'good' : ''} />}
    </button>
  );
}

// ── The tab ───────────────────────────────────────────────────────────────────

export function EconomyBrief({ econCfg, calendar, ocr, vix, ratesExtra, on }: {
  econCfg: Record<string, string>; calendar: EconDate[]; ocr: { rate: number | null; next: string };
  vix: MoodInfo | null; ratesExtra: ReactNode; on: boolean;
}) {
  const now = today();
  const [a, setA, resetA] = useBriefAssumptions();
  const [page, setPage] = useState<string | null>(null);
  const [tuning, setTuning] = useState(false);
  const inds = useMemo(() => indicatorsFor(econCfg), [econCfg]);
  const series = useSeries(econCfg, on);
  const comms = useMemo(() => readMarkets(econCfg.commodities?.trim() || DEFAULT_COMMODITIES), [econCfg.commodities]);
  const hists = useHistories(comms.map((c) => c.symbol), on);
  const imf = useImf(on);
  const years = imfYears(now);
  const gdt = readGdt(econCfg.gdt);
  const mortgages = readLabelled(econCfg.mortgage_rates);
  const track = readOcrTrack(econCfg.ocr_track);

  const fig = (k: EconKey): Figure | null => (series?.[k] ? figure({ ...inds[k], make: 'level' }, series[k], now) : null);
  const figText = (k: EconKey) => { const f = fig(k); if (!f) return series ? '–' : '…'; return figureText(f); };
  const subOf = (k: EconKey) => { const f = fig(k); if (!f) return series ? 'No figure' : 'Loading…'; const tr = trendText(f); return `${f.period}${f.stale ? ' (old)' : ''}${tr ? ` · ${tr}` : ''}`; };

  // NZ minus US 10-year, month by month.
  const gap = useMemo(() => {
    const nz = series?.nz_10y, us = series?.us_10y;
    if (!nz || !us) return null;
    const m = new Map(us.map((o) => [o.date, o.value]));
    return nz.filter((o) => m.has(o.date)).map((o) => ({ date: o.date, value: o.value - m.get(o.date)! }));
  }, [series]);
  const dairy = useMemo(() => {
    if (gdt.length < 2) return null;
    const lv = levelsFromChanges(gdt.map((g) => g.change));
    const dates = ['', ...[...gdt].reverse().map((g) => g.date)];
    return lv.map((value, i) => ({ date: dates[i] || gdt[gdt.length - 1].date, value })).slice(1);
  }, [gdt]);

  const tiles: Tile[] = useMemo(() => {
    const t: Tile[] = [];
    const fredTile = (k: EconKey, group: Group, extra: Partial<Tile> = {}): Tile => ({
      id: k, group, label: inds[k].label.replace(' (monthly)', ''), value: figText(k), sub: subOf(k), obs: series?.[k] ?? undefined, why: inds[k].why, source: `FRED series ${inds[k].series}`, calKey: k, ...extra,
    });
    // Rates
    t.push({ id: 'ocr', group: 'Rates', label: 'Cash rate (OCR)', value: ocr.rate != null ? `${ocr.rate.toFixed(2)}%` : '–',
      sub: ocr.rate == null ? 'Add the ocr setting' : track.length ? ocrPath(ocr.rate, track).replace(/^The RBNZ's own track has it /, 'RBNZ track: ').replace(/^The RBNZ expects to /, 'RBNZ expects to ') : ocr.next ? `Next decision ${dayLabel(ocr.next, now)}` : '',
      why: 'The RBNZ\'s official cash rate. Floating and short fixed mortgage rates follow it.', source: 'Your sheet (ocr, ocr_next and ocr_track settings)', calKey: 'ocr',
      facts: track.map((x) => [`RBNZ track ${x.period}`, `${x.rate.toFixed(2)}%`] as [string, string]) });
    if (mortgages.length) t.push({ id: 'mortgage', group: 'Rates', label: `Mortgage ${mortgages[0].label.toLowerCase()}`, value: `${mortgages[0].value.toFixed(2)}%`,
      sub: mortgages.slice(1, 3).map((m) => `${m.label} ${m.value.toFixed(2)}%`).join(' · '), why: 'Bank mortgage rates, from your sheet (no free source carries them).', source: 'Your sheet (mortgage_rates setting)',
      facts: mortgages.map((m) => [m.label, `${m.value.toFixed(2)}%`] as [string, string]) });
    t.push(fredTile('nz_10y', 'Rates', { label: 'NZ 10-year rate' }));
    if (gap?.length) {
      const g = gap[gap.length - 1], p = gap[gap.length - 2];
      t.push({ id: 'gap', group: 'Rates', label: 'NZ minus US 10-year', value: signed(g.value), sub: p ? `${Math.abs(g.value - p.value) < 0.05 ? 'about the same as' : g.value > p.value ? 'wider than' : 'narrower than'} the month before` : '',
        obs: gap, why: 'A bigger gap in NZ\'s favour tends to support the NZ dollar.', source: 'FRED (NZ and US 10-year rates)', unit: ' points' });
    }
    // NZ economy
    t.push(fredTile('nz_unemp', 'NZ economy'));
    t.push(fredTile('nz_cpi', 'NZ economy', { band: [1, 3] }));
    t.push(fredTile('nz_gdp', 'NZ economy'));
    t.push(fredTile('nz_house', 'NZ economy'));
    // Trade and prices
    if (gdt.length) {
      const run = gdt.length >= 3 ? (gdt.slice(0, 3).reduce((x, g) => x * (1 + g.change / 100), 1) - 1) * 100 : null;
      t.push({ id: 'dairy', group: 'Trade and prices', label: 'Dairy auctions (GDT)', value: `${gdt[0].change > 0 ? '+' : ''}${gdt[0].change.toFixed(1)}%`, tone: gdt[0].change > 0 ? 'good' : gdt[0].change < 0 ? 'bad' : '',
        sub: `${dayLabel(gdt[0].date, now)}${run != null ? ` · ${run > 0 ? '+' : ''}${run.toFixed(1)}% over 3` : ''}`, obs: dairy ?? undefined,
        why: 'Dairy is NZ\'s biggest export: it moves the NZ dollar and farm incomes.', source: 'Your sheet (gdt setting)', calKey: 'gdt',
        facts: gdt.slice(0, 6).map((g) => [dayLabel(g.date, now), `${g.change > 0 ? '+' : ''}${g.change.toFixed(1)}%`] as [string, string]) });
    }
    for (const c of comms) {
      const h = hists?.[c.symbol];
      const mv: MarketMoves | null = h ? marketMoves(h) : null;
      t.push({ id: `c:${c.symbol}`, group: 'Trade and prices', label: c.label, value: mv ? `US$${mv.last >= 100 ? Math.round(mv.last).toLocaleString() : mv.last.toFixed(2)}` : hists ? '–' : '…',
        sub: mv?.month != null ? `${p1(mv.month, true)} this month` : '', tone: '', obs: h ? h.dates.map((d, i) => ({ date: d, value: h.closes[i] })) : undefined,
        why: COMMODITY_WHY[c.symbol] ?? 'Futures price in US dollars.', source: `Futures price (${c.symbol})`,
        facts: mv ? ([['Week', p1(mv.week, true)], ['Month', p1(mv.month, true)], ['Year', p1(mv.year, true)]] as [string, string][]) : [] });
    }
    // World
    t.push(fredTile('us_cpi', 'World'));
    t.push(fredTile('us_fed', 'World', { label: 'US Fed rate' }));
    if (vix?.vix != null) {
      const word = vix.vixLow != null && vix.vix < vix.vixLow ? 'calm' : vix.vixHigh != null && vix.vix > vix.vixHigh ? 'nervous' : 'normal';
      t.push({ id: 'vix', group: 'World', label: 'Market mood (VIX)', value: `${vix.vix.toFixed(1)} ${word}`, tone: word === 'nervous' ? 'bad' : word === 'calm' ? 'good' : '',
        sub: vix.vixLow != null && vix.vixHigh != null ? `usual ${vix.vixLow.toFixed(0)}–${vix.vixHigh.toFixed(0)}` : '', why: 'How much movement US share options expect over the next month. High means nervous markets.', source: 'Yahoo (^VIX)' });
    }
    if (imf) {
      const rows = countryTable(imf, years);
      const nz = rows.find((r) => r.code === 'NZL');
      const v = nz?.values[IMF_INDICATORS[0].ind]?.[years[1]];
      if (v != null) t.push({ id: 'imf', group: 'World', label: `NZ growth ${years[1]} (IMF)`, value: `${v.toFixed(1)}%`, sub: rankText(rows, IMF_INDICATORS[0].ind, years[1]) ? `${rankText(rows, IMF_INDICATORS[0].ind, years[1])} of ${rows.length} countries` : '',
        why: 'The IMF\'s forecast for NZ\'s economic growth, against similar countries.', source: 'IMF World Economic Outlook (April and October)' });
    }
    return t;
  }, [series, hists, imf, gap, dairy, ocr.rate, ocr.next, econCfg]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlights from every series, the calendar and the commodities.
  const allHighlights = useMemo(() => {
    const h: Highlight[] = [];
    const add = (s: BriefSeries | null) => { if (s && s.obs.length > 2) h.push(...seriesHighlights(s, a)); };
    for (const k of ['nz_unemp', 'nz_cpi', 'nz_gdp', 'nz_house', 'nz_3m', 'nz_10y', 'us_cpi', 'us_unemp'] as EconKey[]) {
      const o = series?.[k];
      if (o) add(seriesFromIndicator(inds[k], o, k === 'nz_cpi' ? { band: [1, 3], bandName: 'RBNZ\'s 1–3% target' } : { label: inds[k].label.replace(/ \((quarter|year|monthly)\)$/, '') }));
    }
    if (gap) h.push(...seriesHighlights({ id: 'gap', label: 'NZ minus US 10-year gap', obs: gap, unit: '', why: 'A bigger gap in NZ\'s favour tends to support the NZ dollar.' }, a).filter((x) => x.kind !== 'unusual'));
    if (dairy) h.push(...seriesHighlights({ id: 'dairy', label: 'Dairy prices', obs: dairy, unit: '', why: 'Dairy is NZ\'s biggest export: good for farm incomes and it tends to lift the NZ dollar.' }, { ...a, years: 999, bigMove: 999 }).map((x) => ({ ...x, title: x.title.replace(/times in a row/, 'auctions in a row') })));
    for (const c of comms) {
      const hh = hists?.[c.symbol];
      if (!hh) continue;
      const mv = marketMoves(hh), m = moveSize(monthly(hh));
      if (mv?.month != null && m && m.times >= Math.max(2, a.bigMove)) h.push({ kind: 'unusual', tag: 'Big move', id: `c:${c.symbol}`, title: `${c.label} ${mv.month > 0 ? 'up' : 'down'} ${p1(Math.abs(mv.month))} this month, a bigger move than usual`, why: COMMODITY_WHY[c.symbol] ?? '', score: 58 + Math.min(10, m.times * 2) });
    }
    h.push(...calendarHighlights(calendar, now, (d) => {
      if (d.key === 'ocr') return ocr.rate != null ? `Cash rate now ${ocr.rate.toFixed(2)}%${track.length ? `. ${ocrPath(ocr.rate, track)}` : ''}` : '';
      const f = d.key ? fig(d.key) : null;
      return f && !f.stale ? `Latest ${figureText(f)} (${f.period})` : '';
    }, a));
    return h;
  }, [series, gap, dairy, hists, calendar, a, ocr.rate]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = pickHighlights(allHighlights, a);
  const loading = on && (!series || !hists);

  const ahead = calendar.filter((d) => d.date >= now && d.date <= dayAfter(now, 14));
  const open = (id: string) => { setPage(id); setTimeout(() => { try { document.getElementById('econ-page')?.scrollIntoView({ block: 'start' }); } catch { /* old browsers */ } }, 30); };

  if (page) {
    const t = tiles.find((x) => x.id === page);
    return (
      <div id="econ-page" className="econ-page">
        <button type="button" className="link-btn" onClick={() => setPage(null)}>‹ Economy</button>
        {page === 'calendar' ? (
          <section className="econ-block"><h3>Coming up</h3><EconCalendar dates={calendar} figures={Object.fromEntries(SERIES_KEYS.map((k) => [k, fig(k)]))} ocr={ocr.rate} now={now} />
            <p className="muted small">Your companies' results and dividends are under Coming up on the Companies tab.</p></section>
        ) : t ? <IndicatorPage t={t} flag={flagFor(t.id, allHighlights)} next={t.calKey ? nextFor(t.calKey, calendar, now) : null} now={now}
          related={tiles.filter((x) => x.group === t.group && x.id !== t.id)} onOpen={open}
          extra={t.group === 'Rates' ? ratesExtra : t.group === 'NZ economy' ? <NzEconomy settings={econCfg} ocr={ocr.rate} on={on} stats={false} /> : t.group === 'Trade and prices' ? <Commodities settings={econCfg} on={on} /> : <WorldTable on={on} />} />
          : <p className="muted">That figure isn't available.</p>}
      </div>
    );
  }

  return (
    <div className="econ-brief">
      <div className="econ-top">
        <section className="econ-block" data-jump="Worth knowing">
          <h3>What's worth knowing <small className="muted">· {dayLabel(now, now)}</small></h3>
          {top.length ? top.map((h) => (
            <button type="button" key={h.title} className="hl-row" onClick={() => h.id && tiles.some((x) => x.id === h.id) && open(h.id)}>
              <i className={`hl-tag ${TAG_CLASS[h.kind]}`}>{h.tag}</i>
              <span><b>{h.title}</b><small>{h.why}</small></span>
            </button>
          )) : <p className="muted small">{loading ? 'Looking at the latest figures…' : 'Nothing stands out right now: no big releases in the last week or the next few days, and every figure is within its usual range.'}</p>}
          <div className="hl-tools">
            <button type="button" className="linkish small" aria-expanded={tuning} onClick={() => setTuning(!tuning)}>{tuning ? 'Done' : 'What counts as worth knowing'}</button>
          </div>
          {tuning && (
            <div className="hl-tune">
              <p className="small muted">Changed: a release or decision in the last few days. Unusual: highest or lowest in years, outside a target, or a much bigger move than usual. Streak: rises or falls in a row. Next: a big event in the next few days.</p>
              <AssumptionControls defs={BRIEF_ASSUMPTIONS} values={a} onChange={setA} />
              <button type="button" className="linkish small" onClick={resetA}>Back to the usual settings</button>
            </div>
          )}
        </section>
        <section className="econ-block econ-next" data-jump="Next 2 weeks">
          <h3>Next 2 weeks</h3>
          {ahead.length ? (
            <ul className="econ-timeline">
              {ahead.map((d) => {
                const f = d.key && d.key !== 'ocr' ? fig(d.key) : null;
                const n = Math.round((Date.parse(`${d.date}T00:00:00Z`) - Date.parse(`${now}T00:00:00Z`)) / 864e5);
                return (
                  <li key={d.date + d.title} className={d.big ? 'big' : ''}>
                    <span className="when"><b>{dayLabel(d.date, now).split(' ').slice(0, 2).join(' ')}</b><small className={n <= a.soonDays ? 'soon' : ''}>{relDay(d.date, now)}</small></span>
                    <span>{d.title.replace(/ \+ Monetary Policy Statement \(new forecasts\)/, ' and new forecasts')}
                      <small>{d.key === 'ocr' ? (ocr.rate != null ? `Now ${ocr.rate.toFixed(2)}%` : '') : f && !f.stale ? `Last ${figureText(f)} (${f.period})` : ''}</small></span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="muted small">Nothing in the next two weeks.</p>}
          <button type="button" className="linkish small" onClick={() => open('calendar')}>All dates and the last few days ›</button>
        </section>
      </div>
      {GROUPS.map((g) => {
        const list = tiles.filter((x) => x.group === g);
        if (!list.length) return null;
        return (
          <section key={g} className="econ-group" data-jump={g}>
            <h3 className="econ-group-head">{g}</h3>
            <div className="econ-tiles">{list.map((t) => <TileCard key={t.id} t={t} flag={top.find((h) => h.id === t.id) ?? null} onOpen={() => open(t.id)} />)}</div>
          </section>
        );
      })}
      <Help label="Where these come from">
        Stats NZ, RBNZ, OECD and BIS figures through FRED (a few weeks behind), the IMF World Economic Outlook, futures prices from Yahoo, and the
        <code> ocr</code>, <code>ocr_track</code>, <code>mortgage_rates</code>, <code>gdt</code> and <code>market_dates</code> settings in your sheet. Tap any figure for its chart and detail.
      </Help>
    </div>
  );
}

const dayAfter = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

// ── One figure's page ─────────────────────────────────────────────────────────

const SPANS: { label: string; years: number }[] = [{ label: '2Y', years: 2 }, { label: '5Y', years: 5 }, { label: '10Y', years: 10 }, { label: 'All', years: 0 }];

function IndicatorPage({ t, flag, next, now, related, onOpen, extra }: {
  t: Tile; flag: Highlight | null; next: EconDate | null; now: string; related: Tile[]; onOpen: (id: string) => void; extra: ReactNode;
}) {
  const [span, setSpan] = useState(5);
  const shown = t.obs ? lastYears(t.obs, span) : [];
  const vals = t.obs?.map((o) => o.value) ?? [];
  const yearAgo = t.obs && t.obs.length > 2 ? (() => { const d = dayAfter(t.obs[t.obs.length - 1].date, -365); return [...t.obs].reverse().find((o) => o.date <= d) ?? null; })() : null;
  const r5 = t.obs ? rangeOver(t.obs, 5) : null;
  const fmt = (v: number) => (t.unit === ' points' ? signed(v) : /^US\$/.test(t.value) ? v.toFixed(2) : t.id === 'dairy' ? v.toFixed(1) : t.id === 'us_jobs' ? `${Math.round(v)}k` : `${v.toFixed(Math.abs(v) < 10 ? 2 : 1)}%`);
  return (
    <>
      <section className="econ-block econ-head">
        <span className="muted small">{t.group}</span>
        <h3>{t.label}</h3>
        <div className="econ-big">{t.value}</div>
        <div className="small">{flag && <i className={`hl-tag ${TAG_CLASS[flag.kind]}`}>{flag.tag}</i>} <span className={t.tone ?? ''}>{t.sub}</span></div>
        {flag && <p className="small"><b>{flag.title}.</b></p>}
      </section>
      {t.obs && t.obs.length > 2 && (
        <section className="econ-block">
          <div className="segmented sort-switch" role="group" aria-label="Period">
            {SPANS.filter((s) => s.years === 0 || (t.obs!.length && Date.parse(t.obs![t.obs!.length - 1].date) - Date.parse(t.obs![0].date) > (s.years - 1) * 365 * 864e5)).map((s) => (
              <button key={s.label} aria-pressed={span === s.years} onClick={() => setSpan(s.years)}>{s.label}</button>
            ))}
          </div>
          <LineChart dates={shown.map((o) => o.date)} lines={[{ key: t.id, label: t.label, values: shown.map((o) => o.value), colour: flag?.kind === 'unusual' ? 'var(--bad)' : 'var(--accent)', bold: true }]}
            fmtY={fmt} height={220} label={`${t.label} over time`} zero={t.band ? undefined : Math.min(...vals) < 0 && Math.max(...vals) > 0 ? 0 : undefined} />
          {t.band && <p className="small muted">Target band {t.band[0]}–{t.band[1]}%.</p>}
        </section>
      )}
      <section className="econ-block">
        <h3>Why it matters</h3>
        <p className="small">{t.why}</p>
        <dl className="econ-facts">
          {yearAgo && <><dt>A year ago</dt><dd>{fmt(yearAgo.value)}</dd></>}
          {r5 && t.obs && t.obs.length > 8 && <><dt>Range over 5 years</dt><dd>{fmt(r5[0])} to {fmt(r5[1])}</dd></>}
          {(t.facts ?? []).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}
          {next && <><dt>Next</dt><dd>{dayLabel(next.date, now)} · {relDay(next.date, now)}</dd></>}
          <dt>Source</dt><dd>{t.source}</dd>
        </dl>
      </section>
      {related.length > 0 && (
        <section className="econ-block">
          <h3>Also in {t.group}</h3>
          <div className="chips">{related.map((r) => <button key={r.id} type="button" className="chip" onClick={() => onOpen(r.id)}>{r.label} <small>{r.value}</small></button>)}</div>
        </section>
      )}
      <section className="econ-block">{extra}</section>
    </>
  );
}
