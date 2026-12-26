/** Puts something into the settings of the app that the tool has and the app doesn't show yet. */
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { indexToCol, quoteTab } from '../../../src/data/a1';
import { configPlaces, configRows, namedBy, planHeadings, type ConfigColumn } from './appColumns';
import { settingsGrid } from './appSettings';
import type { Book, PlanColumn } from './book';
import type { Holding } from './holdings';
import type { SettingsView } from './settingsCheck';
import { enterCells } from './tabEdit';
import { insertRows } from './tabRows';
import { sizeOf } from './tabs';

/** Puts a row with this in it behind the others of its kind, or at the end when there are none. */
function putRow(book: Book, texts: Partial<Record<ConfigColumn, string | number>>): Book {
  const grid = settingsGrid(book);
  const at = configPlaces(grid);
  const before = configRows(grid).findLast((r) => r.type === texts.type)?.row;
  const row = (before ?? sizeOf(book.tabs.find((t) => t.name === CONFIG_TAB)!.cells).rows) + 1;
  const roomy = before ? insertRows(book, CONFIG_TAB, row, 1, before) : book;
  return enterCells(roomy, CONFIG_TAB, (Object.entries(texts) as [ConfigColumn, string | number][]).flatMap(([column, v]) => (at[column] && v !== '' ? [{ row, col: at[column], to: { v } }] : [])));
}

/** What the tool has a column for that Google doesn't have yet and that no row of the settings names. */
export function notInApp(book: Book, { part }: SettingsView): (PlanColumn | Holding)[] {
  const plan = book.google?.plan;
  const there = plan && part.sheet.headers[plan.tab];
  if (!plan || !there) return [];
  const { here } = planHeadings(book, there);
  const used = new Set(Object.values(part.sheet.found));
  const own = [...book.plan.filter((c) => c.holds !== 'words' && !c.detail), ...book.holdings.filter((h) => h.is !== 'rate')].filter((c) => !(c.key in plan.columns));
  return own.filter((c) => !used.has(`${quoteTab(plan.tab)}!${indexToCol(here.lastIndexOf(c.name))}`));
}

/** Such as "car_service" for "Car service". */
const keyFor = (name: string) => name.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').replace(/^(?=\d|$)/, 'c_');

/** The one that is there most often. */
function usual<T>(all: T[]): T | undefined {
  const by = new Map<string, { x: T; n: number }>();
  for (const x of all) by.set(JSON.stringify(x), { x, n: (by.get(JSON.stringify(x))?.n ?? 0) + 1 });
  return [...by.values()].sort((a, b) => b.n - a.n)[0]?.x;
}

/** The settings with rows for it, like those of what stands beside it. */
export function addToApp(book: Book, { part, config }: SettingsView, key: string): Book {
  const plan = book.google?.plan;
  const its: PlanColumn | Holding | undefined = book.plan.find((c) => c.key === key) ?? book.holdings.find((h) => h.key === key);
  if (!plan || !its) return book;
  const { here } = planHeadings(book, part.sheet.headers[plan.tab] ?? []);
  const base = keyFor(its.name);
  const field = [base, ...Array.from({ length: 99 }, (_, i) => `${base}_${i + 2}`)].find((k) => !config.fields[k])!;
  const { occurrence } = namedBy(here, here.lastIndexOf(its.name));
  const row = { type: 'field', key: field, label: its.name, tab: plan.tab, header: its.name, occurrence };
  if ('is' in its) {
    const next = putRow(book, row);
    return config.balances.length ? putRow(next, { type: 'balance', key: field, label: its.name, group: its.is === 'loan' ? 'debt' : '' }) : next;
  }
  const at = new Map(Object.entries(part.sheet.found).map(([k, where]) => [where, config.fields[k]]));
  const beside = book.plan.filter((c) => c !== its && c.under === its.under && plan.columns[c.key]).flatMap((c) => {
    const f = at.get(`${quoteTab(plan.tab)}!${indexToCol(plan.columns[c.key] - 1)}`);
    return f?.parent ? [{ parent: f.parent, group: f.group }] : [];
  });
  const next = putRow(book, { ...row, ...(its.under ? usual(beside) : {}) });
  return its.holds || !config.bankTables.length ? next : putRow(next, { type: 'bankcat', key: field, value: its.name });
}
