/**
 * The economy cards inside Market update → More on the markets: the economic calendar, NZ economy,
 * NZ rates (added to Rates and mood), commodities and around the world. Each loads when opened.
 */
import { useEffect, useMemo, useState } from 'react';
import { fredSeries, imfIndicator } from '../data/econData';
import { priceHistory } from '../data/companyData';
import type { EconDate, EconKey, Figure, Obs } from '../model/economy';
import {
  BUILT_IN_UNTIL, COMMODITY_WHY, COUNTRIES, DEFAULT_COMMODITIES, IMF_INDICATORS, NZ_RATES, NZ_SNAPSHOT,
  countryTable, figure, figureText, gdtRun, imfYears, indicatorsFor, ocrPath, rankText, rateGap, readGdt, readLabelled, readOcrTrack, trendText,
} from '../model/economy';
import type { MarketMoves } from '../model/markets';
import { marketMoves, readMarkets } from '../model/markets';
import { nice, p1 } from './investUi';
import { Help } from './Fold';

const today = () => new Date().toISOString().slice(0, 10);
const cls = (x: number | null | undefined) => (x == null ? 'muted' : x > 0 ? 'good' : x < 0 ? 'bad' : '');

/** Figures for some indicators from FRED, loaded once `on`. Missing or failed ones are null. */
export function useFigures(keys: EconKey[], settings: Record<string, string>, on: boolean): Partial<Record<EconKey, Figure | null>> | null {
  const inds = useMemo(() => indicatorsFor(settings), [settings]);
  const [out, setOut] = useState<Partial<Record<EconKey, Figure | null>> | null>(null);
  const key = keys.map((k) => `${k}=${inds[k].series}`).join(',');
  useEffect(() => {
    if (!on || !keys.length) return;
    let live = true;
    Promise.all(keys.map((k) => fredSeries(inds[k].series).then((obs: Obs[]) => [k, figure(inds[k], obs, today())] as const, () => [k, null] as const)))
      .then((pairs) => live && setOut((prev) => ({ ...(prev ?? {}), ...Object.fromEntries(pairs) })));
    return () => { live = false; };
  }, [key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

/** IMF figures for every indicator in the country table, loaded once `on`. */
export function useImf(on: boolean): Record<string, Record<string, Record<string, number>>> | null {
  const [out, setOut] = useState<Record<string, Record<string, Record<string, number>>> | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const years = imfYears(today());
    Promise.all(IMF_INDICATORS.map((i) => imfIndicator(i.ind, COUNTRIES.map((c) => c.code), years).then((d) => [i.ind, d] as const, () => [i.ind, {}] as const)))
      .then((pairs) => live && setOut(Object.fromEntries(pairs)));
    return () => { live = false; };
  }, [on]);
  return out;
}

// ── Coming up: the economic calendar ──────────────────────────────────────────

const ago = (d: string, t: string) => Math.round((Date.parse(`${t}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 864e5);

/** Built-in rate decisions and US releases, plus the sheet's dates; just-released ones show their latest figure. */
export function EconCalendar({ dates, figures, ocr, now }: {
  dates: EconDate[]; figures: Partial<Record<EconKey, Figure | null>> | null; ocr: number | null; now: string;
}) {
  const past = dates.filter((d) => d.date < now), ahead = dates.filter((d) => d.date >= now);
  const latestText = (d: EconDate) => {
    if (d.key === 'ocr') return ocr != null ? `Cash rate now ${ocr.toFixed(2)}%` : '';
    const f = d.key ? figures?.[d.key] : null;
    if (!f || f.stale) return '';
    const tr = trendText(f);
    return `Latest ${figureText(f)} (${f.period}${tr ? `, ${tr}` : ''})`;
  };
  const row = (d: EconDate) => {
    const l = latestText(d);
    return (
      <li key={d.date + d.title}>
        <span className="muted">{nice(d.date)}</span>
        <span>{d.big ? <b>{d.title}</b> : d.title}{l && <small className="muted"> · {l}</small>}</span>
      </li>
    );
  };
  return (
    <>
      {ahead.length ? <ul className="key-dates">{ahead.map(row)}</ul> : <p className="muted small">No dates in the next 30 days.</p>}
      {past.length > 0 && (
        <>
          <h4 className="small muted">Last few days</h4>
          <ul className="key-dates">{past.reverse().map((d) => ({ ...d, title: `${d.title} (${ago(d.date, now)}d ago)` })).map(row)}</ul>
        </>
      )}
      <Help>
        Rate decisions (RBNZ, RBA, US Fed) and US inflation and jobs are built in, on the NZ date they land, until {nice(BUILT_IN_UNTIL)}.
        Add NZ and Australian releases with the <code>market_dates</code> setting or Company notes rows with Company <code>Economy</code> and Kind <code>Upcoming</code>.
      </Help>
    </>
  );
}

// ── NZ economy ────────────────────────────────────────────────────────────────

function FigureStat({ f, label }: { f: Figure | null | undefined; label: string }) {
  if (f === undefined) return <div className="stat"><span>{label}</span><b className="muted">…</b></div>;
  if (!f || f.stale) return <div className="stat"><span>{label}</span><b className="muted">–</b><small className="muted">{f ? `Last figure ${f.period}` : 'No figure'}</small></div>;
  const tr = trendText(f);
  return (
    <div className="stat" title={f.why}>
      <span>{label}</span>
      <b>{figureText(f)}</b>
      <small className="muted">{f.period}{tr ? ` · ${tr}` : ''}{f.yearAgo != null ? ` · year ago ${figureText({ value: f.yearAgo, unit: f.unit })}` : ''}</small>
    </div>
  );
}

/** NZ in figures: inflation, unemployment, growth, house prices; the IMF's forecasts; the RBNZ's own cash rate track. */
export function NzEconomy({ settings, ocr, on, stats = true }: { settings: Record<string, string>; ocr: number | null; on: boolean; stats?: boolean }) {
  const figs = useFigures(stats ? NZ_SNAPSHOT : [], settings, on);
  const imf = useImf(on);
  const years = imfYears(today());
  const track = readOcrTrack(settings.ocr_track);
  const nz = imf ? countryTable(imf, years, COUNTRIES.filter((c) => c.code === 'NZL'))[0] : null;
  const fmt = (v: number | null | undefined) => (v == null ? '–' : `${v.toFixed(1)}%`);
  return (
    <>
      {stats && (
        <div className="glance-stats">
          {NZ_SNAPSHOT.map((k) => <FigureStat key={k} f={figs ? figs[k] ?? null : undefined} label={indicatorsFor(settings)[k].label} />)}
        </div>
      )}
      {nz && IMF_INDICATORS.slice(0, 3).some((i) => nz.values[i.ind][years[1]] != null) && (
        <table className="moves">
          <caption className="small muted">IMF forecasts for NZ</caption>
          <thead><tr><th />{years.map((y, i) => <th key={y} className="num">{y}{i > 0 ? <small>forecast</small> : null}</th>)}</tr></thead>
          <tbody>
            {IMF_INDICATORS.slice(0, 3).map((i) => (
              <tr key={i.ind}><th scope="row">{i.label}</th>{years.map((y) => <td key={y} className="num">{fmt(nz.values[i.ind][y])}</td>)}</tr>
            ))}
          </tbody>
        </table>
      )}
      {track.length > 0 && <p className="small">{ocrPath(ocr, track) || `RBNZ cash rate track: ${track.map((t) => `${t.period} ${t.rate.toFixed(2)}%`).join(', ')}.`}</p>}
      <Help>
        From FRED (St. Louis Fed copies of Stats NZ, OECD and BIS figures, a few weeks behind) and the IMF World Economic Outlook.
        {!track.length && <> Add the <code>ocr_track</code> setting (e.g. <code>2027-03 2.25; 2027-12 2.5</code>) (or a Company notes row with Kind <code>OCR track</code>) for the RBNZ's own cash rate forecast.</>}
      </Help>
    </>
  );
}

// ── NZ rates (inside Rates and mood) ──────────────────────────────────────────

export function NzRates({ settings, on }: { settings: Record<string, string>; on: boolean }) {
  const figs = useFigures([...NZ_RATES, 'us_10y'], settings, on);
  const mortgages = readLabelled(settings.mortgage_rates);
  const gap = rateGap(figs?.nz_10y ?? null, figs?.us_10y ?? null);
  const row = (k: EconKey, label: string) => {
    const f = figs?.[k];
    const d = f && f.prev != null ? f.value - f.prev : null;
    return (
      <tr key={k} title={f?.why}>
        <th scope="row">{label}<small className="muted">{f ? `${f.period}${f.stale ? ' (old)' : ''}` : ''}</small></th>
        <td className="num">{f ? `${f.value.toFixed(2)}%` : figs ? '–' : '…'}</td>
        <td className={`num ${cls(d)}`}>{d != null ? `${d > 0 ? '+' : ''}${d.toFixed(2)} pts` : '–'}</td>
      </tr>
    );
  };
  return (
    <>
      <table className="moves">
        <thead><tr><th /><th className="num">Now</th><th className="num">Month</th></tr></thead>
        <tbody>
          {row('nz_3m', 'NZ 3-month rate')}
          {row('nz_10y', 'NZ 10-year government rate')}
          {mortgages.map((m) => <tr key={m.label}><th scope="row">Mortgage: {m.label}</th><td className="num">{m.value.toFixed(2)}%</td><td className="num muted">–</td></tr>)}
        </tbody>
      </table>
      {gap && (
        <p className="small">NZ 10-year minus US 10-year ({gap.period}): <b>{gap.gap > 0 ? '+' : ''}{gap.gap.toFixed(2)} points</b>
          {gap.prev != null && Math.abs(gap.gap - gap.prev) >= 0.05 ? ` (${gap.gap > gap.prev ? 'wider' : 'narrower'} than the month before)` : ''}.
          {' '}A bigger gap in NZ's favour tends to support the NZ dollar.</p>
      )}
      {!mortgages.length && <p className="muted small">Add the <code>mortgage_rates</code> setting (e.g. <code>Floating 6.1; 1 year 4.9; 2 years 5.0</code>) or a Company notes row (Company <code>Economy</code>, Kind <code>Mortgage rates</code>) to see bank mortgage rates here: there's no free source for them.</p>}
    </>
  );
}

// ── Commodities ───────────────────────────────────────────────────────────────

export function Commodities({ settings, on }: { settings: Record<string, string>; on: boolean }) {
  const list = useMemo(() => readMarkets(settings.commodities?.trim() || DEFAULT_COMMODITIES), [settings.commodities]);
  const [moves, setMoves] = useState<Record<string, MarketMoves | null> | null>(null);
  const key = list.map((m) => m.symbol).join(',');
  useEffect(() => {
    if (!on || !list.length) return;
    let live = true;
    Promise.all(list.map((m) => priceHistory(m.symbol, '1y').then((h) => [m.symbol, h ? marketMoves(h) : null] as const, () => [m.symbol, null] as const)))
      .then((pairs) => live && setMoves(Object.fromEntries(pairs)));
    return () => { live = false; };
  }, [key, on]); // eslint-disable-line react-hooks/exhaustive-deps
  const gdt = readGdt(settings.gdt);
  const g3 = gdtRun(gdt, 3);
  return (
    <>
      {gdt.length > 0 && (
        <p className="small">
          <b>Dairy (Global Dairy Trade):</b> <span className={cls(gdt[0].change)}>{gdt[0].change > 0 ? '+' : ''}{gdt[0].change.toFixed(1)}%</span> at the {nice(gdt[0].date)} auction
          {g3 != null ? <>, <span className={cls(g3)}>{g3 > 0 ? '+' : ''}{g3.toFixed(1)}%</span> over the last three</> : null}.
          <span className="muted"> Dairy is NZ's biggest export: it moves the NZ dollar and farm incomes.</span>
        </p>
      )}
      <table className="moves">
        <thead><tr><th /><th className="num">Week</th><th className="num">Month</th><th className="num">Year</th></tr></thead>
        <tbody>
          {list.map((m) => {
            const mv = moves?.[m.symbol];
            return (
              <tr key={m.symbol} title={COMMODITY_WHY[m.symbol]}>
                <th scope="row">{m.label}{COMMODITY_WHY[m.symbol] && <small className="muted">{COMMODITY_WHY[m.symbol]}</small>}</th>
                {(['week', 'month', 'year'] as const).map((p) => <td key={p} className={`num ${cls(mv?.[p])}`}>{mv ? p1(mv[p], true) : moves ? '–' : '…'}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
      <Help>
        Futures prices in US dollars. {!gdt.length && <>Add the <code>gdt</code> setting (auction dates and the price index change, e.g. <code>2026-12-02 +1.5; 2026-11-18 -0.8</code>) or Company notes rows (Company <code>Economy</code>, Kind <code>Dairy auction</code>) for dairy. </>}
        The <code>commodities</code> setting changes the list (same format as <code>market_indexes</code>).
      </Help>
    </>
  );
}

// ── Around the world (IMF) ────────────────────────────────────────────────────

export function WorldTable({ on }: { on: boolean }) {
  const imf = useImf(on);
  const years = imfYears(today());
  const [ind, setInd] = useState(IMF_INDICATORS[0].ind);
  if (!imf) return <p className="muted small">Loading…</p>;
  const rows = countryTable(imf, years);
  if (!rows.some((r) => Object.values(r.values).some((v) => Object.values(v).some((x) => x != null)))) return <p className="muted small">The IMF didn't answer. Try again later.</p>;
  const label = IMF_INDICATORS.find((i) => i.ind === ind)!;
  const rank = rankText(rows, ind, years[1]);
  return (
    <>
      <div className="segmented sort-switch" role="group" aria-label="Figure">
        {IMF_INDICATORS.map((i) => <button key={i.ind} aria-pressed={ind === i.ind} onClick={() => setInd(i.ind)}>{i.short}</button>)}
      </div>
      <table className="moves">
        <thead><tr><th />{years.map((y, i) => <th key={y} className="num">{y}{i > 0 ? <small>forecast</small> : null}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.code} className={r.code === 'NZL' ? 'mine' : undefined}>
              <th scope="row">{r.code === 'NZL' ? <b>{r.label}</b> : r.label}</th>
              {years.map((y) => { const v = r.values[ind][y]; return <td key={y} className="num">{v == null ? '–' : `${v.toFixed(ind === 'GGXWDG_NGDP' ? 0 : 1)}%`}</td>; })}
            </tr>
          ))}
        </tbody>
      </table>
      {rank && <p className="small">{label.label} {years[1]}: NZ is <b>{rank}</b> of these {rows.length}.</p>}
      <p className="muted small">IMF World Economic Outlook (updated April and October). The latest year can still be an estimate.</p>
    </>
  );
}
