/**
 * The yearly plan beside what the ledger has. A plan has one balance in each year, and doesn't say whether that is what
 * there is at the start of the year or at the end of it. The ledger's own Decembers tell which.
 */
import type { Ledger } from '../data/ledger';
import { readPlan, withFit, type Plan } from './future';

/** What the investments were worth at the end of a month: every balance that isn't debt, or those in `track_balances`. */
export function invested(ledger: Ledger, year: number, month: number): number | null {
  const r = ledger.monthRow(year, month);
  if (!r) return null;
  const only = (ledger.data.config.settings.track_balances ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  let total = 0, any = false;
  for (const b of ledger.data.config.balances) {
    if (b.group === 'debt' || !ledger.has(b.key) || (only.length && !only.includes(b.key))) continue;
    const v = ledger.num(b.key, r.row);
    if (!Number.isFinite(v)) continue;
    total += v;
    any = true;
  }
  return any ? total : null;
}

/** Whether the plan has what there is at the end of each year, going by the Decembers that the ledger has. */
export function isAtYearEnd(ledger: Ledger, plan: Plan): boolean {
  let start = 0, end = 0;
  for (const y of plan.years) {
    const [before, after] = [invested(ledger, y.year - 1, 12), invested(ledger, y.year, 12)];
    if (before === null || after === null || !Number.isFinite(y.balance)) continue;
    start += Math.abs(y.balance - before);
    end += Math.abs(y.balance - after);
  }
  // Being a bit nearer can be chance.
  return end < start / 2;
}

/** The plan in the ledger's own sheet. Null when it has none. */
export function planOf(ledger: Ledger, today = new Date()): Plan | null {
  const plan = readPlan(ledger.data.datasets?.plan, ledger.data.config, today);
  return plan && withFit({ ...plan, atYearEnd: isAtYearEnd(ledger, plan) }, ledger.data.config);
}
