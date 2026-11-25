import { useEffect, useState } from 'react';
import type { SecCompany, WikiSummary } from '../data/companyData';
import { guessTicker, news, priceHistory, secCompany, wikiSummary, yahooFinancials } from '../data/companyData';
import type { Fmt } from '../format';
import type { CheckArea, Financials } from '../model/company';
import type { CompanyEvent, CompanyNote } from '../model/events';
import { bigMoves, noteEvents, placeEvents, priceEvents, secEvents } from '../model/events';
import { checks, companyChecks, latestChanges } from '../model/company';
import type { NewsItem } from '../model/news';
import type { PriceHistory, TickerGuess } from '../model/price';
import { priceStats, priceSymbol } from '../model/price';
import type { ResearchCompany } from '../model/watchlist';
import type { CompanyFigure } from '../model/companyFigures';
import { MarginsAndCosts, ReportFigures } from './CompanyFigures';
import { CompanyCompare } from './CompanyCompare';
import { CompanyForecast, CompanyNotes, EventList, chartMarkers, useEventFilter } from './CompanyInsights';
import { LineChart } from './LineChart';
import { Tile } from './investUi';

type Load<T> = { state: 'loading' } | { state: 'done'; value: T } | { state: 'error'; message: string };

function useLoad<T>(f: () => Promise<T>, key: string): Load<T> {
  const [s, setS] = useState<Load<T>>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    setS({ state: 'loading' });
    f().then((value) => live && setS({ state: 'done', value }), (e: unknown) => live && setS({ state: 'error', message: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}

/** Big amounts in the company's own currency, e.g. "$61.0bn". */
function big(n: number | undefined, cur: string): string {
  if (n == null || !Number.isFinite(n)) return '–';
  const sym = ({ USD: '$', NZD: 'NZ$', AUD: 'A$', '': '' } as Record<string, string>)[cur] ?? `${cur} `;
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e9) return `${s}${sym}${(a / 1e9).toFixed(a >= 1e11 ? 0 : 1)}bn`;
  if (a >= 1e6) return `${s}${sym}${(a / 1e6).toFixed(0)}m`;
  return `${s}${sym}${Math.round(a).toLocaleString('en-US')}`;
}
const pct = (x: number | null) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(1)}%`);

/** Deeper information on one of the biggest company exposures. */
export function CompanyDetail({ company, notes = [], figures = [], fmt, onClose }: { company: Pick<ResearchCompany, 'name' | 'ticker' | 'sector' | 'country' | 'share' | 'total' | 'note' | 'follow'>; notes?: CompanyNote[]; figures?: CompanyFigure[]; fmt: Fmt; onClose: () => void }) {
  // The SEC covers US-listed companies; NZX, ASX and other listings get their figures from Yahoo Finance.
  const outsideSec = /^(nz|new zealand|au|australia)$/i.test(company.country ?? '') || /\.(NZ|AX)$/i.test(company.ticker);
  const sec = useLoad<SecCompany | null>(() => (outsideSec ? Promise.resolve(null) : secCompany(company.name, company.ticker)), `${company.name}|${company.ticker}`);
  const secName = sec.state === 'done' && sec.value ? sec.value.profile.name : '';
  const wiki = useLoad<WikiSummary | null>(() => wikiSummary(company.name), company.name);
  const headlines = useLoad<NewsItem[]>(() => news(company.name), `news:${company.name}`);
  // Ticker: the one you gave, else the SEC's match (US companies), else a guess from a name search.
  const homeAbroad = /^(nz|new zealand|au|australia)$/i.test(company.country ?? '');
  const guess = useLoad<TickerGuess | null>(() => (company.ticker ? Promise.resolve(null) : guessTicker(company.name, company.country)), `guess:${company.name}|${company.ticker}`);
  const secTicker = sec.state === 'done' && sec.value ? sec.value.entry.ticker : '';
  const guessed = guess.state === 'done' && guess.value ? guess.value.symbol : '';
  const ticker = company.ticker || (homeAbroad ? guessed || secTicker : secTicker || guessed);
  const tickerWaiting = !company.ticker && (guess.state === 'loading' || (!homeAbroad && sec.state === 'loading'));
  const isGuess = !company.ticker && !!ticker && ticker === guessed && ticker !== secTicker;
  const q = encodeURIComponent(ticker || company.name);
  const nz = /^(nz|new zealand)$/i.test(company.country ?? '') || /\.NZ$/i.test(ticker);
  const nzCode = /\.NZ$/i.test(ticker) || !ticker.includes('.') ? ticker.replace(/\.NZ$/i, '').toUpperCase() : '';
  const secFigures = sec.state === 'done' && sec.value && sec.value.financials.years.length ? sec.value : null;
  const yahooSymbol = priceSymbol(ticker, company.country);
  const needYahoo = sec.state === 'done' && !secFigures && !tickerWaiting && !!yahooSymbol;
  const yahoo = useLoad<Financials | null>(() => (needYahoo ? yahooFinancials(yahooSymbol) : Promise.resolve(null)), `fund:${needYahoo}|${yahooSymbol}`);
  const fin = secFigures ? secFigures.financials : yahoo.state === 'done' && yahoo.value?.years.length ? yahoo.value : null;
  const today = useLoad<PriceHistory | null>(() => (yahooSymbol && !tickerWaiting ? priceHistory(yahooSymbol, '1y') : Promise.resolve(null)), `today:${yahooSymbol}|${tickerWaiting}`);
  const lastPrice = today.state === 'done' && today.value?.closes.length ? today.value.closes[today.value.closes.length - 1] : null;
  const events: CompanyEvent[] = [...(sec.state === 'done' && sec.value ? secEvents(sec.value.profile) : []), ...noteEvents(notes)];

  return (
    <section className="card company" id="company-detail">
      <div className="card-head">
        <h2>{company.name}</h2>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <p className="muted small">
        {[company.sector, company.country, ticker && (isGuess ? `${ticker} (guessed)` : ticker)].filter(Boolean).join(' · ')}
        {company.note ? ` · ${company.note}` : ''}
        {company.share != null && Number.isFinite(company.share) ? ` · Your exposure: ${fmt.pct(company.share)}${company.total != null && Number.isFinite(company.total) ? `, ${fmt.money(company.total)}` : ''}` : ''}
      </p>

      <h3>What they do</h3>
      {wiki.state === 'loading' && <p className="muted small">Loading…</p>}
      {wiki.state === 'error' && <p className="muted small">Couldn't load a description.</p>}
      {wiki.state === 'done' && (wiki.value ? (
        <>
          {wiki.value.description && <p className="small"><strong>{wiki.value.description}</strong></p>}
          <p className="small">{wiki.value.extract}</p>
          <p className="muted small">From <a href={wiki.value.url} target="_blank" rel="noreferrer">Wikipedia: {wiki.value.title}</a>. Check it's the right company.</p>
        </>
      ) : <p className="muted small">No description found.</p>)}

      <CompanyNotes notes={notes} follow={!!company.follow} />

      <SharePrice symbol={priceSymbol(ticker, company.country)} waiting={tickerWaiting} guessed={isGuess} events={events} />

      <h3>Revenue and profit over time</h3>
      {(sec.state === 'loading' || (!secFigures && sec.state === 'done' && (tickerWaiting || (needYahoo && yahoo.state === 'loading')))) && <p className="muted small">Loading figures…</p>}
      {sec.state === 'error' && <p className="warn small">{sec.message}</p>}
      {secFigures && <Figures fin={secFigures.financials} name={secFigures.profile.name || secFigures.entry.title} source={`annual reports filed with the SEC (${secFigures.profile.industry || 'industry not given'})`} />}
      {secFigures && <Checks fin={secFigures.financials} />}
      {!secFigures && sec.state === 'done' && needYahoo && yahoo.state === 'error' && <p className="warn small">{yahoo.message}</p>}
      {!secFigures && sec.state === 'done' && needYahoo && yahoo.state === 'done' && yahoo.value && yahoo.value.years.length > 0 && (
        <>
          <Figures fin={yahoo.value} name={company.name} source={`Yahoo Finance's yearly figures for ${yahooSymbol}`} />
          <Checks fin={yahoo.value} />
        </>
      )}
      {!secFigures && sec.state === 'done' && !tickerWaiting && (!needYahoo || (yahoo.state === 'done' && !(yahoo.value && yahoo.value.years.length))) && (
        <p className="muted small">
          No yearly figures found{yahooSymbol ? ` for ${yahooSymbol}` : ''}. Add a <code>Ticker</code> for it (e.g. NVDA, ABC.NZ or XYZ.AX) to match it exactly, or use the links below.
        </p>
      )}

      {fin && <MarginsAndCosts fin={fin} />}
      <ReportFigures figures={figures} />
      {!tickerWaiting && (fin || notes.length > 0 || !!yahooSymbol) && (
        <CompanyCompare name={secName || company.name} ticker={ticker} symbol={yahooSymbol} fin={fin} notes={notes} />
      )}

      {fin && <CompanyForecast fin={fin} price={lastPrice} priceCurrency={today.state === 'done' && today.value ? today.value.currency : ''} />}

      <h3>Recent announcements</h3>
      {sec.state === 'done' && sec.value?.profile.announcements.length ? (
        <ul className="changes">
          {sec.value.profile.announcements.map((a) => (
            <li key={a.url}>
              <div><a href={a.url} target="_blank" rel="noreferrer"><strong>{a.about}</strong></a><span className="muted small">{a.form} filed {a.filed}</span></div>
            </li>
          ))}
        </ul>
      ) : sec.state === 'loading' ? <p className="muted small">Loading…</p> : (
        <p className="muted small">
          {nz && nzCode
            ? <>See its <a href={`https://www.nzx.com/companies/${nzCode}/announcements`} target="_blank" rel="noreferrer">NZX announcements</a>.</>
            : nz ? <>Add its NZX code in a <code>Ticker</code> column (e.g. ABC.NZ) for a link to its NZX announcements.</> : 'None from the SEC.'}
        </p>
      )}

      <h3>In the news</h3>
      {headlines.state === 'loading' && <p className="muted small">Loading…</p>}
      {headlines.state === 'error' && <p className="muted small">{headlines.message}</p>}
      {headlines.state === 'done' && (headlines.value.length ? (
        <ul className="changes">
          {headlines.value.map((n) => (
            <li key={n.link}>
              <div><a href={n.link} target="_blank" rel="noreferrer">{n.title}</a><span className="muted small">{[n.source, n.date].filter(Boolean).join(' · ')}</span></div>
            </li>
          ))}
        </ul>
      ) : <p className="muted small">No recent headlines found.</p>)}

      <h3>Annual reports and more</h3>
      <ul className="link-list small">
        {sec.state === 'done' && sec.value?.profile.annual.map((f) => (
          <li key={f.url}><a href={f.url} target="_blank" rel="noreferrer">{f.form} annual report, year to {f.period || f.filed}</a></li>
        ))}
        {sec.state === 'done' && sec.value && <li><a href={sec.value.profile.filingsUrl} target="_blank" rel="noreferrer">All annual reports on the SEC site</a></li>}
        {sec.state === 'done' && sec.value?.profile.website && <li><a href={sec.value.profile.website.startsWith('http') ? sec.value.profile.website : `https://${sec.value.profile.website}`} target="_blank" rel="noreferrer">Company website</a></li>}
        <li><a href={`https://www.google.com/search?q=${encodeURIComponent(`simply wall st ${ticker || secName || company.name}`)}`} target="_blank" rel="noreferrer">Simply Wall St analysis (search)</a></li>
        {nz && nzCode && <li><a href={`https://www.nzx.com/instruments/${nzCode}`} target="_blank" rel="noreferrer">NZX page (price, reports, announcements)</a></li>}
        <li><a href={`https://www.google.com/finance?q=${q}`} target="_blank" rel="noreferrer">Share price (Google Finance)</a></li>
        <li><a href={`https://www.google.com/search?q=${encodeURIComponent(`${secName || company.name} investor relations annual report`)}`} target="_blank" rel="noreferrer">Investor relations and annual report (search)</a></li>
      </ul>
      <p className="muted small">Only the company's name or ticker is sent to look these up, never your amounts.</p>
    </section>
  );
}

