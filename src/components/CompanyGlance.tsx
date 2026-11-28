import { useMemo, useState } from 'react';
import type { Fmt } from '../format';
import type { Financials } from '../model/company';
import type { Valuation } from '../model/fundamentals';
import type { Dividends, PeBand, Position, Range52, ScoreRow } from '../model/glance';
import { expectDefs, impliedGrowth, pastGrowth } from '../model/glance';
import type { PriceHistory } from '../model/price';
import type { Upcoming } from '../model/upcoming';
import type { Analysts } from '../model/analysts';
import type { Step } from '../model/comove';
import { closeness, stepText } from '../model/comove';
import { defaultsOf, sanitise } from '../model/scenario';
import { AssumptionControls } from './AssumptionControls';
import { LineChart } from './LineChart';
import { nice } from './investUi';

const pct = (x: number | null | undefined, signed = false) =>
  x == null || !Number.isFinite(x) ? '–' : `${signed && x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}%`;
const sym = (cur: string) => ({ USD: '$', NZD: '$', AUD: 'A$', '': '' } as Record<string, string>)[cur] ?? `${cur} `;
export const px = (n: number, cur: string) => `${sym(cur)}${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)}`;
function big(n: number, cur: string): string {
  const a = Math.abs(n), s = sym(cur === 'NZD' ? 'NZD' : cur);
  if (a >= 1e12) return `${s}${(a / 1e12).toFixed(1)}tn`;
  if (a >= 1e9) return `${s}${(a / 1e9).toFixed(a >= 1e11 ? 0 : 1)}bn`;
  return `${s}${(a / 1e6).toFixed(0)}m`;
}
const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

/** A bar from low to high with a mark where `at` (0 to 1) sits. */
function RangeBar({ at, label }: { at: number; label: string }) {
  const left = `${Math.max(0, Math.min(1, at)) * 100}%`;
  return (
    <div className="range-bar" role="img" aria-label={label}>
      <span className="range-mark" style={{ left }} />
    </div>
  );
}

/**
 * The quick read at the top of a company: last price and day move, where it sits in its 52-week range,
 * key figures, a scorecard from the checks further down, the next result or dividend, and your position.
 */
