import { useEffect, useMemo, useState } from 'react';
import { anyFinancials, similarTickers, valuation } from '../data/companyData';
import type { Valuation } from '../model/fundamentals';
import type { Financials } from '../model/company';
import type { CompanyNote } from '../model/events';
import type { Measure, Peer } from '../model/peers';
import { MEASURES, choosePeers, compareRow, measureTable, peersFromNotes } from '../model/peers';

const pct = (x: number | null | undefined, dp = 0) => (x == null || !Number.isFinite(x) ? '–' : `${(x * 100).toFixed(dp)}%`);
const signedPct = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(0)}%`);
const signedPts = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(1)} pts`);
const tone = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? undefined : x >= 0 ? 'good' : 'bad');

/** Big amounts in a company's own currency, e.g. "$61.0bn". */
function big(n: number | null | undefined, cur: string): string {
  if (n == null || !Number.isFinite(n)) return '–';
  const sym = ({ USD: '$', NZD: 'NZ$', AUD: 'A$', '': '' } as Record<string, string>)[cur] ?? `${cur} `;
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e9) return `${s}${sym}${(a / 1e9).toFixed(a >= 1e11 ? 0 : 1)}bn`;
  if (a >= 1e6) return `${s}${sym}${(a / 1e6).toFixed(0)}m`;
  return `${s}${sym}${a.toFixed(2)}`;
}

type Loaded = { state: 'loading' } | { state: 'done'; fin: Financials | null } | { state: 'error' };

