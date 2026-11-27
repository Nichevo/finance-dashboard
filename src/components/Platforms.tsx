/** Investments → Platforms: fees of each investment platform, what switching costs and pays back, and which to use. */
import { useMemo, useState } from 'react';
import type { AppConfig } from '../config/appConfig';
import type { Fmt } from '../format';
import type { Holding } from '../model/invest';
import {
  advise, cheapestByBalance, comparePots, FEES_CHECKED, matchHoldings, PLATFORM_DEFS, platformDefaults, rates, readFees,
  type Advice, type Compared, type FeeOption, type Pot,
} from '../model/platforms';
import { sanitise, type Assumptions } from '../model/scenario';
import { AssumptionControls } from './AssumptionControls';
import { loadLimits } from './HoldingsView';
import { Table, Tile, p1 } from './investUi';

const KEY = 'fd.platforms';
const ALL = '__all';
const NEW = '__new';

function load(): Partial<Assumptions> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Assumptions>;
  } catch {
    return {};
  }
}

const months = (m: number) => (!Number.isFinite(m) ? 'never' : m <= 0 ? 'nothing to pay back' : m < 1 ? 'under a month' : m < 24 ? `${Math.round(m)} months` : `${(m / 12).toFixed(1)} years`);
const name = (o: FeeOption) => (o.option && o.option !== o.platform ? `${o.platform} · ${o.option}` : o.platform);