export function Glance({ r, cur, value, band, divs, next, score, pos, limit, fmt, onScore, beta, trading, steps = [] }: {
  r: Range52 | null; cur: string; value: Valuation | null; band: PeBand | null; divs: Dividends | null;
  next: Upcoming[]; score: ScoreRow[]; pos: Position | null; limit: number; fmt: Fmt; onScore: () => void;
  beta?: { value: number; index: string } | null; trading?: { shares: number; value: number } | null; steps?: Step[];
}) {
  const pe = value?.pe ?? band?.now ?? null;
  const results = next.find((u) => u.kind === 'results' || u.kind === 'annual');
  const dividend = next.find((u) => u.kind === 'dividend');
  const nextItem = results ?? dividend ?? next[0];
  return (
    <div className="glance">
      {r && (
        <>
          <div className="glance-price">
            <span className="glance-last">{px(r.last, cur)}</span>
            {r.day != null && <span className={r.day > 0 ? 'good' : r.day < 0 ? 'bad' : 'muted'}>{pct(r.day, true)} on the day</span>}
            <span className="muted small">{cur} · close {nice(r.lastDate)}</span>
          </div>
          <RangeBar at={r.at} label={`52-week range ${px(r.low, cur)} to ${px(r.high, cur)}, now ${px(r.last, cur)}`} />
          <div className="range-ends muted small"><span>52-week low {px(r.low, cur)}</span><span>high {px(r.high, cur)}</span></div>
        </>
      )}
      <div className="glance-stats">
        {value?.marketCap != null && <div className="stat"><span>Market value</span><b>{big(value.marketCap, value.currency || cur)}</b></div>}
        {pe != null && (
          <div className="stat">
            <span>P/E{band ? ` · usual ${band.low.toFixed(0)}–${band.high.toFixed(0)}` : ''}</span>
            <b>{pe.toFixed(1)}{band && <small className="muted"> {band.now < band.low ? 'below usual' : band.now > band.high ? 'above usual' : band.now < band.median ? 'lower half' : 'upper half'}</small>}</b>
          </div>
        )}
        {divs?.yield != null && (
          <div className="stat"><span>Dividend yield{divs.grossYield != null ? ' · gross' : ''}</span><b>{pct(divs.yield)}{divs.grossYield != null ? ` · ${pct(divs.grossYield)}` : ''}</b></div>
        )}
        {beta && (
          <div className="stat" title="How much the share tends to move when the index moves, from weekly returns over 5 years">
            <span>Beta vs {beta.index}</span>
            <b>{beta.value.toFixed(2)} <small className="muted">{Math.abs(beta.value) < 0.3 ? 'goes its own way' : beta.value < 0.8 ? 'steadier than the market' : beta.value > 1.2 ? 'swings more' : 'moves with it'}</small></b>
          </div>
        )}
        {steps.length > 0 && (
          <div className="stat" title="How closely its weekly moves have followed each line over the last 2 years (correlation, 1 = always together)">
            <span>Moves with</span>
            {steps.map((x) => <b key={x.label} className="moves-with">{x.label.replace(/^the /, '')} <small className="muted">{closeness(x.corr)} ({x.corr.toFixed(2)})</small></b>)}
          </div>
        )}
        {trading && (
          <div className="stat"><span>Traded a day (3 months)</span><b>{big(trading.value, cur)} <small className="muted">{compact(trading.shares)} shares</small></b></div>
        )}
        {nextItem && (
          <div className="stat">
            <span>{nextItem.kind === 'dividend' ? 'Next ex-dividend' : nextItem.title.replace(/s$/, '').replace('results', 'result')}</span>
            <b>{shortDate(nextItem.date)}{nextItem.estimate && <small className="muted"> expected</small>}</b>
          </div>
        )}
      </div>
      {steps.map((x) => stepText(x)).filter((x): x is NonNullable<typeof x> => !!x).slice(0, 1).map((x) => (
        <p key="step" className={`step-note ${x.gap < 0 ? 'bad' : 'good'}`}>{x.text} Check the news and the key events below for why.</p>
      ))}
      {score.length > 0 && (
        <button className="scorecard" onClick={onScore} aria-label="Scorecard: show the checks">
          {score.map((s) => (
            <span key={s.key} className="score-row">
              <span>{s.label}</span>
              <span className="score-bars" aria-hidden="true">
                {Array.from({ length: s.known }, (_, i) => <i key={i} className={i < s.pass ? 'on' : ''} />)}
              </span>
              <span className="muted">{s.pass}/{s.known}</span>
            </span>
          ))}
          <span className="muted small">Tap to see the checks behind each row.</span>
        </button>
      )}
      {pos && (
        <div className="position">
          <div className="position-head"><b>Your position</b><span className="muted small">{pos.platforms === 1 ? '1 platform' : `${pos.platforms} platforms`}</span></div>
          <div className="position-value">
            <span className="glance-last">{fmt.money(pos.value)}</span>
            {pos.gain != null && <span className={pos.gain >= 0 ? 'good' : 'bad'}>{pos.gain >= 0 ? '+' : '−'}{fmt.money(Math.abs(pos.gain))} · {pct(pos.gainPct, true)}</span>}
          </div>
          <div className="range-ends muted small"><span>{pct(pos.share)} of investments</span><span>limit {pct(limit)}</span></div>
          <div className={`gauge${pos.share > limit ? ' over' : ''}`}><span style={{ width: `${Math.min(1, pos.share / limit) * 100}%` }} /></div>
          {pos.cost == null && <p className="muted small">Add Units and Cost (NZD) for it in the holdings workbook to see your gain and average cost.</p>}
        </div>
      )}
    </div>
  );
}

