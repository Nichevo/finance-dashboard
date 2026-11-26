import { useEffect, useMemo, useState } from 'react';
import { priceHistory } from '../data/companyData';
import type { SheetData } from '../data/load';
import { readHoldings } from '../model/invest';
import { bigMoves, marketMoves, moveAlertLimit } from '../model/markets';
import { priceSymbol } from '../model/price';
import { readTable, readTopCompanies } from '../model/portfolio';
import { researchCompanies } from '../model/watchlist';
import { p1 } from './investUi';

/**
 * Home: followed companies whose share price moved more than `move_alert` in a week.
 * Only companies with a ticker in the sheet are checked, so Home doesn't search for tickers.
 * Prices come through the site's /api/price function; if that can't be reached nothing shows.
 */
export function BigMoves({ data, onOpen }: { data: SheetData; onOpen: () => void }) {
  const cfg = data.config;
  const ds = data.datasets ?? {};
  const limit = moveAlertLimit(cfg.settings.move_alert);
  const list = useMemo(() => {
    if (!limit) return [];
    return researchCompanies(readTopCompanies(readTable(ds.topcos)), ds.watchlist, readHoldings(ds.holdings), cfg)
      .filter((c) => c.follow !== false && c.ticker)
      .map((c) => ({ name: c.name, symbol: priceSymbol(c.ticker, c.country) }));
  }, [ds.topcos, ds.watchlist, ds.holdings, cfg, limit]);
  const [weeks, setWeeks] = useState<{ name: string; week: number | null }[]>([]);
  useEffect(() => {
    let live = true;
    if (!list.length) return;
    Promise.all(list.map((c) => priceHistory(c.symbol, '1y').then((h) => ({ name: c.name, week: h ? marketMoves(h)?.week ?? null : null }), () => ({ name: c.name, week: null }))))
      .then((r) => live && setWeeks(r));
    return () => { live = false; };
  }, [list]);
  const big = bigMoves(weeks, limit);
  if (!big.length) return null;
  const open = () => {
    try { localStorage.setItem('fd.invest.view', 'companies'); } catch { /* private mode */ }
    onOpen();
  };
  return (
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
  );
}
