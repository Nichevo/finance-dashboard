/**
 * FAKE sample data for development, tests and screenshots.
 *
 * Every number here is generated from a fixed seed. None of it is real, and it
 * must stay that way: never paste real figures into this folder.
 */
import type { Workbook } from '../data/types';
import { toTable } from '../data/types';

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const CATEGORIES = ['Housing', 'Groceries', 'Transport', 'Utilities', 'Leisure', 'Other'];
const BASE_SPEND = [2000, 600, 300, 250, 400, 200];

export function sampleWorkbook(months = 24, start = '2025-01'): Workbook {
  const rand = seeded(42);
  const [y0, m0] = start.split('-').map(Number);
  const accounts: string[][] = [['Month', 'Cash', 'Savings', 'Investments', 'Debt']];
  const spending: string[][] = [['Month', 'Category', 'Amount']];
  let cash = 5000, savings = 20000, investments = 50000, debt = 30000;
  for (let i = 0; i < months; i++) {
    const d = new Date(Date.UTC(y0, m0 - 1 + i, 1));
    const month = d.toISOString().slice(0, 7);
    cash = Math.max(1000, cash + (rand() - 0.5) * 800);
    savings += 500 + rand() * 200;
    investments *= 1 + (rand() - 0.4) * 0.03;
    investments += 300;
    debt = Math.max(0, debt - 600);
    accounts.push([month, cash, savings, investments, debt].map((v, j) => (j === 0 ? String(v) : (v as number).toFixed(2))));
    CATEGORIES.forEach((c, j) => {
      spending.push([month, c, (BASE_SPEND[j] * (0.85 + rand() * 0.3)).toFixed(2)]);
    });
  }
  const assumptions: string[][] = [
    ['Key', 'Value'],
    ['monthlySaving', '800'],
    ['annualReturn', '5%'],
    ['inflation', '2.5%'],
  ];
  return {
    Accounts: toTable('Accounts', accounts),
    Spending: toTable('Spending', spending),
    Assumptions: toTable('Assumptions', assumptions),
  };
}