function Figures({ fin: f, name, source }: { fin: Financials; name: string; source: string }) {
  if (!f.years.length) return <p className="muted small">No yearly figures for {name}.</p>;
  const k = checks(f);
  const cur = f.currency;
  const ys = f.years;
  const last = ys[ys.length - 1];
  return (
    <>
      <div className="tiles">
        <Tile label={`Revenue ${last.year}`} value={big(last.revenue, cur)} sub={k.revenueGrowth != null ? `${pct(k.revenueGrowth)} a year over ${k.growthYears} years` : undefined} tone={k.revenueGrowth == null ? undefined : k.revenueGrowth >= 0 ? 'good' : 'bad'} />
        <Tile label={`Profit ${last.year}`} value={big(last.netIncome, cur)} sub={`net margin ${pct(k.netMargin)}`} tone={(last.netIncome ?? 0) < 0 ? 'bad' : undefined} />
        <Tile label="Operating margin" value={pct(k.operatingMargin)} sub="operating profit ÷ revenue" />
        <Tile label="Free cash flow" value={big(last.freeCashFlow, cur)} sub={`${pct(k.fcfMargin)} of revenue`} tone={(last.freeCashFlow ?? 0) < 0 ? 'bad' : undefined} />
      </div>
      <LineChart
        dates={ys.map((y) => String(y.year))}
        lines={[
          { key: 'rev', label: 'Revenue', values: ys.map((y) => y.revenue ?? NaN), colour: 'var(--accent)', bold: true },
          { key: 'ni', label: 'Profit', values: ys.map((y) => y.netIncome ?? NaN), colour: 'var(--need)' },
          { key: 'fcf', label: 'Free cash flow', values: ys.map((y) => y.freeCashFlow ?? NaN), colour: 'var(--want)', dashed: true },
        ]}
        fmtY={(n) => big(n, cur === 'USD' ? cur : '')}
        zero={0}
        height={220}
        xEvery={2}
        label={`Revenue, profit and free cash flow of ${name}`}
      />
      <div className="hscroll">
        <table className="grid-table fin">
          <thead><tr><th>Year</th><th>Revenue</th><th>Operating profit</th><th>Profit</th><th>Free cash flow</th><th>EPS</th></tr></thead>
          <tbody>
            {[...ys].reverse().map((y) => (
              <tr key={y.year}>
                <th>{y.year}</th>
                <td>{big(y.revenue, cur)}</td>
                <td>{big(y.operatingIncome, cur)}</td>
                <td className={(y.netIncome ?? 0) < 0 ? 'bad' : undefined}>{big(y.netIncome, cur)}</td>
                <td>{big(y.freeCashFlow, cur)}</td>
                <td>{y.eps != null ? y.eps.toFixed(2) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        From {source}, by the calendar year each financial year ends in{cur ? `, in ${cur}` : ''}.
        {k.lossYears > 0 ? ` Made a loss in ${k.lossYears} of these ${ys.length} years.` : ` Profitable in all ${ys.length} years shown.`}
      </p>
    </>
  );
}

const AREAS: [CheckArea, string][] = [['past', 'Past performance'], ['health', 'Financial health'], ['dividends', 'Dividends']];

/** What changed in the latest annual report, and simple yes/no checks from past figures. */
function Checks({ fin }: { fin: Financials }) {
  const list = companyChecks(fin);
  const ch = latestChanges(fin);
  if (!list.length && !ch) return null;
  return (
    <>
      {ch && ch.changes.length > 0 && (
        <>
          <h3>What changed in {ch.year}</h3>
          <ul className="changes">
            {ch.changes.map((x) => (
              <li key={x.label}><div><strong>{x.label}</strong></div><span className={`delta ${x.good == null ? 'neutral' : x.good ? 'good' : 'bad'}`}>{x.text}</span></li>
            ))}
          </ul>
        </>
      )}
      <h3>Checks</h3>
      <div className="check-areas">
        {AREAS.map(([area, label]) => {
          const cs = list.filter((x) => x.area === area);
          if (!cs.length) return null;
          const known = cs.filter((x) => x.pass != null);
          return (
            <div key={area}>
              <h4>{label} <span className="muted small">{known.filter((x) => x.pass).length} of {known.length} pass</span></h4>
              <ul className="checks">
                {cs.map((x) => (
                  <li key={x.label} className={x.pass == null ? 'na' : x.pass ? 'pass' : 'fail'}>
                    <i aria-hidden="true">{x.pass == null ? '–' : x.pass ? '✓' : '✗'}</i>
                    <span>{x.label}<small>{x.detail}</small></span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
      <p className="muted small">Rules of thumb from past annual figures only, without share prices or forecasts. A fail is a prompt to look closer, not a verdict.</p>
    </>
  );
}

const RANGES = ['1y', '5y', '10y'] as const;
type Range = typeof RANGES[number];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const price = (n: number, cur: string) => `${cur === 'USD' ? '$' : cur ? `${cur} ` : ''}${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)}`;

/** Share price over 1, 5 or 10 years, with the change, yearly growth and distance from the high. */
function SharePrice({ symbol, waiting, guessed, events }: { symbol: string; waiting: boolean; guessed: boolean; events: CompanyEvent[] }) {
  const [range, setRange] = useState<Range>('5y');
  const [flash, setFlash] = useState<number | null>(null);
  const h = useLoad<PriceHistory | null>(() => (symbol ? priceHistory(symbol, range) : Promise.resolve(null)), `${symbol}|${range}`);
  const hist = h.state === 'done' ? h.value : null;
  const all = hist ? [...events, ...priceEvents(hist), ...bigMoves(hist)] : events;
  const { shown, chips } = useEventFilter(all);
  const markers = hist ? placeEvents(shown, hist.dates) : [];
  const tapMarker = (n: number) => {
    setFlash(n);
    document.getElementById(`event-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => setFlash((f) => (f === n ? null : f)), 1500);
  };
  if (waiting) return <><h3>Share price</h3><p className="muted small">Loading…</p></>;
  if (!symbol) {
    return (
      <>
        <h3>Share price</h3>
        <p className="muted small">Couldn't find its ticker. Add a <code>Ticker</code> for this company (e.g. NVDA, or ABC.NZ for the NZX) to see its share price.</p>
      </>
    );
  }
  const st = h.state === 'done' && h.value ? priceStats(h.value) : null;
  const cur = h.state === 'done' && h.value ? h.value.currency : '';
  return (
    <>
      <h3>Share price</h3>
      <div className="chips" role="group" aria-label="Price range">
        {RANGES.map((r) => (
          <button key={r} className={`chip${range === r ? ' on' : ''}`} aria-pressed={range === r} onClick={() => setRange(r)}>
            {r === '1y' ? '1 year' : r === '5y' ? '5 years' : '10 years'}
          </button>
        ))}
      </div>
      {h.state === 'loading' && <p className="muted small">Loading prices…</p>}
      {h.state === 'error' && <p className="warn small">{h.message}</p>}
      {h.state === 'done' && !st && <p className="muted small">No prices found for {symbol}. Check the ticker (add .NZ for the NZX or .AX for the ASX).</p>}
      {h.state === 'done' && h.value && st && (
        <>
          <div className="tiles">
            <Tile label={`Price ${st.lastDate}`} value={price(st.last, cur)} sub={symbol} />
            <Tile label={`Change over ${range === '1y' ? '1 year' : range === '5y' ? '5 years' : '10 years'}`} value={pct(st.change)} sub={st.yearly != null ? `${pct(st.yearly)} a year` : undefined} tone={st.change >= 0 ? 'good' : 'bad'} />
            <Tile label="Below its high" value={pct(st.fromHigh)} sub={`high ${price(st.high, cur)}, low ${price(st.low, cur)}`} tone={st.fromHigh < -0.2 ? 'bad' : undefined} />
          </div>
          <LineChart
            dates={h.value.dates}
            lines={[{ key: 'px', label: 'Price', values: h.value.closes, colour: 'var(--accent)', bold: true }]}
            fmtY={(n) => price(n, cur)}
            height={200}
            xFormat={monthYear}
            {...(range === '1y' ? { xEvery: Math.max(1, Math.ceil(h.value.dates.length / 4)), xTick: (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}` } : {})}
            label={`Share price of ${symbol}`}
            markers={chartMarkers(markers)}
            onMarker={tapMarker}
          />
          <h4>Key events</h4>
          {chips}
          <EventList markers={markers} flash={flash} />
          <p className="muted small">
            Closing prices{cur ? ` in ${cur}` : ''}, not adjusted for dividends. Past prices don't predict future ones.
            {' '}Events come from SEC filings, the price data (dividend changes, splits and the biggest moves) and Event rows in your <code>Company notes</code> tab. Tap a number on the chart to find it in the list.
            {guessed && <> The ticker {symbol} was guessed from the name: if it's the wrong company, add a <code>Ticker</code> for it.</>}
          </p>
        </>
      )}
    </>
  );
}
