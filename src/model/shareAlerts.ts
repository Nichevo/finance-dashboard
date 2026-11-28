/**
 * "Worth a look" on Home for followed companies: a P/E outside the company's own usual range, a move
 * out of step with the line it usually follows, a price
 * near its 52-week low, and (for shares you hold) an ex-dividend date coming up. Pure, so it runs in tests.
 *
 * The usual P/E range needs ten years of prices and the company's figures, which are too heavy to load
 * for every company on Home. So the company page remembers each company's range and earnings per share
 * when it works them out (a `PeMemo`), and Home compares today's price with that.
 */
import type { Step } from './comove';
import { stepText } from './comove';
import { range52 } from './glance';
import type { PriceHistory } from './price';
import { nextDividends } from './upcoming';

export interface PeMemo {
  /** Earnings per share the P/E was worked out from, in the price's currency. */
  eps: number;
  /** Middle 80% of past P/Es, and the median. */
  low: number;
  median: number;
  high: number;
  currency: string;
  asOf: string;
}

export interface ShareAlert {
  name: string;
  kind: 'pe-low' | 'pe-high' | 'near-low' | 'ex-div' | 'out-of-step';
  title: string;
  detail: string;
  tone: 'good' | 'info' | 'bad';
}

export interface AlertInput { name: string; held: boolean; h: PriceHistory | null; pe?: PeMemo | null; steps?: Step[] }

const DAY = 864e5;
const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

/** A memo from the company page's P/E band: EPS is backed out of the last close and today's P/E. */
export function peMemo(band: { now: number; low: number; median: number; high: number } | null, h: PriceHistory | null): PeMemo | null {
  if (!band || !h?.closes.length || !(band.now > 0)) return null;
  const last = h.closes[h.closes.length - 1];
  return { eps: last / band.now, low: band.low, median: band.median, high: band.high, currency: h.currency ?? '', asOf: h.dates[h.dates.length - 1] };
}

/**
 * Alerts, most useful first: P/E below its usual range, near the 52-week low, ex-dividend soon,
 * then P/E above its usual range (held shares only). Memos older than 15 months are ignored, as a
 * newer year's earnings will have changed the P/E.
 */
export function shareAlerts(items: AlertInput[], today: string, nearLow = 0.05, exDays = 14): ShareAlert[] {
  const out: ShareAlert[] = [];
  for (const c of items) {
    const r = range52(c.h);
    const pe = c.pe && r && t(today) - t(c.pe.asOf) < 456 * DAY && (!c.pe.currency || !c.h?.currency || c.pe.currency === c.h.currency) ? r.last / c.pe.eps : null;
    const usual = c.pe ? `usual ${c.pe.low.toFixed(0)}–${c.pe.high.toFixed(0)}, median ${c.pe.median.toFixed(0)}` : '';
    if (pe != null && pe < c.pe!.low) {
      out.push({ name: c.name, kind: 'pe-low', title: `${c.name} P/E ${pe.toFixed(1)}, below its usual range`, detail: `Cheaper than usual against its own past (${usual}). Worth checking why.`, tone: 'good' });
    }
    const st = (c.steps ?? []).map(stepText).find((x) => !!x);
    if (st) out.push({ name: c.name, kind: 'out-of-step', title: `${c.name} out of step with its usual pattern`, detail: st.text.replace(/^Out of step this (week|month): /, (_m, w) => `This ${w}: `), tone: st.gap < 0 ? 'bad' : 'info' });
    const days = c.h?.dates.length ? (t(c.h.dates[c.h.dates.length - 1]) - t(c.h.dates[0])) / DAY : 0;
    if (r && days >= 300 && r.high > r.low && r.last <= r.low * (1 + nearLow)) {
      out.push({ name: c.name, kind: 'near-low', title: `${c.name} near its 52-week low`, detail: `${(r.last / r.low - 1 >= 0.0005 ? `${((r.last / r.low - 1) * 100).toFixed(1)}% above` : 'At')} the low, ${((1 - r.last / r.high) * 100).toFixed(0)}% below the high.`, tone: c.held ? 'bad' : 'info' });
    }
    if (c.held && c.h) {
      const end = new Date(t(today) + exDays * DAY).toISOString().slice(0, 10);
      const next = nextDividends(c.h.dividends, today, c.h.currency).find((d) => d.date <= end);
      if (next) out.push({ name: c.name, kind: 'ex-div', title: `${c.name} ex-dividend about ${next.date}`, detail: `Expected from a year ago (${next.detail}). Hold on the day before to get it.`, tone: 'info' });
    }
    if (c.held && pe != null && pe > c.pe!.high) {
      out.push({ name: c.name, kind: 'pe-high', title: `${c.name} P/E ${pe.toFixed(1)}, above its usual range`, detail: `Dearer than usual against its own past (${usual}).`, tone: 'info' });
    }
  }
  const rank = { 'pe-low': 0, 'out-of-step': 1, 'near-low': 2, 'ex-div': 3, 'pe-high': 4 };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind]);
}
