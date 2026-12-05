import { useEffect, useMemo, useState } from 'react';
import { priceHistory } from '../data/companyData';
import type { SheetData } from '../data/load';
import { readHoldings } from '../model/invest';
import { bigMoves, marketMoves, moveAlertLimit } from '../model/markets';
import { priceSymbol } from '../model/price';
import { readTable, readTopCompanies } from '../model/portfolio';
import { researchCompanies } from '../model/watchlist';
import type { PriceHistory } from '../model/price';
import { shareAlerts } from '../model/shareAlerts';
import { sectorFund, step, together } from '../model/comove';
import { holdingSector, homeIndex } from '../model/glance';
import { loadPeMemos } from '../peMemo';
import { p1 } from './investUi';
import { saveCompaniesTab } from './CompaniesView';

/**
 * Home: followed companies whose share price moved more than `move_alert` in a week, and
 * "Shares worth a look" (P/E outside its usual range, near the 52-week low, ex-dividend soon).
 * Only companies with a ticker in the sheet are checked, so Home doesn't search for tickers.
 * Prices come through the site's /api/price function; if that can't be reached nothing shows.
 */
export function BigMoves({ data, onOpen }: { data: SheetData; onOpen: () => void }) {
  const cfg = data.config;
  const ds = data.datasets ?? {};
  const limit = moveAlertLimit(cfg.settings.move_alert);
  const list = useMemo(() => { const hold = readHoldings(ds.holdings); return researchCompanies(readTopCompanies(readTable(ds.topcos)), ds.watchlist, hold, cfg)
    .filter((c) => c.follow !== false && c.ticker)
    .map((c) => ({ name: c.name, symbol: priceSymbol(c.ticker, c.country), sector: c.sector || holdingSector(hold, c.name, c.ticker), held: c.group === 'held' || (c.total ?? 0) > 0 })); }, [ds.topcos, ds.watchlist, ds.holdings, cfg]);
  const [hs, setHs] = useState<{ name: string; symbol: string; sector: string; held: boolean; h: PriceHistory | null }[]>([]);
  const [bench, setBench] = useState<Record<string, PriceHistory | null>>({});
  useEffect(() => {
    let live = true;
    if (!list.length) return;
    Promise.all(list.map((c) => priceHistory(c.symbol, '1y').then((h) => ({ ...c, h }), () => ({ ...c, h: null }))))
      .then((r) => live && setHs(r));
    return () => { live = false; };
  }, [list]);
  // Lines each company usually follows: its home index, and its US sector fund for US shares.
  useEffect(() => {
    let live = true;
    const syms = [...new Set(list.flatMap((c) => [homeIndex(c.symbol).symbol, /\.(NZ|AX)$/i.test(c.symbol) ? '' : sectorFund(c.sector)]).filter(Boolean))];
    if (!syms.length) return;
    Promise.all(syms.map((s) => priceHistory(s, '1y').then((h) => [s, h] as const, () => [s, null] as const))).then((r) => live && setBench(Object.fromEntries(r)));
    return () => { live = false; };
  }, [list]);
  const big = limit ? bigMoves(hs.map((c) => ({ name: c.name, week: c.h ? marketMoves(c.h)?.week ?? null : null })), limit) : [];
  const alerts = useMemo(() => {
    if (/^(none|off|no)$/i.test((cfg.settings.share_alerts ?? '').trim())) return [];
    const memos = loadPeMemos();
    return shareAlerts(hs.map((c) => {
      const fund = /\.(NZ|AX)$/i.test(c.symbol) ? '' : sectorFund(c.sector), ix = homeIndex(c.symbol);
      const steps = [
        fund && bench[fund] ? step(`US ${c.sector.toLowerCase()} shares`, together(c.h, bench[fund], 1)) : null,
        bench[ix.symbol] ? step(`the ${ix.label}`, together(c.h, bench[ix.symbol], 1)) : null,
      ].filter((x): x is NonNullable<typeof x> => !!x);
      return { ...c, pe: memos[c.symbol] ?? null, steps };
    }), new Date().toISOString().slice(0, 10));
  }, [hs, bench, cfg.settings.share_alerts]);
  if (!big.length && !alerts.length) return null;
  const open = () => {
    try { localStorage.setItem('fd.invest.view', 'companies'); } catch { /* private mode */ }
    saveCompaniesTab('companies');
    onOpen();
  };
  return (
    <>
    {big.length > 0 && (
    <section className="card">
      <h2>Big share price moves</h2>
      <ul className="alerts">
        {big.slice(0, 5).map((m) => (
          <li key={m.name} className={m.week < 0 ? 'bad' : 'info'}>
            <button onClick={open}>
              <i />
              <span><strong>{m.name} {m.week > 0 ? 'up' : 'down'} {p1(Math.abs(m.week))} this week</strong><span className="muted small">More than the {p1(limit)} alert level. See Investments → Companies.</span></span>
            </button>
          </li>
        ))}
      </ul>
      {big.length > 5 && <p className="muted small">{big.length - 5} more in Investments → Companies.</p>}
    </section>
    )}
    {alerts.length > 0 && (
      <section className="card">
        <h2>Shares worth a look</h2>
        <ul className="alerts">
          {alerts.slice(0, 5).map((a) => (
            <li key={a.kind + a.name} className={a.tone === 'bad' ? 'bad' : a.tone === 'good' ? 'good' : 'info'}>
              <button onClick={open}>
                <i />
                <span><strong>{a.title}</strong><span className="muted small">{a.detail}</span></span>
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small">{alerts.length > 5 ? `${alerts.length - 5} more. ` : ''}P/E ranges come from each company's page once you've opened it on this device.</p>
      </section>
    )}
    </>
  );
}
