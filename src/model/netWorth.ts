/**
 * Example calculation used to prove the scenario pattern on fake data.
 * It will be replaced or joined by the calculations in the real spec.
 */
import type { Table } from '../data/types';
import { toNumber } from '../data/types';
import type { AssumptionDef, Assumptions } from './scenario';

export const NET_WORTH_ASSUMPTIONS: AssumptionDef[] = [
  { key: 'monthlySaving', label: 'Monthly saving', min: 0, max: 5000, step: 50, default: 800, format: 'money' },
  { key: 'annualReturn', label: 'Investment return (per year)', min: -0.05, max: 0.15, step: 0.005, default: 0.05, format: 'percent' },
  { key: 'inflation', label: 'Inflation (per year)', min: 0, max: 0.1, step: 0.005, default: 0.025, format: 'percent' },
  { key: 'years', label: 'Years ahead', min: 1, max: 40, step: 1, default: 10, format: 'number' },
];

export interface Point {
  month: string;
  value: number;
}

/** Net worth per month from an Accounts tab: every numeric column except Debt adds, Debt subtracts. */
export function actualNetWorth(accounts: Table | undefined): Point[] {
  if (!accounts) return [];
  return accounts.rows
    .map((row) => {
      let total = 0;
      for (const col of accounts.columns) {
        if (col === 'Month') continue;
        const n = toNumber(row[col]);
        if (!Number.isFinite(n)) continue;
        total += col.toLowerCase() === 'debt' ? -n : n;
      }
      return { month: row['Month'], value: total };
    })
    .filter((p) => p.month);
}

function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/**
 * Projects net worth forward from the last actual point, monthly compounding,
 * shown in today's money (deflated by inflation).
 */
export function projectNetWorth(actual: Point[], a: Assumptions): Point[] {
  const last = actual.at(-1);
  if (!last) return [];
  const months = Math.round(a.years * 12);
  const r = Math.pow(1 + a.annualReturn, 1 / 12) - 1;
  const inf = Math.pow(1 + a.inflation, 1 / 12) - 1;
  const out: Point[] = [{ month: last.month, value: last.value }];
  let nominal = last.value;
  for (let i = 1; i <= months; i++) {
    nominal = nominal * (1 + r) + a.monthlySaving;
    out.push({ month: addMonths(last.month, i), value: nominal / Math.pow(1 + inf, i) });
  }
  return out;
}