/** Is it cheap or dear for this company: P/E against its own past, and the growth today's price expects. */
export function ValuationSection({ band, fin, price, priceCurrency }: { band: PeBand | null; fin: Financials | null; price: number | null; priceCurrency: string }) {
  const defs = useMemo(() => expectDefs(band), [band]);
  const [values, setValues] = useState<Record<string, number>>({});
  const a = sanitise(defs, { ...defaultsOf(defs), ...values });
  const same = !!fin && (!priceCurrency || priceCurrency === fin.currency);
  const eps = fin ? [...fin.years].reverse().find((y) => y.eps != null && Number.isFinite(y.eps))?.eps ?? null : null;
  const g = same ? impliedGrowth(price, eps, a) : null;
  const pastEps = pastGrowth(fin, 'eps'), pastRev = pastGrowth(fin, 'revenue');
  if (!band && g == null) return null;
  const max = Math.max(0.05, ...[g, pastEps?.rate, pastRev?.rate].filter((x): x is number => x != null && Number.isFinite(x)).map(Math.abs));
  const bar = (label: string, v: number | null | undefined, cls: string) => v == null ? null : (
    <div className="hbar"><span>{label}</span><span className="hbar-track"><i className={cls} style={{ width: `${(Math.max(0, v) / max) * 100}%` }} /></span><b>{pct(v)}</b></div>
  );
  return (
    <>
      <h3>Valuation</h3>
      {band && (
        <>
          <p className="small">P/E today <b>{band.now.toFixed(1)}</b>. Over the last {Math.round(band.years)} years it was usually between {band.low.toFixed(0)} and {band.high.toFixed(0)} (median {band.median.toFixed(0)}); today is higher than {Math.round(band.rank * 100)}% of that time.</p>
          <LineChart
            dates={band.dates}
            lines={[
              { key: 'pe', label: 'P/E', values: band.pe, colour: 'var(--accent)', bold: true },
              { key: 'hi', label: 'Usually under', values: band.pe.map(() => band.high), colour: 'var(--muted)', dashed: true },
              { key: 'med', label: 'Median', values: band.pe.map(() => band.median), colour: 'var(--want)', dashed: true },
              { key: 'lo', label: 'Usually over', values: band.pe.map(() => band.low), colour: 'var(--muted)', dashed: true },
            ]}
            fmtY={(n) => n.toFixed(0)}
            height={190}
            xFormat={(d) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`}
            xEvery={Math.max(1, Math.ceil(band.dates.length / 5))}
            xTick={(d) => d.slice(0, 4)}
            label="P/E over time with its usual range"
          />
          <p className="muted small">Each week's close over the earnings per share of the latest financial year reported by then. "Usually" is the middle 80% of weeks.</p>
        </>
      )}
      {g != null && (
        <>
          <h4>What today's price expects</h4>
          <p className="small">To return {pct(a.want)} a year and end at a P/E of {a.endPe} in {a.years} years, earnings per share need to grow about <b>{pct(g)}</b> a year.</p>
          <div className="hbars">
            {bar("Today's price needs", g, 'need')}
            {bar(`EPS, last ${pastEps?.years ?? 5} years`, pastEps?.rate, 'past')}
            {bar(`Revenue, last ${pastRev?.years ?? 5} years`, pastRev?.rate, 'rev')}
          </div>
          <AssumptionControls defs={defs} values={a} onChange={(k, v) => setValues({ ...values, [k]: v })} />
          {Object.keys(values).length > 0 && <button className="ghost small" onClick={() => setValues({})}>Back to the starting values</button>}
          <p className="muted small">
            {pastEps && g < pastEps.rate ? 'The price asks for less earnings growth than the company managed recently. ' : pastEps ? 'The price asks for more earnings growth than the company managed recently. ' : ''}
            Dividends are left out, so this is a little demanding.
          </p>
        </>
      )}
    </>
  );
}

/** Dividends: yields (with NZ imputation credits), payout, growth, history by year, next ex-date and your income. */
export function DividendsSection({ divs, h, next, units, fxToYours, imputedKnown, nz, fmt }: {
  divs: Dividends | null; h: PriceHistory | null; next: Upcoming[]; units: number | null; fxToYours: number | null; imputedKnown: boolean; nz: boolean; fmt: Fmt;
}) {
  if (!divs || !h) return null;
  const cur = h.currency;
  const years = divs.years.slice(-10);
  const most = Math.max(...years.map((y) => y.payments.length));
  const coming = next.filter((u) => u.kind === 'dividend');
  const income = units && fxToYours ? divs.last12 * units * fxToYours : null;
  const maxTotal = Math.max(...years.map((y) => y.total));
  return (
    <>
      <h3>Dividends</h3>
      <div className="glance-stats">
        <div className="stat"><span>Cash yield</span><b>{pct(divs.yield)}</b></div>
        {nz && <div className="stat"><span>Gross yield (with imputation)</span><b>{divs.grossYield != null ? pct(divs.grossYield) : '–'}</b></div>}
        <div className="stat"><span>Paid out of profit</span><b className={divs.payout != null && divs.payout > 0.9 ? 'bad' : ''}>{divs.payout != null ? pct(divs.payout) : '–'}</b></div>
        <div className="stat"><span>Growth, last 5 years</span><b className={divs.growth == null ? '' : divs.growth >= 0 ? 'good' : 'bad'}>{divs.growth != null ? `${pct(divs.growth, true)} a year` : '–'}</b></div>
      </div>
      <div className="div-bars" role="img" aria-label="Dividends per share by year">
        {years.map((y) => (
          <div key={y.year} className="div-col" title={`${y.year}: ${y.payments.map((p) => p.toFixed(3)).join(' + ')} ${cur}`}>
            <div className="div-stack" style={{ height: `${Math.max(2, (y.total / maxTotal) * 108)}px` }}>
              {y.payments.map((p, i) => <i key={i} className={`p${i % 2}`} style={{ flexGrow: p / y.total }} />)}
            </div>
            <span>'{String(y.year).slice(2)}</span>
          </div>
        ))}
      </div>
      <p className="muted small">Per share in {cur || 'its own currency'}, by the year of the ex-date{most > 1 ? '; each block is one payment' : ''}. The latest year may not be complete.</p>
      <table className="moves div-table">
        <thead><tr><th /><th>Ex-date</th><th className="num">Per share</th>{income != null && <th className="num">You get</th>}</tr></thead>
        <tbody>
          {coming.slice(0, 1).map((u) => (
            <tr key={u.date}><th scope="row">Next <span className="tag">expected</span></th><td>{nice(u.date)}</td><td className="num">{u.detail?.split(' a share')[0].split(' ')[0]}</td>{income != null && <td className="num muted">–</td>}</tr>
          ))}
          {divs.last && (
            <tr><th scope="row">Last</th><td>{nice(divs.last.date)}</td><td className="num">{divs.last.amount.toFixed(3)}</td>{income != null && <td className="num">{fmt.money(divs.last.amount * units! * fxToYours!)}</td>}</tr>
          )}
          {income != null && <tr><th scope="row">Last 12 months</th><td /><td className="num">{divs.last12.toFixed(3)}</td><td className="num">{fmt.money(income)}</td></tr>}
        </tbody>
      </table>
      <p className="muted small">
        Cash amounts before tax. {nz ? (imputedKnown
          ? 'Gross yield adds back imputation credits (tax the company already paid at 28%), from the Imputation row in your Company figures tab. '
          : 'For the gross yield, add a row to the Company figures tab with Metric "Imputation" and the imputed share, e.g. 100 for fully imputed. ') : ''}
        {/\.AX$/i.test(h.symbol) ? 'Australian franking credits don\'t count for NZ tax, so there is no gross yield for ASX shares. ' : ''}
        {income != null ? 'Your amounts use your units and today\'s exchange rate.' : ''}
      </p>
    </>
  );
}

/** Analyst price targets (low, average, high against today's price), ratings and results against forecast. */
export function AnalystsSection({ a, price }: { a: Analysts | null; price: number | null }) {
  if (!a) return null;
  const lo = a.low ?? a.mean, hi = a.high ?? a.mean;
  const min = Math.min(...[lo, price].filter((x): x is number => x != null)), max = Math.max(...[hi, price].filter((x): x is number => x != null));
  const at = (v: number) => (max > min ? ((v - min) / (max - min)) * 100 : 50);
  const money = (v: number | null) => (v == null ? '–' : v.toFixed(v < 10 ? 2 : 1));
  const total = a.trend ? a.trend.buy + a.trend.hold + a.trend.sell : 0;
  return (
    <>
      <h3>What analysts say</h3>
      {a.mean != null && (
        <>
          <p className="small">
            Average price target <b>{money(a.mean)}{a.currency ? ` ${a.currency}` : ''}</b>
            {price != null && <>, <b className={a.mean >= price ? 'good' : 'bad'}>{pct(a.mean / price - 1, true)}</b> from today's {money(price)}</>}
            {a.low != null && a.high != null && <> (range {money(a.low)} to {money(a.high)})</>}
            {a.count ? <> from {a.count} analyst{a.count === 1 ? '' : 's'}</> : null}.
          </p>
          {lo != null && hi != null && price != null && (<>
            <div className="target-bar" aria-hidden="true">
              <span className="target-range" style={{ left: `${at(lo)}%`, width: `${Math.max(1, at(hi) - at(lo))}%` }} />
              <span className="target-mean" style={{ left: `${at(a.mean)}%` }} title="Average target" />
              <span className="target-price" style={{ left: `${at(price)}%` }} title="Price today" />
            </div>
            <p className="mix-key"><span><i className="key-today" />Today</span><span><i style={{ background: 'var(--accent)' }} />Average target</span><span><i style={{ background: 'color-mix(in srgb, var(--accent) 30%, var(--grid))' }} />Low to high</span></p>
          </>)}
        </>
      )}
      {a.trend && total > 0 && (
        <div className="mix-row ratings">
          <span className="small">Ratings{a.ratingKey ? ` · ${a.ratingKey}` : ''}</span>
          <span className="mix-track" aria-label={`${a.trend.buy} buy, ${a.trend.hold} hold, ${a.trend.sell} sell`}>
            <i style={{ width: `${(a.trend.buy / total) * 100}%`, background: 'var(--good)' }} />
            <i style={{ width: `${(a.trend.hold / total) * 100}%`, background: 'var(--muted)' }} />
            <i style={{ width: `${(a.trend.sell / total) * 100}%`, background: 'var(--bad)' }} />
          </span>
          <span className="small muted">{a.trend.buy} buy · {a.trend.hold} hold · {a.trend.sell} sell</span>
        </div>
      )}
      {a.beats.length > 0 && (
        <table className="moves">
          <thead><tr><th>Results</th><th className="num">Earnings a share</th><th className="num">Forecast</th><th className="num">Beat or miss</th></tr></thead>
          <tbody>
            {a.beats.map((b) => (
              <tr key={b.period}><th scope="row">{b.period}</th><td className="num">{b.actual.toFixed(3)}</td><td className="num">{b.estimate.toFixed(3)}</td><td className={`num ${b.surprise >= 0 ? 'good' : 'bad'}`}>{b.surprise >= 0 ? 'Beat ' : 'Missed '}{pct(Math.abs(b.surprise))}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small">From {a.source}. Analysts are often wrong and tend to be optimistic: treat targets as one view, not a forecast. {a.source === 'Company figures' ? '' : 'Rows with Metric Price target or EPS forecast in Company figures fill in what Yahoo lacks.'}</p>
    </>
  );
}
