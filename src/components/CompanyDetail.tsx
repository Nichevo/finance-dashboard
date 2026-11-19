import { useEffect, useState } from 'react';
import type { SecCompany, WikiSummary } from '../data/companyData';
import { secCompany, wikiSummary } from '../data/companyData';
import type { Fmt } from '../format';
import { checks } from '../model/company';
import type { Company } from '../model/portfolio';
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
  const sym = cur === 'USD' ? '$' : `${cur} `;
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e9) return `${s}${sym}${(a / 1e9).toFixed(a >= 1e11 ? 0 : 1)}bn`;
  if (a >= 1e6) return `${s}${sym}${(a / 1e6).toFixed(0)}m`;
  return `${s}${sym}${Math.round(a).toLocaleString('en-US')}`;
}
const pct = (x: number | null) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(1)}%`);

/** Deeper information on one of the biggest company exposures. */
export function CompanyDetail({ company, fmt, onClose }: { company: Company; fmt: Fmt; onClose: () => void }) {
  const sec = useLoad<SecCompany | null>(() => secCompany(company.name, company.ticker), `${company.name}|${company.ticker}`);
  const secName = sec.state === 'done' && sec.value ? sec.value.profile.name : '';
  const wiki = useLoad<WikiSummary | null>(() => wikiSummary(company.name), company.name);
  const q = encodeURIComponent(company.ticker || company.name);

  return (
    <section className="card company" id="company-detail">
      <div className="card-head">
        <h2>{company.name}</h2>
        <button className="ghost small" onClick={onClose}>Close</button>
      </div>
      <p className="muted small">
        {[company.sector, company.country, sec.state === 'done' && sec.value ? sec.value.entry.ticker : company.ticker].filter(Boolean).join(' · ')}
        {' · '}Your exposure: {fmt.pct(company.share)}{Number.isFinite(company.total) ? `, ${fmt.money(company.total)}` : ''}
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

      <h3>Revenue and profit over time</h3>
      {sec.state === 'loading' && <p className="muted small">Loading figures from the SEC…</p>}
      {sec.state === 'error' && <p className="warn small">{sec.message}</p>}
      {sec.state === 'done' && !sec.value && (
        <p className="muted small">
          No SEC figures: it isn't listed in the US, or its name doesn't match. Add a <code>Ticker</code> column to your top-companies tab (e.g. NVDA) to match it exactly.
          For companies listed elsewhere, use the links below.
        </p>
      )}
      {sec.state === 'done' && sec.value && <Figures c={sec.value} />}

      <h3>Annual reports and more</h3>
      <ul className="link-list small">
        {sec.state === 'done' && sec.value?.profile.annual.map((f) => (
          <li key={f.url}><a href={f.url} target="_blank" rel="noreferrer">{f.form} annual report, year to {f.period || f.filed}</a></li>
        ))}
        {sec.state === 'done' && sec.value && <li><a href={sec.value.profile.filingsUrl} target="_blank" rel="noreferrer">All annual reports on the SEC site</a></li>}
        {sec.state === 'done' && sec.value?.profile.website && <li><a href={sec.value.profile.website.startsWith('http') ? sec.value.profile.website : `https://${sec.value.profile.website}`} target="_blank" rel="noreferrer">Company website</a></li>}
        <li><a href={`https://www.google.com/search?q=${encodeURIComponent(`simply wall st ${company.ticker || secName || company.name}`)}`} target="_blank" rel="noreferrer">Simply Wall St analysis (search)</a></li>
        <li><a href={`https://www.google.com/finance?q=${q}`} target="_blank" rel="noreferrer">Share price (Google Finance)</a></li>
        <li><a href={`https://www.google.com/search?q=${encodeURIComponent(`${secName || company.name} investor relations annual report`)}`} target="_blank" rel="noreferrer">Investor relations and annual report (search)</a></li>
      </ul>
      <p className="muted small">Only the company's name or ticker is sent to look these up, never your amounts.</p>
    </section>
  );
}

function Figures({ c }: { c: SecCompany }) {
  const f = c.financials;
  if (!f.years.length) return <p className="muted small">The SEC has no yearly figures for {c.profile.name || c.entry.title}.</p>;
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
        fmtY={(n) => big(n, cur)}
        zero={0}
        height={220}
        xEvery={2}
        label={`Revenue, profit and free cash flow of ${c.profile.name}`}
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
        From annual reports filed with the SEC ({c.profile.industry || 'industry not given'}), by the calendar year each financial year ends in, in {cur}.
        {k.lossYears > 0 ? ` Made a loss in ${k.lossYears} of these ${ys.length} years.` : ` Profitable in all ${ys.length} years shown.`}
      </p>
    </>
  );
}
