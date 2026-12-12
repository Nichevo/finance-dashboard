/**
 * Which companies get the drill-down: you choose, in the sheet.
 *
 * - The biggest company exposures (dataset `topcos`), the top `company_top_count` (default 10).
 * - A watchlist (dataset `watchlist`): columns Company (or Name), Ticker (or Symbol), an
 *   optional Note (or Why / Platform) and an optional Follow column. Every company here, in the top
 *   list or held directly is followed (gets notes from its annual reports, see `companynotes`)
 *   unless its Follow cell says "no" (or n, false, 0, -), wherever else it appears.
 * - Shares held directly on the platforms in setting `company_platforms` (e.g. "IBKR, Sharesies"),
 *   from the holdings dataset. Funds and cash on those platforms can be left out with
 *   `company_skip` (comma list of names), or by asset class: only classes with "shares" count.
 *
 * Each company appears once, in the first group it is found in.
 */
import type { AppConfig } from '../config/appConfig';
import { listSetting } from '../config/appConfig';
import { toNumber } from '../data/types';
import { normName } from './company';
import type { Holding } from './invest';
import type { Company } from './portfolio';
import { UNLISTED } from './price';

export interface ResearchCompany {
  name: string;
  ticker: string;
  sector?: string;
  country?: string;
  /** Share of all investments and amount, when known. */
  share?: number;
  total?: number;
  note?: string;
  group: 'top' | 'watch' | 'held';
  /** Followed closely (Follow column in the watchlist). */
  follow?: boolean;
  /** Not listed on a share market (Ticker "private", "unlisted" or "-"): no share price, no ticker guess. */
  unlisted?: boolean;
}

type Grid = string[][];

const NO = /^(n|no|false|0|-|–|skip|don't|dont)$/i;

export function readWatchlist(grid: Grid | undefined): { name: string; ticker: string; note: string; follow: boolean; unlisted: boolean }[] {
  if (!grid?.length) return [];
  const hi = grid.findIndex((r) => r.some((c) => /^(company|name)$/i.test((c ?? '').trim())));
  if (hi < 0) return [];
  const head = grid[hi].map((h) => (h ?? '').trim().toLowerCase());
  const at = (re: RegExp) => head.findIndex((h) => re.test(h));
  const ci = at(/^(company|name)$/), ti = at(/^(ticker|symbol|code)$/), ni = at(/^(note|notes|why|platform)$/), fi = at(/^(follow|follow closely|following|closely)$/);
  return grid.slice(hi + 1)
    .map((r) => ({ name: (r[ci] ?? '').trim(), ticker: ti >= 0 ? (r[ti] ?? '').trim() : '', note: ni >= 0 ? (r[ni] ?? '').trim() : '', follow: !(fi >= 0 && NO.test((r[fi] ?? '').trim())) }))
    .filter((x) => x.name || x.ticker)
    .map((x) => {
      const unlisted = UNLISTED.test(x.ticker);
      return { ...x, name: x.name || (unlisted ? '' : x.ticker), ticker: unlisted ? '' : x.ticker, unlisted };
    })
    .filter((x) => x.name);
}

/** Holding names often end in " shares" or carry the ticker in brackets: "Example Co (EXC)". */
function fromHolding(h: Holding): { name: string; ticker: string } {
  const m = /^(.*?)\s*\(([A-Z0-9.:-]{1,12})\)\s*$/.exec(h.name);
  const name = (m ? m[1] : h.name).replace(/\s+(shares|ordinary shares|stock)$/i, '').trim();
  return { name, ticker: m ? m[2] : '' };
}

export function researchCompanies(top: Company[], watch: Grid | undefined, holdings: Holding[], cfg: AppConfig): ResearchCompany[] {
  const n = toNumber(cfg.settings.company_top_count);
  const topN = Number.isFinite(n) && n >= 0 ? Math.round(n) : 10;
  const skip = new Set(listSetting(cfg, 'company_skip').map(normName));
  const platforms = listSetting(cfg, 'company_platforms').map((p) => p.toLowerCase());
  const seen = new Set<string>();
  const out: ResearchCompany[] = [];
  const add = (c: ResearchCompany) => {
    const keys = [normName(c.name), c.ticker ? `t:${c.ticker.toUpperCase()}` : ''].filter(Boolean);
    if (!keys[0] || skip.has(keys[0]) || keys.some((k) => seen.has(k))) return;
    keys.forEach((k) => seen.add(k));
    out.push(c);
  };
  for (const c of top.slice(0, topN)) add({ name: c.name, ticker: c.ticker, sector: c.sector, country: c.country, share: c.share, total: c.total, group: 'top' });
  const wl = readWatchlist(watch);
  for (const w of wl) add({ name: w.name, ticker: w.ticker, note: w.note, group: 'watch', follow: w.follow, ...(w.unlisted ? { unlisted: true } : {}) });
  const total = holdings.reduce((s, h) => s + h.value, 0);
  for (const h of holdings) {
    if (!platforms.includes(h.platform.toLowerCase()) || !/shares/i.test(h.assetClass)) continue;
    const { name, ticker } = fromHolding(h);
    add({ name, ticker, note: h.platform, total: h.value, share: total ? h.value / total : undefined, group: 'held' });
  }
  // Everything is followed unless the watchlist says "no" for it; a company found first in another
  // group takes the watchlist's Follow choice (and its ticker if it had none).
  for (const c of out) c.follow ??= true;
  for (const w of wl) {
    const t = w.ticker.toUpperCase();
    const hit = out.find((c) => (t && c.ticker.toUpperCase() === t) || normName(c.name) === normName(w.name));
    if (hit) { hit.follow = w.follow; if (!hit.ticker && w.ticker) hit.ticker = w.ticker; }
  }
  return out;
}
