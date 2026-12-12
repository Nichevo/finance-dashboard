import { useEffect, useMemo, useState } from 'react';
import type { SecCompany, WikiSummary } from '../data/companyData';
import { analysts, guessTicker, news, priceHistory, secCompany, valuation, wikiSummary, yahooFinancials, yahooHalves } from '../data/companyData';
import type { Valuation } from '../model/fundamentals';
import type { HalfFigures } from '../model/halves';
import { mergeSheetYears, sheetHalves } from '../model/sheetYears';
import { YearTable } from './YearTable';
import { trailingYield } from './Markets';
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
import { AnalystsSection, DividendsSection, Glance, ValuationSection } from './CompanyGlance';
import type { Analysts } from '../model/analysts';
import { mergeAnalysts, sheetAnalysts } from '../model/analysts';
import type { Holding } from '../model/invest';
import { averageCost, beta, holdingSector, buyEvents, explainMoves, trading, dividends, expectDefs, homeIndex, impliedGrowth, imputationOf, pastGrowth, peBand, perYear, position, range52, rebaseOn, scorecard, totalReturn, valueChecks } from '../model/glance';
import { comingUp, nextDividends, nextResults, upcomingNotes } from '../model/upcoming';
import { defaultsOf } from '../model/scenario';
import { peMemo } from '../model/shareAlerts';
import type { Step } from '../model/comove';
import { basket, sectorFund, step, together } from '../model/comove';
import { membersFor } from '../model/indexMembers';
import { savePeMemo } from '../peMemo';
import { saveLook, useLookRecords, useLookWeights } from '../lookStore';
import type { LookRecord } from '../model/lookScore';
import { lookParts, lookRef, lookTotal, monthChange, ranked, yearChange } from '../model/lookScore';
import { FUNDS } from '../data/lookData';
import { LookCard } from './LookView';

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

export type CompanyPart = 'overview' | 'price' | 'results' | 'dividends' | 'checks' | 'compare' | 'news';
export const COMPANY_PARTS: { id: CompanyPart; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'price', label: 'Price' }, { id: 'results', label: 'Results' }, { id: 'dividends', label: 'Dividends' },
  { id: 'checks', label: 'Checks' }, { id: 'compare', label: 'Compare' }, { id: 'news', label: 'News and reports' },
];

