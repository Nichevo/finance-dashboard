import { useEffect, useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import { news, priceHistory } from '../data/companyData';
import type { NewsItem } from '../model/news';
import type { Fmt } from '../format';
import { membersFor } from '../model/indexMembers';
import type { Holding } from '../model/invest';
import type { Market, MarketMoves } from '../model/markets';
import { marketMoves } from '../model/markets';
import type { Kind, MoodInfo } from '../model/marketView';
import { US_RATES, US_SECTORS, biggestMoves, currencyEffect, moveQuery, pickHeadline, moveSplit, movers, proxySymbol, readMarketDates, readOcr } from '../model/marketView';
import type { PriceHistory } from '../model/price';
import { pairsOutOfStep, step, stepText, together } from '../model/comove';
import type { CompanyNote } from '../model/events';
import type { Sector } from '../model/sectors';
import { LeadersTable, ReactsTable, SectorPanel, YourSectorsTable } from './SectorView';
import { SectorScores, WhereToLook, useScored } from './LookView';
import { useLookScores } from '../data/lookData';
import type { LookItem } from '../model/lookScore';
import { lookSummary, sectorLooks } from '../model/lookScore';
import { NzRates } from './EconomyView';
import { p1 } from './investUi';
import { Block, Help } from './Fold';
import { EconomyBrief } from './EconomyBrief';
import { currencySummary, leadersSummary, moversSummary, rangeSummary, splitSummary, weightsSummary } from '../model/cardSummary';
import { SECTORS, SECTOR_INFO, canonicalSector, leaders, weightsFor, yourSectors } from '../model/sectors';
import { econCalendar, econSettings } from '../model/economy';

type Row = Market & { kind: Kind; moves: MarketMoves | null };
type Span = 'day' | 'week';
const today = () => new Date().toISOString().slice(0, 10);
const wide = () => { try { return window.matchMedia('(min-width: 900px)').matches; } catch { return false; } };

/** Moves for a list of symbols, fetched only once `on` (a folded card loads when opened). */
function useMoves(symbols: string[], on: boolean, rate = false): Record<string, MarketMoves | null> | null {
  const [out, setOut] = useState<Record<string, MarketMoves | null> | null>(null);
  const key = symbols.join(',');
  useEffect(() => {
    if (!on || !symbols.length) return;
    let live = true;
    Promise.all(symbols.map((s) => priceHistory(s, '1y').then((h) => [s, h ? marketMoves(h, rate) : null] as const, () => [s, null] as const)))
      .then((pairs) => live && setOut(Object.fromEntries(pairs)));
    return () => { live = false; };
  }, [key, on, rate]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

/** The newest relevant headline for each search, fetched once `on`. */
function useHeadlines(queries: { key: string; q: string }[], on: boolean, days: number): Record<string, NewsItem | null> {
  const [out, setOut] = useState<Record<string, NewsItem | null>>({});
  const key = queries.map((x) => x.q).join('|');
  useEffect(() => {
    if (!on || !queries.length) return;
    let live = true;
    Promise.all(queries.map((x) => news(x.q).then((items) => [x.key, pickHeadline(items, today(), days)] as const, () => [x.key, null] as const)))
      .then((pairs) => live && setOut(Object.fromEntries(pairs)));
    return () => { live = false; };
  }, [key, on, days]); // eslint-disable-line react-hooks/exhaustive-deps
  return out;
}

function Headline({ item }: { item: NewsItem | null | undefined }) {
  if (!item) return null;
  return <a className="move-news" href={item.link} target="_blank" rel="noreferrer">{item.title}{item.source ? <span className="muted"> · {item.source}</span> : null}</a>;
}

/** Price histories for a list of symbols (cached, so shared with the moves), once `on`. */
function useHists(symbols: string[], on: boolean): Record<string, PriceHistory | null> | null {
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

function SpanSwitch({ span, set }: { span: Span; set: (s: Span) => void }) {
  return (
    <div className="segmented sort-switch" role="group" aria-label="Period">
      <button aria-pressed={span === 'day'} onClick={() => set('day')}>Today</button>
      <button aria-pressed={span === 'week'} onClick={() => set('week')}>Week</button>
    </div>
  );
}

type SectorView = 'today' | 'trend' | 'look' | 'mix' | 'reacts';
const SECTOR_VIEWS: { id: SectorView; label: string }[] = [
  { id: 'today', label: 'Today' }, { id: 'trend', label: 'Trend' }, { id: 'look', label: 'Look score' }, { id: 'mix', label: 'Your mix' }, { id: 'reacts', label: 'Reacts to' },
];

const cls = (x: number | null | undefined) => (x == null ? 'muted' : x > 0 ? 'good' : x < 0 ? 'bad' : '');

export type ExtrasTab = 'markets' | 'economy' | 'sectors';
const GROUP: Record<string, ExtrasTab> = {
  you: 'markets', fx: 'markets', movers: 'markets',
  coming: 'economy', nz: 'economy', rates: 'economy', comm: 'economy', world: 'economy',
  look: 'sectors', sectors: 'sectors', leaders: 'sectors', reacts: 'sectors', yours: 'sectors',
};
const HEADS: Record<ExtrasTab, string> = { markets: 'More on the markets', economy: 'Economy', sectors: 'Sectors' };

/** The cards under each tab: your money, currency and NZX 50 movers (Markets); dates, NZ, rates, commodities, world (Economy); sectors (Sectors). */
export function MarketExtras({ cfg, hs, rows, fx, holdings, fmt, vix, notes = [], tab = 'markets', onTab, lookItems = [] }: {
  cfg: AppConfig; hs: Record<string, PriceHistory | null>; rows: Row[]; fx: Record<string, MarketMoves | null>;
  holdings: Holding[]; fmt?: Fmt; vix: MoodInfo | null; notes?: CompanyNote[]; tab?: ExtrasTab; onTab?: (t: ExtrasTab) => void; lookItems?: LookItem[];
}) {
  const [pick, setPick] = useState<Sector | null>(null);
  const [reactsOn, setReactsOn] = useState(false);
  const [leadersOn, setLeadersOn] = useState(wide);
  const [lookOn, setLookOn] = useState(false);
  const open = (s: Sector | null) => {
    if (!s) return;
    setPick(s); setSectorsOn(true); onTab?.('sectors');
    setTimeout(() => { try { document.getElementById('sector-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* old browsers */ } }, 50);
  };
  const [span, setSpan] = useState<Span>('day');
  const [moversOn, setMoversOn] = useState(wide);
  const [sectorsOn, setSectorsOn] = useState(wide);
  const [youAll, setYouAll] = useState(false);
  const [sview, setSviewState] = useState<SectorView>(() => { try { const v = localStorage.getItem('fd.sectors.view') as SectorView | null; return v && SECTOR_VIEWS.some((x) => x.id === v) ? v : 'today'; } catch { return 'today'; } });
  const setSview = (v: SectorView) => { setSviewState(v); try { localStorage.setItem('fd.sectors.view', v); } catch { /* this visit only */ } };
  // The Sectors tab's "worth knowing" needs the sector prices as soon as it's shown.
  useEffect(() => { if (tab === 'sectors') { setSectorsOn(true); setLeadersOn(true); } }, [tab]);
  // The Economy tab loads its figures the first time it's shown (every tab stays mounted).
  const [econOn, setEconOn] = useState(tab === 'economy');
  useEffect(() => { if (tab === 'economy') setEconOn(true); }, [tab]);
  const nzx = useMemo(() => membersFor('^NZ50', cfg.settings), [cfg.settings]);
  const memberMoves = useMoves(nzx.map((m) => m.ticker), moversOn);
  const sectorMoves = useMoves(US_SECTORS.map((s) => s.symbol), sectorsOn);
  const rateMoves = useMoves(US_RATES.map((r) => r.symbol).filter((s) => !hs[s]), econOn, true);

  // Currency effect over the week on overseas holdings.
  const effect = useMemo(() => {
    const m: Record<string, number | null> = {};
    for (const [pair, mv] of Object.entries(fx)) m[pair.slice(3, 6)] = mv?.week ?? null;
    return currencyEffect(holdings.filter((h) => !/cash|term deposit/i.test(h.assetClass)), m);
  }, [holdings, fx]);

  // Your holdings' move split into share prices and currency, for the chosen period.
  const proxies = useMemo(() => [...new Set(holdings.map(proxySymbol).filter(Boolean))], [holdings]);
  const proxyMoves = useMoves(proxies.filter((s) => !hs[s]), !!fmt && holdings.length > 0);
  const split = useMemo(() => {
    const pm: Record<string, number | null> = {}, nm: Record<string, number | null> = {};
    for (const sym of proxies) pm[sym] = (hs[sym] ? marketMoves(hs[sym]!) : proxyMoves?.[sym] ?? null)?.[span] ?? null;
    for (const [pair, mv] of Object.entries(fx)) nm[pair.slice(3, 6)] = mv?.[span] ?? null;
    return moveSplit(holdings, pm, nm);
  }, [proxies, hs, proxyMoves, fx, holdings, span]);

  const ocr = readOcr(cfg.settings);
  const calendar = useMemo(() => econCalendar({
    marketDates: [...readMarketDates(cfg.settings.market_dates), ...(ocr.next ? [{ date: ocr.next, title: 'RBNZ cash rate decision' }] : [])], notes, today: today(),
  }), [cfg.settings.market_dates, ocr.next, notes]);
  const econCfg = useMemo(() => econSettings(cfg.settings, notes), [cfg.settings, notes]);
  const rate = (sym: string) => (hs[sym] ? marketMoves(hs[sym]!, true) : rateMoves?.[sym] ?? null);
  const r3m = rate('^IRX'), r10 = rate('^TNX');
  const nzxMoves = movers(nzx.map((m) => ({ ...m, move: memberMoves?.[m.ticker]?.[span] ?? null })), 3);
  const sectors = US_SECTORS.map((s) => ({ ...s, move: sectorMoves?.[s.symbol]?.[span] ?? null })).sort((a, b) => (b.move ?? -9) - (a.move ?? -9));
  const maxSector = Math.max(0.005, ...sectors.map((s) => Math.abs(s.move ?? 0)));
  const days = span === 'day' ? 3 : 8;
  // Sectors out of step: with the S&P 500, and pairs that usually move together but split.
  const sectorHists = useHists([...US_SECTORS.map((x) => x.symbol), '^GSPC'], sectorsOn || leadersOn || lookOn || !!pick);
  const offIndex = useMemo(() => {
    const m: Record<string, string> = {};
    if (!sectorHists) return m;
    for (const x of US_SECTORS) { const t = stepText(step('the S&P 500', together(sectorHists[x.symbol], sectorHists['^GSPC'], 1))); if (t) m[x.symbol] = t.text; }
    return m;
  }, [sectorHists]);
  const splitPairs = useMemo(() => (sectorHists ? pairsOutOfStep(US_SECTORS.map((x) => ({ label: x.label, h: sectorHists[x.symbol] }))).slice(0, 3) : []), [sectorHists]);
  const sectorNews = useHeadlines(sectorMoves ? biggestMoves(sectors, 2).map((x) => ({ key: x.symbol, q: moveQuery(x.label, span, 'sector') })) : [], sectorsOn, days);
  const moverNews = useHeadlines(memberMoves ? [...nzxMoves.up.slice(0, 2), ...nzxMoves.down.slice(0, 2)].map((m) => ({ key: m.ticker, q: moveQuery(m.name, span, 'company') })) : [], moversOn, days);
  const share = rows.filter((r) => r.kind === 'shares' && r.moves);

  // One-line summaries for the closed cards (empty until their figures are in).
  const money = (n: number) => fmt?.money(n) ?? n.toFixed(0);
  const leaderRows = useMemo(() => (sectorHists ? leaders(SECTORS.map((x) => ({ label: x, symbol: SECTOR_INFO[x].fund, h: sectorHists[SECTOR_INFO[x].fund] })), sectorHists['^GSPC']) : []), [sectorHists]);
  const look = useLookScores(lookItems, lookOn);
  const scored = useScored(lookItems, look.records);
  const yours = useMemo(() => (holdings.length ? yourSectors(holdings, (h) => proxySymbol({ ...h, region: '' }), cfg.settings) : null), [holdings, cfg.settings]);
  const sum = {
    split: fmt ? splitSummary(split, money) : '',
    currency: fmt ? currencySummary(effect, money) : '',
    movers: memberMoves ? moversSummary(nzxMoves.up, nzxMoves.down) : 'Biggest risers and fallers',
    look: lookSummary(sectorLooks(scored), scored) || 'Sectors with the most companies scoring well',
    sectors: sectorMoves ? rangeSummary(sectors) : 'The S&P 500\'s 11 sectors',
    leaders: leadersSummary(leaderRows) || 'Ahead of or behind the S&P 500',
    reacts: 'How each sector moves with rates, oil and the US dollar',
    yours: (yours && yours.placed > 0 ? weightsSummary(yours.share, weightsFor('URTH', cfg.settings), 'MSCI World') : '') || 'Your weights against the market',
  };
  const sectorNotes: { tag: string; cls: string; text: string; view: SectorView }[] = [
    ...Object.entries(offIndex).slice(0, 2).map(([sym, txt]) => ({ tag: 'Out of step', cls: 'hl-unusual', text: `${US_SECTORS.find((x) => x.symbol === sym)?.label}: ${txt.replace(/^Out of step/, 'out of step')}`, view: 'today' as const })),
    ...(sum.leaders && leaderRows.length ? [{ tag: 'Trend', cls: 'hl-streak', text: sum.leaders, view: 'trend' as const }] : []),
    ...(yours && yours.placed > 0 && fmt && sum.yours !== 'Your weights against the market' ? [{ tag: 'Your mix', cls: 'hl-next', text: sum.yours, view: 'mix' as const }] : []),
    ...(scored.length ? [{ tag: 'Look score', cls: 'hl-changed', text: sum.look, view: 'look' as const }] : []),
    ...(sectorMoves && !Object.keys(offIndex).length ? [{ tag: span === 'day' ? 'Today' : 'This week', cls: 'hl-changed', text: sum.sectors, view: 'today' as const }] : []),
  ];
  const ratesExtra = (

            <>
              <table className="moves">
                <thead><tr><th /><th className="num">Now</th><th className="num">Month</th></tr></thead>
                <tbody>
                  {ocr.rate != null && <tr><th scope="row">NZ official cash rate</th><td className="num">{ocr.rate.toFixed(2)}%</td><td className="num muted">–</td></tr>}
                  {US_RATES.map((r) => { const m = rate(r.symbol); return (
                    <tr key={r.symbol}><th scope="row">{r.label}</th><td className="num">{m ? `${m.last.toFixed(2)}%` : '…'}</td><td className={`num ${cls(m?.month)}`}>{m?.month != null ? `${m.month * 100 > 0 ? '+' : ''}${(m.month * 100).toFixed(2)} pts` : '–'}</td></tr>
                  ); })}
                </tbody>
              </table>
              {r3m && r10 && <p className="small">10-year minus 3-month: <b>{(r10.last - r3m.last).toFixed(2)} points</b> {r10.last < r3m.last ? '(upside down: often a sign of slower growth ahead)' : '(normal slope)'}.</p>}
              <NzRates settings={econCfg} on={econOn} />
              {ocr.rate == null && <p className="muted small">Add settings <code>ocr</code> (e.g. 2.25) and <code>ocr_next</code> (the next decision date) for the NZ cash rate: Yahoo doesn't carry it.</p>}
              <div className="glance-stats">
                {vix?.vix != null && (
                  <div className="stat"><span>VIX{vix.vixLow != null && vix.vixHigh != null ? ` · usual ${vix.vixLow.toFixed(0)}–${vix.vixHigh.toFixed(0)}` : ''}</span>
                    <b className={vix.vixLow != null && vix.vix < vix.vixLow ? 'good' : vix.vixHigh != null && vix.vix > vix.vixHigh ? 'bad' : ''}>{vix.vix.toFixed(1)} {vix.vixLow != null && vix.vix < vix.vixLow ? 'calm' : vix.vixHigh != null && vix.vix > vix.vixHigh ? 'nervous' : 'normal'}</b></div>
                )}
                {share.length > 0 && <div className="stat"><span>Share indexes within 5% of their high</span><b>{vix?.nearHigh ?? 0} of {vix?.shareCount ?? share.length}</b></div>}
              </div>
            </>
  );

  return (
    <div className="market-extras">
      <h2>{HEADS[tab]}</h2>
      {tab !== 'economy' && <div className="extras-head"><SpanSwitch span={span} set={setSpan} /></div>}
      <div className="extras-grid">
        <section className="extra-card open-card size-full" hidden={tab !== 'sectors'} data-jump="Worth knowing">
          <h3 className="open-card-title">Worth knowing</h3>
          {sectorNotes.length ? sectorNotes.map((n) => (
            <button type="button" key={n.text} className="hl-row" onClick={() => setSview(n.view)}>
              <i className={`hl-tag ${n.cls}`}>{n.tag}</i><span><b>{n.text}</b></span>
            </button>
          )) : <p className="muted small">{sectorMoves ? 'Nothing stands out right now.' : 'Loading sectors…'}</p>}
          <div className="segmented sort-switch sector-views" role="group" aria-label="Show sectors by">
            {SECTOR_VIEWS.filter((v) => (v.id !== 'look' || lookItems.length > 0) && (v.id !== 'mix' || (fmt && holdings.length > 0))).map((v) => (
              <button key={v.id} aria-pressed={sview === v.id} onClick={() => setSview(v.id)}>{v.label}</button>
            ))}
          </div>
        </section>
        {pick && fmt && <div id="sector-panel" className="sector-panel-wrap" hidden={tab !== 'sectors'} data-jump={pick}><SectorPanel sector={pick} hs={sectorHists} holdings={holdings} notes={notes} cfg={cfg} fmt={fmt} onClose={() => setPick(null)}><SectorScores scored={scored.filter((x) => canonicalSector(x.sector) === pick)} /></SectorPanel></div>}
        {fmt && split.covered > 0 && (
          <Block id="you" hidden={GROUP.you !== tab} title={`Your investments ${span === 'day' ? 'today' : 'this week'}`}>
            {() => (
              <>
                <p className="small">
                  About <b className={cls(split.shares + split.currency)}>{split.shares + split.currency >= 0 ? '+' : '−'}{fmt.money(Math.abs(split.shares + split.currency))}</b>:{' '}
                  share prices <b className={cls(split.shares)}>{split.shares >= 0 ? '+' : '−'}{fmt.money(Math.abs(split.shares))}</b>, the NZD <b className={cls(split.currency)}>{split.currency >= 0 ? '+' : '−'}{fmt.money(Math.abs(split.currency))}</b>.
                </p>
                <table className="moves">
                  <tbody>
                    {split.rows.slice(0, youAll ? 6 : 3).map((r) => (
                      <tr key={r.symbol}><th scope="row">{rows.find((x) => x.symbol === r.symbol)?.label ?? (holdings.find((h) => proxySymbol(h) === r.symbol)?.name.replace(/\s*\(.*$/, '') || r.symbol)}</th><td className="num">{fmt.money(r.value)}</td><td className={`num ${cls(r.move)}`}>{p1(r.move, true)}</td><td className={`num ${cls(r.effect)}`}>{r.effect >= 0 ? '+' : '−'}{fmt.money(Math.abs(r.effect))}</td></tr>
                    ))}
                  </tbody>
                </table>
                {split.rows.length > 3 && <button type="button" className="linkish small" onClick={() => setYouAll(!youAll)}>{youAll ? 'Fewer' : `All ${Math.min(6, split.rows.length)}`}</button>}
                <Help>An estimate from the latest holdings values. Funds follow an index for their asset class (NZX 50, S&amp;P 500, MSCI World…), shares with a ticker in brackets follow their own price. {split.left > 0 ? `${fmt.money(split.left)} in cash, bonds or without a price is left out.` : ''}</Help>
              </>
            )}
          </Block>
        )}
        {fmt && effect.rows.length > 0 && (
          <Block id="fx" hidden={GROUP.fx !== tab} title="Currency and your investments">
            {() => (
              <>
                <p className="small">
                  This week the NZD's moves {effect.total <= 0 ? 'took' : 'added'} about <b className={cls(effect.total)}>{fmt.money(Math.abs(effect.total))}</b> {effect.total <= 0 ? 'off' : 'to'} the {fmt.money(effect.exposed)} you hold in other currencies, before any change in share prices.
                </p>
                <table className="moves">
                  <tbody>
                    {effect.rows.map((r) => (
                      <tr key={r.currency}><th scope="row">{r.currency}</th><td className="num">{fmt.money(r.value)}</td><td className="num"><span className={cls(-r.nzdMove)}>NZD {p1(r.nzdMove, true)}</span></td><td className={`num ${cls(r.effect)}`}>{r.effect >= 0 ? '+' : '−'}{fmt.money(Math.abs(r.effect))}</td></tr>
                    ))}
                  </tbody>
                </table>
                <Help>From each holding's currency column (unhedged global funds count as US dollars) and the latest holdings values. Hedged and NZD holdings aren't affected.</Help>
              </>
            )}
          </Block>
        )}
        {nzx.length > 0 && (
          <Block id="movers" hidden={GROUP.movers !== tab} title={`NZX 50 movers ${span === 'day' ? 'today' : 'this week'}`} onOpen={() => setMoversOn(true)}>
            {(o) => (!o ? null : !memberMoves ? <p className="muted small">Loading {nzx.length} companies…</p> : (
              <table className="moves">
                <tbody>
                  {nzxMoves.up.map((m) => <tr key={m.ticker}><th scope="row">{m.name} <button className="linkish muted small" onClick={() => open(canonicalSector(m.sector))}>{m.sector}</button><Headline item={moverNews[m.ticker]} /></th><td className="num good">{p1(m.move, true)}</td></tr>)}
                  {nzxMoves.down.map((m) => <tr key={m.ticker}><th scope="row">{m.name} <button className="linkish muted small" onClick={() => open(canonicalSector(m.sector))}>{m.sector}</button><Headline item={moverNews[m.ticker]} /></th><td className="num bad">{p1(m.move, true)}</td></tr>)}
                  {!nzxMoves.up.length && !nzxMoves.down.length && <tr><td className="muted small">No moves found.</td></tr>}
                </tbody>
              </table>
            ))}
          </Block>
        )}
        {lookItems.length > 0 && (
          <Block id="look" hidden={GROUP.look !== tab || sview !== 'look'} size="full" title="Where to look" onOpen={() => setLookOn(true)}>
            {(o) => (o ? <WhereToLook items={lookItems} scored={scored} waiting={look.waiting} hs={sectorHists} leaderRows={leaderRows} holdings={holdings} cfg={cfg} onPick={open} /> : null)}
          </Block>
        )}
        <Block id="sectors" hidden={GROUP.sectors !== tab || sview !== 'today'} size="full" title={`US sectors ${span === 'day' ? 'today' : 'this week'}`} onOpen={() => setSectorsOn(true)}>
          {(o) => (!o ? null : !sectorMoves ? <p className="muted small">Loading sectors…</p> : (
            <>
              <div className="sector-bars">
                {sectors.map((s) => (
                  <div key={s.symbol} className="sector-bar">
                    <span><button className="linkish" onClick={() => open(canonicalSector(s.label))}>{s.label}</button>{offIndex[s.symbol] && <small className="step-tag" title={offIndex[s.symbol]}> out of step</small>}</span>
                    <span className="sector-track" aria-hidden="true">
                      {s.move != null && <i className={s.move >= 0 ? 'up' : 'down'} style={{ width: `${(Math.abs(s.move) / maxSector) * 50}%` }} />}
                    </span>
                    <b className={cls(s.move)}>{s.move != null ? p1(s.move, true) : '–'}</b>
                    {sectorNews[s.symbol] && <Headline item={sectorNews[s.symbol]} />}
                  </div>
                ))}
              </div>
              {(splitPairs.length > 0 || Object.keys(offIndex).length > 0) && (
                <ul className="step-list small">
                  {Object.entries(offIndex).slice(0, 2).map(([sym, txt]) => <li key={sym}><b>{US_SECTORS.find((x) => x.symbol === sym)?.label}</b>: {txt.replace(/^Out of step/, 'out of step')}</li>)}
                  {splitPairs.map((p) => <li key={p.a + p.b}>{p.text}</li>)}
                </ul>
              )}
              <Help>The S&amp;P 500's 11 sectors, from their sector funds (XLK, XLF and so on). "Out of step" compares the latest week and month with the last year: a sector that usually follows the market, or a pair that usually moves together, splitting by more than almost every past week or month. Headlines are the latest news search for the biggest movers: a likely reason, not a certain one. Tap a sector for what drives it, how it's done and your money in it.</Help>
            </>
          ))}
        </Block>
        <Block id="leaders" hidden={GROUP.leaders !== tab || sview !== 'trend'} size="full" title="Sector leaders and laggards" onOpen={() => setLeadersOn(true)}>
          {(o) => (o ? <LeadersTable hs={sectorHists} onPick={open} /> : null)}
        </Block>
        <Block id="reacts" hidden={GROUP.reacts !== tab || sview !== 'reacts'} size="full" title="What sectors react to" onOpen={() => setReactsOn(true)}>
          {(o) => <ReactsTable on={o && reactsOn} onPick={open} />}
        </Block>
        {fmt && holdings.length > 0 && (
          <Block id="yours" hidden={GROUP.yours !== tab || sview !== 'mix'} size="full" title="Your sectors against the market">
            {() => <YourSectorsTable holdings={holdings} cfg={cfg} fmt={fmt} onPick={open} />}
          </Block>
        )}
        <div className="extras-span" hidden={tab !== 'economy'}>
          <EconomyBrief econCfg={econCfg} calendar={calendar} ocr={ocr} vix={vix} ratesExtra={ratesExtra} on={econOn} />
        </div>
      </div>
    </div>
  );
}
