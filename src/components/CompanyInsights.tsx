import { useMemo, useState } from 'react';
import type { Financials } from '../model/company';
import type { CompanyEvent, CompanyNote, EventGroup, Marker } from '../model/events';
import { groupOf, noteSections } from '../model/events';
import { forecast, forecastDefs, history } from '../model/forecast';
import { defaultsOf, sanitise } from '../model/scenario';
import { AssumptionControls } from './AssumptionControls';
import type { ChartMarker } from './LineChart';
import { LineChart } from './LineChart';
import { Tile } from './investUi';
import { YearTable } from './YearTable';

const pct = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(1)}%`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Month and two-digit year, e.g. Mar 24. */
const shortDate = (d: string) => (d.length >= 7 ? `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}` : d);
export const dayMonthYear = (d: string) => (d.length >= 10 ? `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}` : d);

/** What's going on, what changed, outlook, risks and other views, from the company notes tab. */
export function CompanyNotes({ notes, follow }: { notes: CompanyNote[]; follow: boolean }) {
  const periods = useMemo(() => noteSections(notes), [notes]);
  const [older, setOlder] = useState(false);
  if (!periods.length) {
    if (!follow) return null;
    return (
      <>
        <h3>What's going on</h3>
        <p className="muted small">No notes yet. Notes from its annual reports and other sources go in the <code>Company notes</code> tab of the sheet after each report.</p>
      </>
    );
  }
  const [latest, ...rest] = periods;
  const by = [...new Set(notes.map((n) => n.by).filter(Boolean))];
  return (
    <>
      <h3>What's going on{latest.period ? <span className="muted small"> · {latest.period}</span> : null}</h3>
      <Period p={latest} />
      {rest.length > 0 && (
        <>
          <button className="ghost small" aria-expanded={older} onClick={() => setOlder(!older)}>{older ? 'Hide earlier years' : `Earlier years (${rest.length})`}</button>
          {older && rest.map((p) => (
            <div key={p.period || p.date}>
              <h4>{p.period || p.date.slice(0, 4) || 'Undated'}</h4>
              <Period p={p} />
            </div>
          ))}
        </>
      )}
      <p className="muted small">
        From the <code>Company notes</code> tab{by.length ? `, written by ${by.join(', ')}` : ''}. Summaries can miss things or get them wrong: follow the source links before acting on them.
      </p>
    </>
  );
}

function Period({ p }: { p: ReturnType<typeof noteSections>[number] }) {
  return (
    <>
      {p.sections.map((s) => (
        <div key={s.key} className="notes-section">
          {s.key !== 'summary' && <h4>{s.label}</h4>}
          <ul className="small">
            {s.notes.map((n, i) => (
              <li key={i}>
                {n.title && <strong>{n.title}. </strong>}
                {n.detail}
                {n.url && <> <a href={n.url} target="_blank" rel="noreferrer">Source</a></>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

const GROUPS: [EventGroup, string][] = [['filings', 'Reports and announcements'], ['dividends', 'Dividends and splits'], ['moves', 'Big moves'], ['notes', 'From my notes'], ['mine', 'My buys']];

/** Which event groups are shown, as chips; returns the visible events. */
export function useEventFilter(events: CompanyEvent[]) {
  const [off, setOff] = useState<EventGroup[]>([]);
  const present = GROUPS.filter(([g]) => events.some((e) => groupOf(e.kind) === g));
  const shown = events.filter((e) => !off.includes(groupOf(e.kind)));
  const chips = present.length > 0 && (
    <div className="chips" role="group" aria-label="Events to mark">
      {present.map(([g, label]) => (
        <button key={g} className={`chip${off.includes(g) ? '' : ' on'}`} aria-pressed={!off.includes(g)} onClick={() => setOff(off.includes(g) ? off.filter((x) => x !== g) : [...off, g])}>{label}</button>
      ))}
    </div>
  );
  return { shown, chips };
}

const toneOf = (m: Marker) => {
  const t = m.events.map((e) => e.tone ?? (e.kind === 'warning' ? 'bad' : undefined));
  return t.includes('bad') && !t.includes('good') ? 'bad' as const : t.includes('good') && !t.includes('bad') ? 'good' as const : undefined;
};

export const chartMarkers = (ms: Marker[]): ChartMarker[] =>
  ms.map((m) => ({ i: m.i, n: m.n, tone: toneOf(m), text: m.events.map((e) => `${dayMonthYear(e.date)}: ${e.title}`).join(' · ') }));

/** The numbered list under the chart, newest first. */
const SHOWN_EVENTS = 6;

/** Key events, newest first, one line each; the rest behind "Show all". A tapped marker further down opens the full list. */
export function EventList({ markers, flash }: { markers: Marker[]; flash: number | null }) {
  const [all, setAll] = useState(false);
  if (!markers.length) return <p className="muted small">No key events in this range.</p>;
  const rows = [...markers].reverse().flatMap((m) => m.events.map((e, k) => ({ m, e, k })));
  const open = all || (flash != null && rows.findIndex((r) => r.m.n === flash) >= SHOWN_EVENTS);
  const shown = open ? rows : rows.slice(0, SHOWN_EVENTS);
  return (
    <>
      <ul className="events compact">
        {shown.map(({ m, e, k }) => (
          <li key={`${m.n}-${k}`} id={`event-${m.n}`} className={flash === m.n ? 'flash' : undefined} title={e.detail || undefined}>
            <span className={`num${toneOf(m) ? ` ${toneOf(m)}` : ''}`}>{m.n}</span>
            <span className="when">{shortDate(e.date)}</span>
            <span className="what">{e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.title}</a> : e.title}{e.detail && <small className="muted"> {e.detail}</small>}</span>
          </li>
        ))}
      </ul>
      {rows.length > SHOWN_EVENTS && (
        <button className="ghost small" onClick={() => setAll(!open)}>{open ? 'Show fewer' : `Show all ${rows.length} events`}</button>
      )}
    </>
  );
}

/** Big amounts in the company's own currency, e.g. "$61.0bn". */
function big(n: number | null | undefined, cur: string): string {
  if (n == null || !Number.isFinite(n)) return '–';
  const sym = ({ USD: '$', NZD: 'NZ$', AUD: 'A$', '': '' } as Record<string, string>)[cur] ?? `${cur} `;
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e9) return `${s}${sym}${(a / 1e9).toFixed(a >= 1e11 ? 0 : 1)}bn`;
  if (a >= 1e6) return `${s}${sym}${(a / 1e6).toFixed(0)}m`;
  return `${s}${sym}${Math.round(a).toLocaleString('en-US')}`;
}

/**
 * Our own forecast of revenue, profit, free cash flow and earnings per share, from the company's
 * past figures, with sliders. `price` is today's share price, in `priceCurrency`.
 */
export function CompanyForecast({ fin, price, priceCurrency }: { fin: Financials; price: number | null; priceCurrency: string }) {
  const samePriceCurrency = !!price && (!priceCurrency || priceCurrency === fin.currency);
  const h = useMemo(() => history(fin, samePriceCurrency ? price : null), [fin, price, samePriceCurrency]);
  const defs = useMemo(() => forecastDefs(h), [h]);
  const [values, setValues] = useState<Record<string, number>>({});
  const a = sanitise(defs, { ...defaultsOf(defs), ...values });
  const fc = forecast(fin, a, samePriceCurrency ? price : null);
  if (!fc || fin.years.length < 2) return null;
  const cur = fin.currency;
  const past = fin.years.slice(-10);
  const dates = [...past.map((y) => String(y.year)), ...fc.years.map((y) => String(y.year))];
  const join = (p: (number | undefined)[], f: number[]) => [...p.map((v) => v ?? NaN), ...f];
  const end = fc.years[fc.years.length - 1];
  const lastPast = past[past.length - 1];
  const changed = Object.keys(values).length > 0;
  const hasFcf = past.some((y) => y.freeCashFlow != null && Number.isFinite(y.freeCashFlow));
  return (
    <>
      <h3>Forecast</h3>
      <p className="muted small">Our own simple model, starting from the company's past {fin.years.length} years (the last {past.length} shown): revenue grows, profit and free cash flow are shares of revenue, and the number of shares changes each year. The sliders start at its recent history.</p>
      <div className="tiles">
        <Tile label={`Revenue ${end.year}`} value={big(end.revenue, cur)} sub={lastPast.revenue ? `${pct((end.revenue / lastPast.revenue) ** (1 / fc.years.length) - 1)} a year` : undefined} />
        <Tile label={`Profit ${end.year}`} value={big(end.netIncome, cur)} tone={end.netIncome < 0 ? 'bad' : undefined} />
        <Tile label={`EPS ${end.year}`} value={end.eps != null ? end.eps.toFixed(2) : '–'} sub={lastPast.eps != null ? `${lastPast.eps.toFixed(2)} in ${lastPast.year}` : undefined} />
        <Tile
          label={`Share price at P/E ${a.pe}`}
          value={fc.price != null ? fc.price.toFixed(2) : '–'}
          sub={fc.yearly != null ? `${pct(fc.yearly)} a year from today's ${price!.toFixed(2)}` : !samePriceCurrency && price ? `price is in ${priceCurrency}, figures in ${cur}` : fc.price == null ? 'needs positive earnings per share' : undefined}
          tone={fc.yearly == null ? undefined : fc.yearly >= 0 ? 'good' : 'bad'}
        />
      </div>
      <LineChart
        dates={dates}
        lines={[
          { key: 'rev', label: 'Revenue', values: join(past.map((y) => y.revenue), fc.years.map((y) => y.revenue)), colour: 'var(--accent)', bold: true },
          { key: 'ni', label: 'Profit', values: join(past.map((y) => y.netIncome), fc.years.map((y) => y.netIncome)), colour: 'var(--need)' },
          ...(hasFcf ? [{ key: 'fcf', label: 'Free cash flow', values: join(past.map((y) => y.freeCashFlow), fc.years.map((y) => y.freeCashFlow)), colour: 'var(--want)' }] : []),
        ]}
        fmtY={(n) => big(n, cur === 'USD' ? cur : '')}
        zero={0}
        height={220}
        xEvery={2}
        futureFrom={past.length - 1}
        label="Revenue, profit and free cash flow: reported, then forecast"
      />
      <AssumptionControls defs={hasFcf ? defs : defs.filter((d) => d.key !== 'fcfMargin')} values={a} onChange={(k, v) => setValues({ ...values, [k]: v })} />
      {changed && <button className="ghost small" onClick={() => setValues({})}>Back to its history</button>}
      <YearTable
        label="Reported years, then the forecast"
        cols={dates}
        forecastFrom={past.length}
        rows={[
          { label: 'Revenue', values: join(past.map((y) => y.revenue), fc.years.map((y) => y.revenue)), fmt: (n) => big(n, cur), change: 'pct' },
          { label: 'Profit', values: join(past.map((y) => y.netIncome), fc.years.map((y) => y.netIncome)), fmt: (n) => big(n, cur), change: 'pct', bad: (n) => n < 0 },
          ...(hasFcf ? [{ label: 'Free cash flow', values: join(past.map((y) => y.freeCashFlow), fc.years.map((y) => y.freeCashFlow)), fmt: (n: number) => big(n, cur), change: 'pct' as const, bad: (n: number) => n < 0 }] : []),
          { label: 'EPS', values: join(past.map((y) => y.eps), fc.years.map((y) => y.eps ?? NaN)), fmt: (n) => n.toFixed(2), change: 'pct', bad: (n) => n < 0 },
        ]}
      />
      <p className="muted small">Shaded columns are the forecast; the % change is on the year before.</p>
      <p className="muted small">
        Past: revenue {pct(h.growth)} a year, profit margin {pct(h.netMargin)}, free cash flow margin {pct(h.fcfMargin)}, shares {h.shareChange == null ? 'unknown' : `${pct(h.shareChange)} a year`}{h.pe != null ? `, P/E today ${h.pe.toFixed(0)}` : ''}.
        {' '}The company's own guidance, when it gives one, is under Outlook in its notes. A forecast is a what-if, not a prediction.
      </p>
    </>
  );
}