export function Platforms({ grid, holdings, cfg, fmt }: { grid: string[][] | undefined; holdings: Holding[]; cfg: AppConfig; fmt: Fmt }) {
  const fees = useMemo(() => readFees(grid), [grid]);
  const yours = useMemo(() => matchHoldings(holdings, fees.options), [holdings, fees]);
  const matched = yours.filter((y) => y.option);
  const unmatched = yours.filter((y) => !y.option);
  const base = useMemo(() => platformDefaults(cfg, yours), [cfg, yours]);
  const [pick, setPick] = useState<string>(matched.length ? ALL : NEW);
  const [saved, setSaved] = useState<Partial<Assumptions>>(load);
  const potsFor = (p: string): Pot[] => (p === NEW ? [] : matched.filter((y) => p === ALL || y.platform === p))
    .map((y) => ({ option: y.option!, value: y.value, lines: y.lines, foreign: y.foreign, label: y.platform }));
  const pots = potsFor(pick);
  const potTotal = pots.reduce((s, p) => s + p.value, 0);
  // The balance follows the picked money; the other sliders are kept on this device.
  const a = sanitise(PLATFORM_DEFS, { ...base, ...saved, balance: saved.balance ?? (potTotal > 0 ? Math.round(potTotal / 1000) * 1000 : base.balance) });
  const set = (k: string, v: number) => {
    const next = { ...saved, [k]: v };
    setSaved(next);
    try {
      const { balance: _b, ...keep } = next;
      localStorage.setItem(KEY, JSON.stringify(keep));
    } catch {
      /* private mode */
    }
  };
  const choose = (p: string) => {
    setPick(p);
    setSaved(({ balance: _b, ...rest }) => rest);
  };
  const r = rates(a);
  const usage = { balance: a.balance, newMoney: a.newMoney, orders: a.orders, foreign: a.foreign };
  const rows = comparePots(fees.options, pots, usage, { years: a.years, growth: a.growth }, r);
  const advice = advise(rows);
  const oneOf = pots.length === 1;
  const holdTotal = holdings.reduce((s, h) => s + h.value, 0);
  const limit = loadLimits(cfg).limit_group;

  const perPlatform = matched.map((y) => {
    const rs = comparePots(fees.options, [{ option: y.option!, value: y.value, lines: y.lines, foreign: y.foreign, label: y.platform }],
      { balance: y.value, newMoney: 0, orders: a.orders, foreign: y.foreign }, { years: a.years, growth: a.growth }, r);
    return { y, rows: rs, advice: advise(rs) };
  });

  const ladder = cheapestByBalance(fees.options, { ...usage, balance: 0 }, [10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000], r);

  return (
    <>
      <p className="lead">
        Fees on {new Set(fees.options.map((o) => o.platform)).size} platforms, worked out for your own balances on this device.
        {' '}{fees.builtIn ? `Fees are the public ones checked on ${FEES_CHECKED}; add a Platform fees tab to the sheet to keep them up to date.` : 'Fees come from the Platform fees tab in your sheet.'}
      </p>

      <section className="card" id="plat-yours">
        <h2>Your platforms</h2>
        {perPlatform.length === 0 && <p className="muted small">None of your holdings' platforms match a fee row. Add the platform's name to a row's Match column in the Platform fees tab.</p>}
        {perPlatform.length > 0 && (
          <Table
            head={['Platform', 'Value', 'Fees a year', 'Cheapest instead', 'Saves a year', 'Pays back']}
            text={[3]}
            rows={perPlatform.map(({ y, rows: rs, advice: ad }) => {
              const now = rs.find((x) => x.current)!;
              const best = ad?.kind === 'move' ? ad.best : null;
              return {
                key: y.platform,
                cells: [
                  <>{y.platform}<small>{y.option!.option}</small></>,
                  fmt.money(y.value),
                  <>{fmt.money(now.year.total)}<small>{p1(y.value > 0 ? now.year.total / y.value : NaN)}</small></>,
                  best ? name(best.option) : 'Stay where it is',
                  best ? fmt.money(best.saving) : '–',
                  best ? months(best.payback) : '–',
                ],
                tones: [undefined, undefined, undefined, undefined, best ? 'good' : undefined],
              };
            })}
          />
        )}
        <p className="muted small">
          Holding the money as it is, with no new money; the switch cost is selling there and buying again (brokerage, currency exchange, buy/sell fees).
          {unmatched.length > 0 && <> Not compared (no fee row matches): {unmatched.map((u) => u.platform).join(', ')}.</>}
        </p>
      </section>

      <section className="card" id="plat-compare">
        <div className="card-head">
          <h2>Compare every option</h2>
          <label className="select">
            <select value={pick} onChange={(e) => choose(e.target.value)} aria-label="Money to compare">
              {matched.length > 1 && <option value={ALL}>All your platform money</option>}
              {matched.map((y) => <option key={y.platform} value={y.platform}>{y.platform}</option>)}
              <option value={NEW}>New money only (nowhere yet)</option>
            </select>
          </label>
        </div>
        <AssumptionControls defs={PLATFORM_DEFS} values={a} onChange={set} />
        {advice && <Recommendation advice={advice} rows={rows} years={a.years} fmt={fmt} holdTotal={holdTotal} limit={limit} balance={a.balance} />}
        <Table
          head={['Option', 'Fees a year', 'vs now', 'Switch cost', 'Pays back', `${a.years} years`, ...(oneOf ? ['Cheaper above'] : [])]}
          rows={rows.map((x) => ({
            key: x.option.id,
            bold: x.current || x === advice?.best,
            cells: [
              <>{name(x.option)}{x.current && x.option.id !== 'now' && <small>where it is now</small>}</>,
              <>{fmt.money(x.year.total)}<small>{breakdown(x, fmt)}</small></>,
              x.current || pots.length === 0 ? '–' : `${x.saving >= 0 ? '−' : '+'}${fmt.money(Math.abs(x.saving))}`,
              x.current ? '–' : fmt.money(x.switchCost),
              x.current || pots.length === 0 ? '–' : months(x.payback),
              fmt.money(x.total),
              ...(oneOf ? [x.current ? '–' : x.breakeven === 0 ? 'any balance' : Number.isFinite(x.breakeven) ? fmt.money(x.breakeven) : 'never'] : []),
            ],
            tones: [undefined, undefined, x.current || pots.length === 0 ? undefined : x.saving >= 0 ? 'good' : 'bad'],
          }))}
        />
        <p className="muted small">
          "Pays back" is the switch cost divided by the yearly saving. "{a.years} years" adds up the fees with the balance growing {p1(a.growth)} a year
          and the new money added, plus the switch. {oneOf && '"Cheaper above" is the balance from which that option costs less a year than where the money is now.'}
          Share platforms are costed as holding a low-cost world ETF there (its fee is the Fund fee column).
        </p>
      </section>

      <section className="card" id="plat-ladder">
        <h2>Cheapest at each balance</h2>
        <p className="muted small">With {fmt.money(a.newMoney)} of new money a year in {Math.round(a.orders)} orders.</p>
        <Table
          head={['Balance', 'Cheapest', 'Fees a year']}
          text={[1]}
          first="auto"
          rows={ladder.map((l) => ({ key: String(l.balance), cells: [fmt.money(l.balance), name(l.option), <>{fmt.money(l.cost)}<small>{p1(l.cost / l.balance)}</small></>] }))}
        />
      </section>

      <section className="card" id="plat-fees">
        <h2>What each platform offers</h2>
        <ul className="plain-list">
          {fees.options.map((o) => (
            <li key={o.id} style={{ marginBottom: 10 }}>
              <strong>{name(o)}</strong>
              <div className="small">{feeLine(o)}</div>
              {o.offers && <div className="small">{o.offers}</div>}
              {o.watch && <div className="small muted">Watch out: {o.watch}</div>}
              <div className="small muted">
                {o.source ? <a href={o.source} target="_blank" rel="noreferrer noopener">Source</a> : 'No source'}{o.asAt ? ` · as at ${o.asAt}` : ''}
              </div>
            </li>
          ))}
        </ul>
        <p className="muted small">
          Not counted: tax. Funds on Simplicity, Kernel and InvestNow are PIEs taxed at your PIR (28% at most); US-listed ETFs on Hatch, Sharesies and IBKR
          are taxed under the FIF rules above NZ$50,000 of overseas shares and lose 15% US tax on dividends, which can cost more than the fee difference.
          Also not counted: buy/sell spreads, time out of the market while switching, and dividends converted back to NZ$. Check each platform's fee page before moving money.
        </p>
      </section>
    </>
  );
}

function breakdown(x: Compared, fmt: Fmt): string {
  const y = x.year;
  const parts: [string, number][] = [['fund', y.holding], ['plan', y.subscription], ['brokerage', y.brokerage], ['FX', y.fx], ['buy fee', y.buySell]];
  return parts.filter(([, v]) => v >= 1).map(([k, v]) => `${k} ${fmt.money(v)}`).join(' · ');
}

function feeLine(o: FeeOption): string {
  const cur = o.feeCurrency === 'NZD' ? 'NZ$' : o.feeCurrency === 'USD' ? 'US$' : 'A$';
  const bits: string[] = [];
  if (o.fundFee > 0) bits.push(`${o.kind === 'shares' ? 'ETF' : 'fund'} ${+(o.fundFee * 100).toFixed(3)}% a year`);
  if (o.adminFee > 0) bits.push(`platform ${(o.adminFee * 100).toFixed(2)}% a year`);
  if (o.monthly > 0) bits.push(`NZ$${o.monthly} a month`);
  if (o.tradePct > 0 || o.tradeFlat > 0 || o.tradeMin > 0) {
    const t = [o.tradePct > 0 ? `${+(o.tradePct * 100).toFixed(3)}%` : '', o.tradeFlat > 0 ? `${cur}${o.tradeFlat}` : ''].filter(Boolean).join(' + ');
    bits.push(`brokerage ${t}${o.tradeMin > 0 ? `, min ${cur}${o.tradeMin}` : ''}${o.tradeMax > 0 ? `, cap ${cur}${o.tradeMax}` : ''} an order`);
  } else bits.push('no brokerage');
  if (o.covered > 0) bits.push(`NZ$${o.covered.toLocaleString()} a month covered`);
  if (o.fxPct > 0) bits.push(`FX ${+(o.fxPct * 100).toFixed(3)}%${o.fxMin > 0 ? ` (min ${cur}${o.fxMin})` : ''}`);
  if (o.buySellPct > 0) bits.push(`${+(o.buySellPct * 100).toFixed(2)}% to buy or sell`);
  return bits.join(' · ');
}

function Recommendation({ advice, rows, years, fmt, holdTotal, limit, balance }: {
  advice: Advice; rows: Compared[]; years: number; fmt: Fmt; holdTotal: number; limit: number; balance: number;
}) {
  const b = advice.best;
  const runner = rows.find((x) => x !== b && !x.current);
  const big = advice.kind !== 'stay' && holdTotal > 0 && balance / holdTotal > limit;
  return (
    <div className="tiles" style={{ margin: '8px 0' }}>
      {advice.kind === 'move' && (
        <Tile label="Cheapest over the years" value={name(b.option)} sub={`saves ${fmt.money(b.saving)} a year, ${fmt.money(advice.saved)} over ${years} years after a ${fmt.money(b.switchCost)} switch (pays back in ${months(b.payback)})`} tone="good" />
      )}
      {advice.kind === 'stay' && (
        <Tile label="Recommendation" value="Stay where it is" sub={runner ? `the next best, ${name(runner.option)}, saves too little after the switch cost` : 'nothing is cheaper'} />
      )}
      {advice.kind === 'start' && (
        <Tile label="Cheapest for new money" value={name(b.option)} sub={`${fmt.money(b.year.total)} a year${runner ? `; next ${name(runner.option)} ${fmt.money(runner.year.total)}` : ''}`} tone="good" />
      )}
      {big && <Tile label="Spread it out?" value={`${p1(balance / holdTotal)} on one platform`} sub={`above your ${p1(limit)} platform limit; the second cheapest may be worth using too`} tone="bad" />}
    </div>
  );
}
