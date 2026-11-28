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
import { loadPeMemos } from '../peMemo';
import { p1 } from './investUi';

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
  const list = useMemo(() => researchCompanies(readTopCompanies(readTable(ds.topcos)), ds.watchlist, readHoldings(ds.holdings), cfg)
    .filter((c) => c.follow !== false && c.ticker)
    .map((c) => ({ name: c.name, symbol: priceSymbol(c.ticker, c.country), held: c.group === 'held' || (c.total ?? 0) > 0 })), [ds.topcos, ds.watchlist, ds.holdings, cfg]);
  const [hs, setHs] = useState<{ name: string; symbol: string; held: boolean; h: PriceHistory | null }[]>([]);
  useEffect(() => {
    let live = true;
    if (!list.length) return;
    Promise.all(list.map((c) => priceHistory(c.symbol, '1y').then((h) => ({ ...c, h }), () => ({ ...c, h: null }))))
      .then((r) => live && setHs(r));
    return () => { live = false; };
  }, [list]);
  const big = limit ? bigMoves(hs.map((c) => ({ name: c.name, week: c.h ? marketMoves(c.h)?.week ?? null : null })), limit) : [];
  const alerts = useMemo(() => {
    if (/^(none|off|no)$/i.test((cfg.settings.share_alerts ?? '').trim())) return [];
    const memos = loadPeMemos();
    return shareAlerts(hs.map((c) => ({ ...c, pe: memos[c.symbol] ?? null })), new Date().toISOString().slice(0, 10));
  }, [hs, cfg.settings.share_alerts]);
  if (!big.length && !alerts.length) return null;
  const open = () => {
    try { localStorage.setItem('fd.invest.view', 'companies'); } catch { /* private mode */ }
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
