/**
 * Subscriptions and regular bills found in the bank transactions: merchants
 * charged once in nearly every month (or once a year in the same month).
 * Subscriptions keep the same price; bills (power, phone) move around.
 * Flags price rises and charges that have stopped.
 *
 * Bank rows only carry a month, so "regular" means "in most months", not an
 * exact day. Payments to and from people are never counted.
 */
import { MASKED, type Txn } from './merchants';

export interface Subscription {
  merchant: string;
  column: string;
  category: string;
  cadence: 'monthly' | 'yearly';
  /** Same price each time (subscription) or an amount that moves around (bill, e.g. power). */
  kind: 'subscription' | 'bill';
  /** The latest charge (a month's total for monthly ones). */
  amount: number;
  /** What it costs over a year at the latest amount. */
  yearly: number;
  /** The charge about a year before (or the first one seen), for price rises. */
  was: number | null;
  /** Relative change from `was` to `amount`. */
  rise: number | null;
  /** Month index (year * 12 + month − 1) of the latest charge. */
  last: number;
  /** No charge where one was expected in the latest months: it may have been cancelled. */
  stopped: boolean;
  /** How many months (or years) it has been seen. */
  seen: number;
}

export interface SubscriptionSummary {
  /** Latest month in the bank data. */
  latest: number;
  items: Subscription[];
  /** Yearly cost of the ones still running. */
  yearlyTotal: number;
  rises: Subscription[];
  stopped: Subscription[];
}

const masked = new Set<string>(Object.values(MASKED));
const idx = (t: Txn) => t.year * 12 + t.month - 1;
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const similar = (xs: number[], tol: number) => {
  const m = median(xs);
  return m > 0 && xs.every((x) => Math.abs(x - m) <= m * tol);
};

export interface SubscriptionOptions {
  /** Months looked back over for monthly charges. */
  window?: number;
  /** Least number of months with a charge inside the window. */
  minMonths?: number;
  /** How far a bill's monthly charge may stray from the usual one. */
  tolerance?: number;
  /** Merchants never to list (setting subscription_ignore), any case. */
  ignore?: string[];
  /** A rise smaller than this is ignored (subscriptions; bills use three times it). */
  riseFrom?: number;
}

export function findSubscriptions(txns: Txn[], opts: SubscriptionOptions = {}): SubscriptionSummary | null {
  const window = opts.window ?? 12, minMonths = opts.minMonths ?? 4, billTol = opts.tolerance ?? 0.4, riseFrom = opts.riseFrom ?? 0.03;
  const ignore = new Set((opts.ignore ?? []).map((x) => x.trim().toLowerCase()));
  const spend = txns.filter((t) => t.amount > 0 && t.merchant && !masked.has(t.merchant) && !ignore.has(t.merchant.toLowerCase()));
  if (!spend.length) return null;
  const latest = Math.max(...spend.map(idx));
  const byMerchant = new Map<string, Txn[]>();
  for (const t of spend) byMerchant.set(t.merchant, [...(byMerchant.get(t.merchant) ?? []), t]);

  const items: Subscription[] = [];
  for (const [merchant, ts] of byMerchant) {
    const months = new Map<number, { total: number; count: number }>();
    for (const t of ts) {
      const m = months.get(idx(t)) ?? { total: 0, count: 0 };
      months.set(idx(t), { total: m.total + t.amount, count: m.count + 1 });
    }
    const keys = [...months.keys()].sort((a, b) => a - b);
    const lastSeen = keys[keys.length - 1];
    // Charges that ended well over a year ago are history, not something to flag.
    if (latest - lastSeen > 15) continue;
    // The window ends at this merchant's own last charge, so one that stopped still shows its pattern.
    const recent = keys.filter((k) => k > lastSeen - window);
    const top = mostCommon(ts.map((t) => t.column));
    const base = { merchant, column: top, category: ts.find((t) => t.column === top)?.category ?? '' };

    // Monthly: one charge in (nearly) every recent month. A subscription keeps
    // the same price (allowing one price change); a bill moves around.
    const single = recent.filter((k) => months.get(k)!.count === 1).length;
    if (recent.length >= minMonths && single >= recent.length * 0.8) {
      const amounts = recent.map((k) => months.get(k)!.total);
      const fixed = similar(amounts, 0.03) || steadyWithStep(amounts, 0.03);
      const gaps = recent.slice(1).map((k, i) => k - recent[i]);
      const usualGap = Math.max(1, median(gaps.length ? gaps : [1]));
      if ((fixed || similar(amounts, billTol)) && usualGap <= 2) {
        const last = recent[recent.length - 1];
        const amount = months.get(last)!.total;
        let was: number | null = null, now = amount;
        if (fixed) {
          const yearAgo = keys.filter((k) => k <= last - 11).pop();
          was = months.get(yearAgo ?? keys[0])!.total;
        } else {
          // Bills: the last three months against the same three a year before.
          const avg = (ks: number[]) => ks.reduce((t, k) => t + months.get(k)!.total, 0) / ks.length;
          const lastThree = recent.slice(-3);
          const before = lastThree.map((k) => k - 12).filter((k) => months.has(k));
          if (before.length === lastThree.length) { now = avg(lastThree); was = avg(before); }
        }
        items.push({
          ...base, cadence: 'monthly', kind: fixed ? 'subscription' : 'bill', amount, yearly: (fixed ? amount : median(amounts)) * 12 / usualGap, was,
          rise: was != null && was > 0 && keys[0] < last ? now / was - 1 : null,
          last, stopped: latest - last > usualGap + 1, seen: keys.length,
        });
        continue;
      }
    }
    // Yearly: one charge in the same month of at least two years, similar amounts.
    const yearly = keys.filter((k) => months.get(k)!.count === 1);
    const sameMonth = yearly.filter((k) => yearly.some((j) => j !== k && (j - k) % 12 === 0));
    if (sameMonth.length >= 2 && sameMonth.length === keys.length && similar(sameMonth.map((k) => months.get(k)!.total), 0.25)) {
      const last = sameMonth[sameMonth.length - 1];
      const amount = months.get(last)!.total, was = months.get(sameMonth[sameMonth.length - 2])!.total;
      items.push({
        ...base, cadence: 'yearly', kind: 'subscription', amount, yearly: amount, was, rise: was > 0 ? amount / was - 1 : null,
        last, stopped: latest - last > 13, seen: sameMonth.length,
      });
    }
  }
  items.sort((a, b) => Number(a.stopped) - Number(b.stopped) || b.yearly - a.yearly);
  const running = items.filter((s) => !s.stopped);
  return {
    latest, items,
    yearlyTotal: running.reduce((s, x) => s + x.yearly, 0),
    rises: running.filter((s) => s.rise != null && s.rise >= (s.kind === 'bill' ? riseFrom * 3 : riseFrom)).sort((a, b) => b.rise! - a.rise!),
    stopped: items.filter((s) => s.stopped),
  };
}

function mostCommon(xs: string[]): string {
  const c = new Map<string, number>();
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1);
  return [...c].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

/** True when the amounts are steady before and after one change (a price rise or cut). */
function steadyWithStep(xs: number[], tol: number): boolean {
  for (let i = 2; i <= xs.length - 2; i++) {
    if (similar(xs.slice(0, i), tol / 2) && similar(xs.slice(i), tol / 2)) return true;
  }
  return false;
}