/** A company's own page: section tabs (Overview, Price, Results…), a back button and previous / next company. */
export function CompanyDetail({ company, notes = [], figures = [], holdings = [], limit = 0.1, compareWith = [], fmt, onClose, part: startPart = 'overview', onPart, prev, next: nextCo }: {
  compareWith?: { name: string; symbol: string }[]; company: Pick<ResearchCompany, 'name' | 'ticker' | 'sector' | 'country' | 'share' | 'total' | 'note' | 'follow' | 'unlisted'>; notes?: CompanyNote[]; figures?: CompanyFigure[]; holdings?: Holding[]; limit?: number; fmt: Fmt; onClose: () => void;
  /** The section to start on (kept when stepping to the next company) and a callback when it changes. */
  part?: CompanyPart; onPart?: (p: CompanyPart) => void;
  prev?: { name: string; go: () => void } | null; next?: { name: string; go: () => void } | null;
}) {
  const [part, setPartState] = useState<CompanyPart>(startPart);
  const setPart = (p: CompanyPart) => {
    setPartState(p); onPart?.(p);
    const el = document.getElementById('company-detail');
    const bar = document.getElementById('companies-bar')?.getBoundingClientRect().height ?? 0;
    if (el && el.getBoundingClientRect().top < bar) window.scrollTo({ top: window.scrollY + el.getBoundingClientRect().top - bar - 8 });
  };
  // The SEC covers US-listed companies; NZX, ASX and other listings get their figures from Yahoo Finance.
  const outsideSec = /^(nz|new zealand|au|australia)$/i.test(company.country ?? '') || /\.(NZ|AX)$/i.test(company.ticker);
  const sec = useLoad<SecCompany | null>(() => (outsideSec ? Promise.resolve(null) : secCompany(company.name, company.ticker)), `${company.name}|${company.ticker}`);
  const secName = sec.state === 'done' && sec.value ? sec.value.profile.name : '';
  const wiki = useLoad<WikiSummary | null>(() => wikiSummary(company.name), company.name);
  const headlines = useLoad<NewsItem[]>(() => news(company.name), `news:${company.name}`);
  // Ticker: the one you gave, else the SEC's match (US companies), else a guess from a name search.
  const homeAbroad = /^(nz|new zealand|au|australia)$/i.test(company.country ?? '');
  // A ticker that finds no prices (e.g. TSMC.TPE) is treated as missing, so the name search can find the right one.
  const given = company.unlisted ? '' : company.ticker;
  const check = useLoad<boolean>(() => (given ? priceHistory(priceSymbol(given, company.country), '1y').then((h) => !!h, () => true) : Promise.resolve(false)), `check:${given}|${company.country ?? ''}`);
  const missed = given && check.state === 'done' && !check.value ? priceSymbol(given, company.country) : '';
  const usable = given && !missed ? given : '';
  const guess = useLoad<TickerGuess | null>(() => (company.unlisted || !(given ? missed : true) ? Promise.resolve(null) : guessTicker(company.name, company.country)), `guess:${company.name}|${given}|${missed}`);
  const secTicker = sec.state === 'done' && sec.value ? sec.value.entry.ticker : '';
  const guessed = guess.state === 'done' && guess.value && guess.value.symbol !== missed ? guess.value.symbol : '';
  const ticker = company.unlisted ? '' : usable || (homeAbroad ? guessed || secTicker : secTicker || guessed) || (missed ? given : '');
  const tickerWaiting = !company.unlisted && ((!!given && check.state === 'loading') || (!usable && (guess.state === 'loading' || (!homeAbroad && sec.state === 'loading'))));
  const isGuess = !usable && !!ticker && ticker === guessed && ticker !== secTicker;
  const q = encodeURIComponent(ticker || company.name);
  const nz = /^(nz|new zealand)$/i.test(company.country ?? '') || /\.NZ$/i.test(ticker);
  const nzCode = /\.NZ$/i.test(ticker) || !ticker.includes('.') ? ticker.replace(/\.NZ$/i, '').toUpperCase() : '';
  const secFigures = sec.state === 'done' && sec.value && sec.value.financials.years.length ? sec.value : null;
  const yahooSymbol = priceSymbol(ticker, company.country);
  const needYahoo = sec.state === 'done' && !secFigures && !tickerWaiting && !!yahooSymbol;
  const yahoo = useLoad<Financials | null>(() => (needYahoo ? yahooFinancials(yahooSymbol) : Promise.resolve(null)), `fund:${needYahoo}|${yahooSymbol}`);
  const baseFin = secFigures ? secFigures.financials : yahoo.state === 'done' && yahoo.value?.years.length ? yahoo.value : null;
  // Earlier years (and half years) typed into the Company figures tab fill what the SEC or Yahoo lack.
  const fin = useMemo(() => mergeSheetYears(baseFin, figures), [baseFin, figures]);
  const value = useLoad<Valuation | null>(() => (yahooSymbol && !tickerWaiting ? valuation(yahooSymbol).catch(() => null) : Promise.resolve(null)), `value:${yahooSymbol}|${tickerWaiting}`);
  const halvesFor = async (): Promise<HalfFigures[]> => {
    const fromSheet = sheetHalves(figures);
    // Yahoo keeps only a quarter or two for most NZX and ASX companies: not worth a chart on its own.
    const yh = !secFigures && yahooSymbol ? await yahooHalves(yahooSymbol).catch(() => []) : [];
    const fromSource = secFigures ? secFigures.halves : yh.length >= 3 ? yh : [];
    return fromSheet.length > fromSource.length ? fromSheet : fromSource;
  };
  const today = useLoad<PriceHistory | null>(() => (yahooSymbol && !tickerWaiting ? priceHistory(yahooSymbol, '1y') : Promise.resolve(null)), `today:${yahooSymbol}|${tickerWaiting}`);
  const lastPrice = today.state === 'done' && today.value?.closes.length ? today.value.closes[today.value.closes.length - 1] : null;
  const events: CompanyEvent[] = [...(sec.state === 'done' && sec.value ? secEvents(sec.value.profile) : []), ...noteEvents(notes)];
  // The quick read, valuation and dividends use ten years of prices (cached, shared with the chart's 10-year view).
  const long = useLoad<PriceHistory | null>(() => (yahooSymbol && !tickerWaiting ? priceHistory(yahooSymbol, '10y').catch(() => null) : Promise.resolve(null)), `long:${yahooSymbol}|${tickerWaiting}`);
  const longH = long.state === 'done' ? long.value : null;
  const priceH = longH ?? (today.state === 'done' ? today.value : null);
  const r = range52(priceH);
  const band = useMemo(() => peBand(longH, fin), [longH, fin]);
  const fromYahoo = useLoad<Analysts | null>(() => (yahooSymbol && !tickerWaiting ? analysts(yahooSymbol).catch(() => null) : Promise.resolve(null)), `analysts:${yahooSymbol}|${tickerWaiting}`);
  const analystView = useMemo(() => mergeAnalysts(fromYahoo.state === 'done' ? fromYahoo.value : null,
    sheetAnalysts(figures, (fin?.years ?? []).filter((y) => y.eps != null && Number.isFinite(y.eps)).map((y) => ({ period: `FY${y.year}`, value: y.eps! })))), [fromYahoo, figures, fin]);
  // Remember the usual P/E range so Home can say when the price moves outside it.
  useEffect(() => { const m = peMemo(band, longH); if (m && yahooSymbol) savePeMemo(yahooSymbol, m); }, [band, longH, yahooSymbol]);
  const imputed = imputationOf(figures);
  const divs = useMemo(() => dividends(priceH, fin, nz ? imputed : null), [priceH, fin, nz, imputed]);
  const pos = useMemo(() => position(holdings, company.name, ticker), [holdings, company.name, ticker]);
  const avg = averageCost(pos, r?.last ?? null);
  const fxToYours = pos?.units && r ? pos.value / pos.units / r.last : null;
  const nowIso = new Date().toISOString().slice(0, 10);
  const next = useMemo(() => {
    const items = [...upcomingNotes(notes, nowIso), ...nextDividends(priceH?.dividends, nowIso, priceH?.currency ?? '')];
    const p = sec.state === 'done' && sec.value ? sec.value.profile : null;
    if (p) {
      const res = nextResults(p.announcements.filter((a) => a.items?.includes('2.02')).map((a) => a.filed), nowIso);
      if (res) items.push(res);
    }
    return comingUp(items, nowIso, 200);
  }, [notes, priceH, sec, nowIso]);
  const sameCur = !!fin && !!priceH && (!priceH.currency || priceH.currency === fin.currency);
  const lastEps = fin ? [...fin.years].reverse().find((y) => y.eps != null && Number.isFinite(y.eps))?.eps ?? null : null;
  const expectedNow = sameCur && r ? impliedGrowth(r.last, lastEps, defaultsOf(expectDefs(band))) : null;
  const idx = useLoad<PriceHistory | null>(() => (yahooSymbol && !tickerWaiting ? priceHistory(homeIndex(yahooSymbol).symbol, '5y').catch(() => null) : Promise.resolve(null)), `idx:${yahooSymbol}|${tickerWaiting}`);
  const b = useMemo(() => beta(longH, idx.state === 'done' ? idx.value : null), [longH, idx]);
  // Who it moves with: its sector (NZX 50 peers in the same sector, or the US sector fund) and its home index.
  // Sector: from the company list, else the Sector column of a holdings row for it, else the index lists.
  const sectorName = useMemo(() => company.sector || holdingSector(holdings, company.name, ticker), [company.sector, company.name, holdings, ticker]);
  const peers = useMemo(() => {
    if (!/\.NZ$/i.test(yahooSymbol)) return [];
    const all = membersFor('^NZ50', {});
    const sector = sectorName || all.find((m) => m.ticker === yahooSymbol.toUpperCase())?.sector || '';
    return sector ? all.filter((m) => m.sector.toLowerCase() === sector.toLowerCase() && m.ticker !== yahooSymbol.toUpperCase()).slice(0, 6) : [];
  }, [yahooSymbol, sectorName]);
  const fund = /\.(NZ|AX)$/i.test(yahooSymbol) ? '' : sectorFund(sectorName);
  const sectorLine = useLoad<{ label: string; h: PriceHistory } | null>(async () => {
    if (tickerWaiting || !yahooSymbol) return null;
    if (peers.length >= 2) {
      const hs = await Promise.all(peers.map((m) => priceHistory(m.ticker, '1y').catch(() => null)));
      const h = basket(hs);
      return h ? { label: `NZ ${peers[0].sector.toLowerCase()} shares`, h } : null;
    }
    if (fund) { const h = await priceHistory(fund, '5y').catch(() => null); return h ? { label: `US ${sectorName.toLowerCase() || 'sector'} shares`, h } : null; }
    return null;
  }, `sectorline:${yahooSymbol}|${peers.map((m) => m.ticker).join(',')}|${fund}|${tickerWaiting}`);
  const steps = useMemo(() => {
    const out: Step[] = [];
    const sl = sectorLine.state === 'done' ? sectorLine.value : null;
    if (sl) { const s = step(sl.label, together(longH, sl.h, 2)); if (s) out.push(s); }
    const ih = idx.state === 'done' ? idx.value : null;
    if (ih) { const s = step(`the ${homeIndex(yahooSymbol).label}`, together(longH, ih, 2)); if (s) out.push(s); }
    return out;
  }, [sectorLine, idx, longH, yahooSymbol]);
  const trade = useMemo(() => trading(longH), [longH]);
  const score = useMemo(() => scorecard(fin ? companyChecks(fin) : [], valueChecks(band, expectedNow, pastGrowth(fin, 'eps'))), [fin, band, expectedNow]);
  const toChecks = () => setPart('checks');
  // Look score: worked out from what this page has loaded, and saved so the Sectors and Companies tabs can use it.
  const lookSector = useMemo(() => sectorName || [...membersFor('^NZ50', {}), ...membersFor('^GSPC', {})].find((m) => m.ticker === yahooSymbol.toUpperCase())?.sector || '', [yahooSymbol, sectorName]);
  const ref = useMemo(() => lookRef(yahooSymbol, lookSector, FUNDS), [yahooSymbol, lookSector]);
  const refH = useLoad<PriceHistory | null>(() => (yahooSymbol && !tickerWaiting ? priceHistory(ref.symbol, '1y').catch(() => null) : Promise.resolve(null)), `lookref:${ref.symbol}|${yahooSymbol}|${tickerWaiting}`);
  const lookReady = long.state === 'done' && fromYahoo.state === 'done' && refH.state === 'done' && (sec.state !== 'loading') && (!needYahoo || yahoo.state !== 'loading');
  const lookRec = useMemo<LookRecord | null>(() => {
    if (!lookReady || !yahooSymbol) return null;
    const h = longH ?? (today.state === 'done' ? today.value : null);
    const parts = lookParts({ band, checks: fin ? companyChecks(fin) : [], h, ref: { label: ref.label, h: refH.state === 'done' ? refH.value : null }, analysts: analystView });
    return { symbol: yahooSymbol.toUpperCase(), name: company.name, sector: lookSector, parts, month: monthChange(h), year: yearChange(h), asOf: new Date().toISOString().slice(0, 10) };
  }, [lookReady, yahooSymbol, longH, today, band, fin, ref, refH, analystView, company.name, lookSector]);
  useEffect(() => { if (lookRec && lookTotal(lookRec.parts).score != null) saveLook(lookRec); }, [lookRec]);
  const allLooks = useLookRecords();
  const [lookW] = useLookWeights();
  const lookAll = useMemo(() => ranked(Object.values(allLooks), lookW), [allLooks, lookW]);
  const lookAt = lookRec ? lookAll.findIndex((x) => x.symbol === lookRec.symbol) : -1;

  return (
    <section className="card company" id="company-detail" data-jump={company.name}>
      <div className="company-nav">
        <button className="linkish back" onClick={onClose}>‹ Companies</button>
        <span className="company-steps">
          <button className="ghost small" onClick={prev?.go} disabled={!prev} aria-label={prev ? `Previous: ${prev.name}` : 'Previous'} title={prev?.name}>‹</button>
          <button className="ghost small" onClick={nextCo?.go} disabled={!nextCo} aria-label={nextCo ? `Next: ${nextCo.name}` : 'Next'} title={nextCo?.name}>›</button>
        </span>
      </div>
      <h2>{company.name}</h2>
      <p className="muted small">
        {[company.sector, company.country, company.unlisted ? 'not listed' : ticker && (isGuess ? `${ticker} (guessed)` : ticker)].filter(Boolean).join(' · ')}
        {company.note ? ` · ${company.note}` : ''}
        {company.share != null && Number.isFinite(company.share) ? ` · Your exposure: ${fmt.pct(company.share)}${company.total != null && Number.isFinite(company.total) ? `, ${fmt.money(company.total)}` : ''}` : ''}
      </p>
      <div className="company-parts" role="tablist" aria-label={`${company.name} sections`}>
        {COMPANY_PARTS.map((x) => <button key={x.id} role="tab" aria-selected={part === x.id} aria-pressed={part === x.id} onClick={() => setPart(x.id)}>{x.label}</button>)}
      </div>

      <div hidden={part !== 'overview'}>
      <Glance r={r} cur={priceH?.currency ?? ''} value={value.state === 'done' ? value.value : null} band={band} divs={divs} next={next} score={score} pos={pos} limit={limit} fmt={fmt} onScore={toChecks} beta={b ? { value: b.beta, index: homeIndex(yahooSymbol).label } : null} trading={trade} steps={steps} />
      <LookCard rec={lookRec} rank={lookAt >= 0 ? lookAt + 1 : undefined} of={lookAll.length} />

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
      </div>

      <div hidden={part !== 'price'}>
      <SharePrice symbol={priceSymbol(ticker, company.country)} waiting={tickerWaiting} guessed={isGuess} missed={missed} unlisted={!!company.unlisted} events={[...events, ...buyEvents(holdings, company.name, ticker)]} avgCost={avg} compareWith={compareWith} newsName={secName || company.name} />

      <ValuationSection band={band} fin={fin} price={r?.last ?? null} priceCurrency={priceH?.currency ?? ''} />
      <AnalystsSection a={analystView} price={r?.last ?? null} />
      </div>

      <div hidden={part !== 'results'}>
      <h3>Revenue and profit over time</h3>
      {(sec.state === 'loading' || (!secFigures && sec.state === 'done' && (tickerWaiting || (needYahoo && yahoo.state === 'loading')))) && <p className="muted small">Loading figures…</p>}
      {sec.state === 'error' && <p className="warn small">{sec.message}</p>}
      {!secFigures && sec.state === 'done' && needYahoo && yahoo.state === 'error' && <p className="warn small">{yahoo.message}</p>}
      {fin && (sec.state === 'done' || sec.state === 'error') && (
        <>
          <Figures
            fin={fin}
            name={secName || company.name}
            source={`${secFigures ? `annual reports filed with the SEC (${secFigures.profile.industry || 'industry not given'})` : baseFin ? `Yahoo Finance's yearly figures for ${yahooSymbol}` : 'your Company figures tab'}${baseFin && fin !== baseFin ? ', with earlier years from your Company figures tab' : ''}`}
            halves={halvesFor}
            halvesKey={`${secFigures ? 'sec' : yahooSymbol}|${company.name}`}
            price={lastPrice}
            priceCurrency={today.state === 'done' && today.value ? today.value.currency : ''}
            value={value.state === 'done' ? value.value : null}
            history={today.state === 'done' ? today.value : null}
          />
        </>
      )}
      {!fin && sec.state === 'done' && !tickerWaiting && (!needYahoo || yahoo.state === 'done') && (
        <p className="muted small">
          No yearly figures found{yahooSymbol ? ` for ${yahooSymbol}` : ''}. Add a <code>Ticker</code> for it (e.g. NVDA, ABC.NZ or XYZ.AX) to match it exactly, or add Revenue and Net profit rows to the <code>Company figures</code> tab.
        </p>
      )}

      {fin && <MarginsAndCosts fin={fin} />}
      <ReportFigures figures={figures} />
      {fin && <CompanyForecast fin={fin} price={lastPrice} priceCurrency={today.state === 'done' && today.value ? today.value.currency : ''} />}
      </div>

      <div hidden={part !== 'dividends'}>
        {fin && (sec.state === 'done' || sec.state === 'error')
          ? <DividendsSection divs={divs} h={priceH} next={next} units={pos?.units ?? null} fxToYours={fxToYours} imputedKnown={imputed != null} nz={nz} fmt={fmt} />
          : <><h3>Dividends</h3><p className="muted small">{sec.state === 'loading' || tickerWaiting ? 'Loading…' : 'Needs yearly figures: see Results.'}</p></>}
      </div>

      <div hidden={part !== 'checks'}>
        {fin && (sec.state === 'done' || sec.state === 'error')
          ? <Checks fin={fin} />
          : <><h3>Checks</h3><p className="muted small">{sec.state === 'loading' || tickerWaiting ? 'Loading…' : 'Needs yearly figures: see Results.'}</p></>}
      </div>

      <div hidden={part !== 'compare'}>
      {!tickerWaiting && (fin || notes.length > 0 || !!yahooSymbol) ? (
        <CompanyCompare name={secName || company.name} ticker={ticker} symbol={yahooSymbol} fin={fin} notes={notes} />
      ) : <p className="muted small">{tickerWaiting ? 'Loading…' : 'Nothing to compare yet: add a Ticker for this company.'}</p>}
      </div>

      <div hidden={part !== 'news'}>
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
      </div>
    </section>
  );
}

/** P/E today: Yahoo's when it has one, else the last price over the latest yearly EPS (same currency only). */
export function peNow(value: Valuation | null, fin: Financials, price: number | null, priceCurrency: string): number | null {
  if (value?.pe != null) return value.pe;
  const eps = [...fin.years].reverse().find((y) => y.eps != null)?.eps;
  return price && eps && eps > 0 && (!priceCurrency || priceCurrency === fin.currency) ? price / eps : null;
}

function Figures({ fin: f, name, source, halves, halvesKey, price: px, priceCurrency, value, history }: {
  fin: Financials; name: string; source: string;
  halves: () => Promise<HalfFigures[]>; halvesKey: string;
  price: number | null; priceCurrency: string; value: Valuation | null; history?: PriceHistory | null;
}) {
  const [mode, setMode] = useState<'years' | 'halves'>('years');
  const hs = useLoad<HalfFigures[]>(() => (mode === 'halves' ? halves() : Promise.resolve([])), `${halvesKey}|${mode}`);
  if (!f.years.length) return <p className="muted small">No yearly figures for {name}.</p>;
  const k = checks(f);
  const cur = f.currency;
  const ys = f.years;
  const last = ys[ys.length - 1];
  const pe = peNow(value, f, px, priceCurrency);
  const yld = trailingYield(history ?? null);
  const halfList = mode === 'halves' && hs.state === 'done' ? hs.value : [];
  const quarters = halfList.length > 0 && halfList.every((h) => h.months === 3);
  return (
    <>
      <div className="tiles">
        <Tile label={`Revenue ${last.year}`} value={big(last.revenue, cur)} sub={k.revenueGrowth != null ? `${pct(k.revenueGrowth)} a year over ${k.growthYears} years` : undefined} tone={k.revenueGrowth == null ? undefined : k.revenueGrowth >= 0 ? 'good' : 'bad'} />
        <Tile label={`Profit ${last.year}`} value={big(last.netIncome, cur)} sub={`net margin ${pct(k.netMargin)}`} tone={(last.netIncome ?? 0) < 0 ? 'bad' : undefined} />
        <Tile label="P/E" value={pe != null ? pe.toFixed(1) : '–'} sub={[value?.forwardPe != null ? `forward ${value.forwardPe.toFixed(1)}` : '', yld != null ? `yield ${pct(yld)}` : ''].filter(Boolean).join(' · ') || 'price ÷ earnings per share'} />
        <Tile label="Free cash flow" value={big(last.freeCashFlow, cur)} sub={`${pct(k.fcfMargin)} of revenue`} tone={(last.freeCashFlow ?? 0) < 0 ? 'bad' : undefined} />
      </div>
      <div className="segmented sort-switch" role="group" aria-label="Years or half years">
        <button aria-pressed={mode === 'years'} onClick={() => setMode('years')}>Years</button>
        <button aria-pressed={mode === 'halves'} onClick={() => setMode('halves')}>Half years</button>
      </div>
      {mode === 'years' && (
        <>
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
            xEvery={ys.length > 8 ? 2 : 1}
            label={`Revenue, profit and free cash flow of ${name}`}
          />
          <YearTable
            label={`Yearly figures of ${name}`}
            cols={ys.map((y) => String(y.year))}
            rows={[
              { label: 'Revenue', values: ys.map((y) => y.revenue), fmt: (n) => big(n, cur), change: 'pct' },
              { label: 'Operating profit', values: ys.map((y) => y.operatingIncome), fmt: (n) => big(n, cur), change: 'pct', bad: (n) => n < 0 },
              { label: 'Profit', values: ys.map((y) => y.netIncome), fmt: (n) => big(n, cur), change: 'pct', bad: (n) => n < 0 },
              { label: 'Net margin', values: ys.map((y) => (y.netIncome != null && y.revenue ? y.netIncome / y.revenue : undefined)), fmt: (n) => pct(n), change: 'pts' },
              { label: 'Free cash flow', values: ys.map((y) => y.freeCashFlow), fmt: (n) => big(n, cur), change: 'pct', bad: (n) => n < 0 },
              { label: 'Capital spending', values: ys.map((y) => (y.capex != null ? Math.abs(y.capex) : undefined)), fmt: (n) => big(n, cur), change: 'pct', good: 'none' },
              { label: 'Capex share of revenue', values: ys.map((y) => (y.capex != null && y.revenue ? Math.abs(y.capex) / y.revenue : undefined)), fmt: (n) => pct(n), change: 'pts', good: 'none' },
              { label: 'EPS', values: ys.map((y) => y.eps), fmt: (n) => n.toFixed(2), change: 'pct', bad: (n) => n < 0 },
              { label: 'Dividend per share', values: ys.map((y) => y.dps), fmt: (n) => n.toFixed(2), change: 'pct' },
            ]}
          />
          <p className="muted small">
            From {source}, by the calendar year each financial year ends in{cur ? `, in ${cur}` : ''}. The % change is on the year before. Capital spending is what the company paid for buildings, equipment and other long-term assets; free cash flow is operating cash flow less it.
            {k.lossYears > 0 ? ` Made a loss in ${k.lossYears} of these ${ys.length} years.` : ` Profitable in all ${ys.length} years shown.`}
          </p>
        </>
      )}
      {mode === 'halves' && hs.state === 'loading' && <p className="muted small">Loading half years…</p>}
      {mode === 'halves' && hs.state === 'error' && <p className="warn small">{hs.message}</p>}
      {mode === 'halves' && hs.state === 'done' && !halfList.length && (
        <p className="muted small">No half-year figures yet. Yahoo doesn't keep them for most NZX and ASX companies, so they come from rows with Period <code>HY2026</code> (and <code>FY2026</code>) for Revenue and Net profit in the <code>Company figures</code> tab, which the monthly notes run fills in.</p>
      )}
      {halfList.length > 0 && (
        <>
          <LineChart
            dates={halfList.map((h) => h.label)}
            lines={[
              { key: 'rev', label: 'Revenue', values: halfList.map((h) => h.revenue ?? NaN), colour: 'var(--accent)', bold: true },
              { key: 'ni', label: 'Profit', values: halfList.map((h) => h.netIncome ?? NaN), colour: 'var(--need)' },
            ]}
            fmtY={(n) => big(n, cur === 'USD' ? cur : '')}
            zero={0}
            height={200}
            xEvery={halfList.length > 8 ? 2 : 1}
            label={`${quarters ? 'Quarterly' : 'Half-year'} revenue and profit of ${name}`}
          />
          <YearTable
            label={`${quarters ? 'Quarterly' : 'Half-year'} figures of ${name}`}
            cols={halfList.map((h) => h.label)}
            lag={quarters ? 4 : 2}
            rows={[
              { label: 'Revenue', values: halfList.map((h) => h.revenue), fmt: (n) => big(n, cur), change: 'pct' },
              { label: 'Operating profit', values: halfList.map((h) => h.operatingIncome), fmt: (n) => big(n, cur), change: 'pct', bad: (n) => n < 0 },
              { label: 'Profit', values: halfList.map((h) => h.netIncome), fmt: (n) => big(n, cur), change: 'pct', bad: (n) => n < 0 },
              { label: 'EPS', values: halfList.map((h) => h.eps), fmt: (n) => n.toFixed(2), change: 'pct', bad: (n) => n < 0 },
            ]}
          />
          <p className="muted small">
            {quarters ? 'Three-month periods: this company reports quarterly.' : 'H1 is the first half of the financial year ending in that year; H2 is the full year less H1.'}
            {' '}The % change is against the same {quarters ? 'quarter' : 'half'} a year before.
          </p>
        </>
      )}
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
      <h3 id="company-checks">Checks</h3>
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
const WORLD = { symbol: 'URTH', label: 'MSCI World' };
type Range = typeof RANGES[number];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const price = (n: number, cur: string) => `${cur === 'USD' || cur === 'NZD' ? '$' : cur === 'AUD' ? 'A$' : cur ? `${cur} ` : ''}${n >= 1000 ? Math.round(n).toLocaleString('en-US') : n.toFixed(2)}`;

/** Share price over 1, 5 or 10 years, with the change, yearly growth and distance from the high. */
function SharePrice({ symbol, waiting, guessed, missed = '', unlisted = false, events, avgCost, compareWith = [], newsName }: { symbol: string; waiting: boolean; guessed: boolean; missed?: string; unlisted?: boolean; events: CompanyEvent[]; avgCost: number | null; compareWith?: { name: string; symbol: string }[]; newsName: string }) {
  const [range, setRange] = useState<Range>('5y');
  const home = homeIndex(symbol);
  const [vsHome, setVsHome] = useState(false);
  const [vsWorld, setVsWorld] = useState(false);
  const [tr, setTr] = useState(false);
  const [showCost, setShowCost] = useState(true);
  const homeH = useLoad<PriceHistory | null>(() => (vsHome && symbol ? priceHistory(home.symbol, range).catch(() => null) : Promise.resolve(null)), `${home.symbol}|${range}|${vsHome}`);
  const worldH = useLoad<PriceHistory | null>(() => (vsWorld && symbol ? priceHistory(WORLD.symbol, range).catch(() => null) : Promise.resolve(null)), `${WORLD.symbol}|${range}|${vsWorld}`);
  const [other, setOther] = useState('');
  const otherC = compareWith.find((c) => c.symbol === other && c.symbol !== symbol) ?? null;
  const otherH = useLoad<PriceHistory | null>(() => (otherC ? priceHistory(otherC.symbol, range).catch(() => null) : Promise.resolve(null)), `${otherC?.symbol ?? ''}|${range}`);
  const [moveNews, setMoveNews] = useState<NewsItem[]>([]);
  const [flash, setFlash] = useState<number | null>(null);
  const h = useLoad<PriceHistory | null>(() => (symbol ? priceHistory(symbol, range) : Promise.resolve(null)), `${symbol}|${range}`);
  const hist = h.state === 'done' ? h.value : null;
  const moves = useMemo(() => (hist ? bigMoves(hist) : []), [hist]);
  // "Why it moved": a dated news search around each big move (Google News understands after:/before:).
  useEffect(() => {
    let live = true;
    setMoveNews([]);
    const day = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
    moves.forEach((m) => {
      const q = `${newsName} after:${day(m.date, -3)} before:${day(m.date, 4)}`;
      if (q.length <= 80) news(q).then((items) => live && setMoveNews((x) => [...x, ...items]), () => undefined);
    });
    return () => { live = false; };
  }, [moves, newsName]);
  const all = hist ? [...events, ...priceEvents(hist), ...explainMoves(moves, moveNews)] : events;
  const { shown, chips } = useEventFilter(all);
  const markers = hist ? placeEvents(shown, hist.dates) : [];
  const tapMarker = (n: number) => {
    setFlash(n);
    document.getElementById(`event-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    setTimeout(() => setFlash((f) => (f === n ? null : f)), 1500);
  };
  if (waiting) return <><h3>Share price</h3><p className="muted small">Loading…</p></>;
  if (unlisted) return <><h3>Share price</h3><p className="muted small">Not listed on a share market, so there's no share price.</p></>;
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
      {missed && missed !== symbol && <p className="warn small">Ticker {missed} wasn't found, so this shows {symbol} (found from the name). Put {symbol} in the watchlist's Ticker column if it's the right company.</p>}
      <div className="chips" role="group" aria-label="Price range">
        {RANGES.map((r) => (
          <button key={r} className={`chip${range === r ? ' on' : ''}`} aria-pressed={range === r} onClick={() => setRange(r)}>
            {r === '1y' ? '1 year' : r === '5y' ? '5 years' : '10 years'}
          </button>
        ))}
      </div>
      {h.state === 'loading' && <p className="muted small">Loading prices…</p>}
      {h.state === 'error' && <p className="warn small">{h.message}</p>}
      {h.state === 'done' && !st && <p className="muted small">No prices found for {symbol}. Check the ticker uses Yahoo Finance's format: the US code (TSM, AVGO), or the home code with an exchange suffix (PEB.NZ, CSL.AX, 2330.TW). For a private company put <code>private</code> as its ticker.</p>}
      {h.state === 'done' && h.value && st && (
        <>
          <div className="chips" role="group" aria-label="Compare and show">
            <button className={`chip${vsHome ? ' on' : ''}`} aria-pressed={vsHome} onClick={() => setVsHome(!vsHome)}>vs {home.label}</button>
            <button className={`chip${vsWorld ? ' on' : ''}`} aria-pressed={vsWorld} onClick={() => setVsWorld(!vsWorld)}>vs {WORLD.label}</button>
            {compareWith.filter((c) => c.symbol !== symbol).length > 0 && (
              <select className={`chip${otherC ? ' on' : ''}`} aria-label="Compare with another company" value={other} onChange={(e) => setOther(e.target.value)}>
                <option value="">vs a company…</option>
                {compareWith.filter((c) => c.symbol !== symbol).map((c) => <option key={c.symbol} value={c.symbol}>{c.name}</option>)}
              </select>
            )}
            {!!h.value.dividends?.length && <button className={`chip${tr ? ' on' : ''}`} aria-pressed={tr} onClick={() => setTr(!tr)}>With dividends</button>}
            {avgCost != null && <button className={`chip${showCost ? ' on' : ''}`} aria-pressed={showCost} onClick={() => setShowCost(!showCost)}>My average cost</button>}
          </div>
          {(() => {
            const hv = h.value;
            const dates = hv.dates;
            const own = tr ? totalReturn(hv) : hv.closes;
            const others = [
              ...(vsHome && homeH.state === 'done' && homeH.value ? [{ key: 'home', label: home.label, h: homeH.value, colour: 'var(--want)' }] : []),
              ...(vsWorld && worldH.state === 'done' && worldH.value ? [{ key: 'world', label: WORLD.label, h: worldH.value, colour: 'var(--mixed)' }] : []),
              ...(otherC && otherH.state === 'done' && otherH.value ? [{ key: 'other', label: otherC.name, h: otherH.value, colour: 'var(--need)' }] : []),
            ];
            const rebased = others.length > 0 || tr;
            const [ownR, ...othersR] = rebased ? rebaseOn(dates, [{ dates, values: own }, ...others.map((o) => ({ dates: o.h.dates, values: o.h.closes }))]) : [own];
            const ownChange = own[own.length - 1] / own[0] - 1;
            const costLine = avgCost != null && showCost ? (rebased ? (avgCost / hv.closes[0]) * 100 : avgCost) : null;
            const loadingIdx = (vsHome && homeH.state === 'loading') || (vsWorld && worldH.state === 'loading') || (!!otherC && otherH.state === 'loading');
            return (
              <>
                <div className="tiles">
                  <Tile label={`Price ${st.lastDate}`} value={price(st.last, cur)} sub={symbol} />
                  <Tile label={`${tr ? 'Return with dividends' : 'Change'} over ${range === '1y' ? '1 year' : range === '5y' ? '5 years' : '10 years'}`} value={pct(ownChange)} sub={perYear(ownChange, dates[0], st.lastDate) != null ? `${pct(perYear(ownChange, dates[0], st.lastDate))} a year` : undefined} tone={ownChange >= 0 ? 'good' : 'bad'} />
                  {others.map((o, i) => {
                    const v = othersR[i].filter(Number.isFinite);
                    const ch = v.length > 1 ? v[v.length - 1] / v[0] - 1 : NaN;
                    return <Tile key={o.key} label={`${o.label}, same time`} value={pct(ch)} sub={perYear(ch, dates[0], st.lastDate) != null ? `${pct(perYear(ch, dates[0], st.lastDate))} a year` : undefined} tone={ch >= 0 ? 'good' : 'bad'} />;
                  })}
                  {!others.length && <Tile label="Below its high" value={pct(st.fromHigh)} sub={`high ${price(st.high, cur)}, low ${price(st.low, cur)}`} tone={st.fromHigh < -0.2 ? 'bad' : undefined} />}
                </div>
                {loadingIdx && <p className="muted small">Loading the index…</p>}
                <LineChart
                  dates={dates}
                  lines={[
                    { key: 'px', label: rebased ? symbol : 'Price', values: ownR, colour: 'var(--accent)', bold: true },
                    ...others.map((o, i) => ({ key: o.key, label: o.label, values: othersR[i], colour: o.colour })),
                    ...(costLine != null ? [{ key: 'cost', label: 'Your average cost', values: dates.map(() => costLine), colour: 'var(--muted)', dashed: true }] : []),
                  ]}
                  fmtY={(n) => (rebased ? n.toFixed(0) : price(n, cur))}
                  height={200}
                  zero={rebased ? 100 : undefined}
                  xFormat={monthYear}
                  {...(range === '1y' ? { xEvery: Math.max(1, Math.ceil(dates.length / 4)), xTick: (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(2, 4)}` } : {})}
                  label={`Share price of ${symbol}${rebased ? ', start = 100' : ''}`}
                  markers={chartMarkers(markers)}
                  onMarker={tapMarker}
                />
                {rebased && <p className="muted small">All lines start at 100.{tr ? ' The share line adds dividends back in as if reinvested.' : ''}{others.some((o) => o.key !== 'other') ? ' Indexes are as published: the NZX 50 includes dividends, most others are price only.' : ''}{otherC ? ` ${otherC.name} is its price in its own currency.` : ''}</p>}
                {costLine != null && <p className="muted small">Your average cost is what you paid per share in NZD, converted at today's exchange rate.</p>}
              </>
            );
          })()}
          <h4>Key events</h4>
          {chips}
          <EventList markers={markers} flash={flash} />
          <p className="muted small">
            Closing prices{cur ? ` in ${cur}` : ''}, not adjusted for dividends. Past prices don't predict future ones.
            {' '}Events come from SEC filings, the price data (dividend changes, splits and the biggest moves) and Event rows in your <code>Company notes</code> tab. Tap a number on the chart to find it in the list.
            {guessed && !missed && <> The ticker {symbol} was guessed from the name: if it's the wrong company, add a <code>Ticker</code> for it.</>}
          </p>
        </>
      )}
    </>
  );
}