/** The company beside similar companies: a summary table and one measure year by year. */
export function CompanyCompare({ name, ticker, symbol, fin, notes }: { name: string; ticker: string; symbol: string; fin: Financials | null; notes: CompanyNote[] }) {
  const mine = useMemo(() => peersFromNotes(notes), [notes]);
  const [yahoo, setYahoo] = useState<{ state: 'idle' | 'loading' | 'done' | 'error'; list: string[]; message?: string }>({ state: 'idle', list: [] });
  useEffect(() => {
    if (mine.length || !symbol) return;
    let live = true;
    setYahoo({ state: 'loading', list: [] });
    similarTickers(symbol).then((list) => live && setYahoo({ state: 'done', list }), (e: unknown) => live && setYahoo({ state: 'error', list: [], message: e instanceof Error ? e.message : String(e) }));
    return () => { live = false; };
  }, [mine.length, symbol]);
  const peers = useMemo(() => choosePeers(mine, yahoo.list, ticker || symbol), [mine, yahoo.list, ticker, symbol]);

  const [figs, setFigs] = useState<Record<string, Loaded>>({});
  const key = peers.map((p) => `${p.name}|${p.ticker}`).join(',');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setFigs((was) => Object.fromEntries(peers.map((p) => {
      const k = p.ticker || p.name;
      return [k, was[k]?.state === 'done' ? was[k] : { state: 'loading' } as Loaded];
    })));
    for (const p of peers) {
      const k = p.ticker || p.name;
      anyFinancials(p.name, p.ticker).then(
        (r) => live && setFigs((f) => ({ ...f, [k]: { state: 'done', fin: r.fin } })),
        () => live && setFigs((f) => ({ ...f, [k]: { state: 'error' } })),
      );
    }
    return () => { live = false; };
  }, [key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // P/E and forward P/E for the company and each peer (Yahoo; a ticker only).
  const [vals, setVals] = useState<Record<string, Valuation | null>>({});
  const symbols = [symbol, ...peers.map((p) => p.ticker)].filter(Boolean);
  useEffect(() => {
    let live = true;
    for (const sym of symbols) valuation(sym).then((v) => live && setVals((x) => ({ ...x, [sym]: v })), () => undefined);
    return () => { live = false; };
  }, [symbols.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const peOf = (t: string, self: boolean) => vals[self ? symbol : t] ?? null;
  const ratio = (x: number | null | undefined) => (x == null ? '–' : x.toFixed(1));

  const [span, setSpan] = useState(3);
  const [measure, setMeasure] = useState<Measure>('revenue');

  if (!peers.length) {
    if (yahoo.state === 'loading') return <><h3>Compared with similar companies</h3><p className="muted small">Finding similar companies…</p></>;
    return (
      <>
        <h3>Compared with similar companies</h3>
        <p className="muted small">
          {yahoo.state === 'error' ? `${yahoo.message} ` : ''}
          No comparison companies yet. Add rows with Kind <code>Peer</code> to the <code>Company notes</code> tab: Headline = the company and its ticker, e.g. <code>Example Co (EXC)</code>, Detail = why it's comparable.
        </p>
      </>
    );
  }

  const entries = [{ name, ticker, fin, self: true, peer: null as Peer | null }, ...peers.map((p) => {
    const l = figs[p.ticker || p.name];
    return { name: p.name, ticker: p.ticker, fin: l?.state === 'done' ? l.fin : null, self: false, peer: p };
  })];
  const loading = peers.filter((p) => (figs[p.ticker || p.name]?.state ?? 'loading') === 'loading').length;
  const rows = entries.map((e) => ({ ...compareRow(e.name, e.ticker, e.fin, span), self: e.self }));
  const m = MEASURES.find((x) => x.key === measure)!;
  const table = measureTable(entries.map((e) => ({ name: e.name, fin: e.fin })), measure, span);
  const currencies = [...new Set(rows.map((r) => r.currency).filter(Boolean))];
  const missing = rows.filter((r) => !r.self && r.year == null && figs[r.ticker || r.name]?.state === 'done');
  const failed = peers.filter((p) => figs[p.ticker || p.name]?.state === 'error');

  return (
    <>
      <h3>Compared with similar companies</h3>
      <div className="chips" role="group" aria-label="Years to compare">
        {[3, 5].map((n) => (
          <button key={n} className={`chip${span === n ? ' on' : ''}`} aria-pressed={span === n} onClick={() => setSpan(n)}>Last {n} years</button>
        ))}
      </div>
      {loading > 0 && <p className="muted small">Loading figures for {loading} {loading === 1 ? 'company' : 'companies'}…</p>}
      {failed.length > 0 && (
        <p className="warn small">
          Couldn't load figures for {failed.map((p) => p.name).join(', ')} (Yahoo may be busy).{' '}
          <button className="ghost small" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </p>
      )}
      <div className="hscroll">
        <table className="grid-table fin compare">
          <thead>
            <tr>
              <th>Company</th><th>P/E</th><th>Forward P/E</th><th>Revenue change</th><th>A year</th><th>Operating margin</th><th>Change</th>
              <th>Net margin</th><th>Profit change</th><th>EPS change</th><th>Free cash flow margin</th><th>Gross margin</th><th>Revenue</th><th>Latest year</th>
            </tr>
          </thead>
          <tbody>
            {rows.filter((r) => r.self || r.year != null).map((r) => (
              <tr key={r.name} className={r.self ? 'self' : undefined}>
                <th>{r.self ? <strong>{r.name}</strong> : r.name}{r.ticker && r.ticker !== r.name ? <small className="muted"> {r.ticker}</small> : null}</th>
                <td>{ratio(peOf(r.ticker, r.self)?.pe)}</td>
                <td>{ratio(peOf(r.ticker, r.self)?.forwardPe)}</td>
                <td className={tone(r.revenueChange)}>{signedPct(r.revenueChange)}</td>
                <td>{signedPct(r.revenueYearly)}</td>
                <td>{pct(r.operatingMargin)}</td>
                <td className={tone(r.operatingMarginChange)}>{signedPts(r.operatingMarginChange)}</td>
                <td>{pct(r.netMargin)}</td>
                <td className={tone(r.netIncomeChange)}>{signedPct(r.netIncomeChange)}</td>
                <td className={tone(r.epsChange)}>{signedPct(r.epsChange)}</td>
                <td>{pct(r.fcfMargin)}</td>
                <td>{pct(r.grossMargin)}</td>
                <td>{big(r.revenue, r.currency)}</td>
                <td>{r.year ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h4>Year by year</h4>
      <div className="chips" role="group" aria-label="Measure">
        {MEASURES.map((x) => (
          <button key={x.key} className={`chip${measure === x.key ? ' on' : ''}`} aria-pressed={measure === x.key} onClick={() => setMeasure(x.key)}>{x.label}</button>
        ))}
      </div>
      <div className="hscroll">
        <table className="grid-table fin compare">
          <thead><tr><th>{m.label}</th>{table.years.map((y) => <th key={y}>{y}</th>)}<th>Change</th></tr></thead>
          <tbody>
            {table.rows.map((r, i) => {
              const cur = rows[i]?.currency ?? '';
              if (!entries[i].self && r.values.every((v) => v == null)) return null;
              return (
                <tr key={r.name} className={entries[i].self ? 'self' : undefined}>
                  <th>{entries[i].self ? <strong>{r.name}</strong> : r.name}</th>
                  {r.values.map((v, k) => <td key={k}>{v == null ? '–' : m.kind === 'ratio' ? pct(v, 1) : big(v, cur)}</td>)}
                  <td className={tone(r.change)}>{m.kind === 'ratio' ? signedPts(r.change) : signedPct(r.change)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {mine.some((p) => p.why) && (
        <ul className="small">
          {mine.filter((p) => p.why).map((p) => (
            <li key={p.ticker || p.name}><strong>{p.name}</strong>: {p.why}{p.url && <> <a href={p.url} target="_blank" rel="noreferrer">Source</a></>}</li>
          ))}
        </ul>
      )}
      <p className="muted small">
        {mine.length ? <>Comparison companies from <code>Peer</code> rows in your <code>Company notes</code> tab.</> : <>Comparison companies suggested by Yahoo Finance (companies people look at alongside this one); add <code>Peer</code> rows to the <code>Company notes</code> tab to choose your own.</>}
        {' '}Changes run from {span} years before each company's latest year (or its earliest year shown). Margins are a share of revenue; margin changes are in percentage points.
        {currencies.length > 1 ? ` Amounts are in each company's own currency (${currencies.join(', ')}), so compare the percentages rather than the amounts.` : ''}
        {missing.length ? ` No figures found for ${missing.map((r) => r.name).join(', ')}.` : ''}
        {' '}Only tickers are sent to look these up.
      </p>
    </>
  );
}
