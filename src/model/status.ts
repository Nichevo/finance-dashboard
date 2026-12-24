/**
 * The Status screen: what needs updating in the sheet this period, what is
 * missing or not linked, and what the app will do next.
 *
 * Pure functions of the ledger and today's date.
 */
import type { TaskDef } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { MONTH_NAMES, fromMonthIndex, monthIndex, parseDateMonth } from '../data/ledger';
import { toNumber } from '../data/types';
import { sheetHealth } from './home';

export type Level = 'ok' | 'due' | 'missing' | 'info';

export interface StatusItem {
  level: Level;
  title: string;
  detail?: string;
}

export interface Period {
  year: number;
  month: number;
}

const label = (p: Period) => `${MONTH_NAMES[p.month - 1]} ${p.year}`;

/** The month whose numbers should be in by now: the last full month before today. */
export function duePeriod(today: Date): Period {
  return fromMonthIndex(monthIndex(today.getFullYear(), today.getMonth() + 1) - 1);
}

/** Built-in checks of what the sheet needs this period. */
export function updateChecks(ledger: Ledger, today: Date): StatusItem[] {
  const cfg = ledger.data.config;
  const cols = ledger.data.columns;
  const due = duePeriod(today);
  const dueIdx = monthIndex(due.year, due.month);
  const items: StatusItem[] = [];

  for (const t of cfg.bankTables) {
    let latest = -1;
    for (const c of cols[t.roles.month] ?? []) {
      const p = parseDateMonth(c ?? '');
      if (p) latest = Math.max(latest, monthIndex(p.year, p.month));
    }
    const name = cfg.fields[t.roles.month]?.label?.replace(/\s*month$/i, '') || t.key;
    if (latest < 0) items.push({ level: 'missing', title: `${name} bank table has no rows with a month`, detail: 'Check the Month column the settings tab points at.' });
    else if (latest < dueIdx) {
      const from = fromMonthIndex(latest + 1);
      items.push({
        level: 'due',
        title: `Add ${name.toLowerCase()} bank rows for ${latest + 1 === dueIdx ? label(due) : `${label(from)} to ${label(due)}`}`,
        detail: `The latest month there is ${label(fromMonthIndex(latest))}.`,
      });
    } else items.push({ level: 'ok', title: `${name} bank rows are in up to ${label(fromMonthIndex(latest))}` });
  }
  if (!cfg.bankTables.length && ledger.lastActual) {
    const last = monthIndex(ledger.lastActual.year, ledger.lastActual.month);
    items.push(last < dueIdx
      ? { level: 'due', title: `Add bank statements for ${label(due)}`, detail: `The latest actual month is ${label(ledger.lastActual)}.` }
      : { level: 'ok', title: `Actual months are in up to ${label(ledger.lastActual)}` });
  }

  const lastMonthRow = ledger.months[ledger.months.length - 1];
  const thisYear = today.getFullYear();
  if (!lastMonthRow || lastMonthRow.year < thisYear || (lastMonthRow.year === thisYear && lastMonthRow.month < 12)) {
    items.push({ level: 'missing', title: `Add month rows to the end of ${thisYear}`, detail: lastMonthRow ? `The last month row is ${label(lastMonthRow)}.` : 'No month rows were found.' });
  }
  if (!ledger.yearRow(thisYear)) items.push({ level: 'missing', title: `Add a ${thisYear} year row`, detail: 'Totals for the year come from it.' });
  if (today.getMonth() + 1 >= 10 && !ledger.yearRow(thisYear + 1)) {
    items.push({ level: 'due', title: `Add the ${thisYear + 1} forecast`, detail: 'A year row and month rows for next year, so the forecast years show.' });
  }
  return items;
}

/** Whether a reminder from the settings tab is due in a period. */
export function taskDue(t: TaskDef, p: Period): boolean {
  if (t.every === 'monthly') return true;
  if (t.every === 'quarterly') return [1, 4, 7, 10].includes(p.month);
  return t.months.includes(p.month);
}

const daysIn = (p: Period) => new Date(p.year, p.month, 0).getDate();

/** The date a reminder with a day falls due in a period (the 31st means the last day in short months). */
export function taskDate(t: TaskDef, p: Period): Date {
  return new Date(p.year, p.month - 1, Math.min(t.day ?? 1, daysIn(p)));
}

/**
 * The period a reminder is open for today, or null when it isn't due now.
 * Without a day: last month's figures, in the months it applies to.
 * With a day (e.g. the 21st): the latest due date on or before today, so it stays
 * open until ticked and moves on at the next due date.
 */
export function taskPeriod(t: TaskDef, today: Date): Period | null {
  if (t.day == null) {
    const due = duePeriod(today);
    return taskDue(t, due) ? due : null;
  }
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let i = monthIndex(today.getFullYear(), today.getMonth() + 1);
  for (let n = 0; n < 13; n++, i--) {
    const p = fromMonthIndex(i);
    if (taskDue(t, p) && taskDate(t, p) <= start) return p;
  }
  return null;
}

/** The next due date after the open one, for reminders with a day. */
export function nextTaskDate(t: TaskDef, today: Date): Date | null {
  if (t.day == null) return null;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  let i = monthIndex(today.getFullYear(), today.getMonth() + 1);
  for (let n = 0; n < 13; n++, i++) {
    const p = fromMonthIndex(i);
    if (taskDue(t, p) && taskDate(t, p) > start) return taskDate(t, p);
  }
  return null;
}

/** Key for remembering a ticked reminder on this device. */
export const tickKey = (t: TaskDef, p: Period) => `${t.key}:${p.year}-${String(p.month).padStart(2, '0')}`;

export interface Unlinked {
  table: string;
  category: string;
  count: number;
  total: number;
}

/** Bank categories in the last 12 months that no "bankcat" row links to a sheet column. */
export function unlinkedCategories(ledger: Ledger, today: Date): Unlinked[] {
  const cfg = ledger.data.config;
  const cols = ledger.data.columns;
  const known = new Set(cfg.bankCategories.flatMap((b) => b.names));
  const end = monthIndex(today.getFullYear(), today.getMonth() + 1);
  const map = new Map<string, Unlinked>();
  for (const t of cfg.bankTables) {
    const months = cols[t.roles.month] ?? [];
    months.forEach((c, row) => {
      const p = parseDateMonth(c ?? '');
      if (!p || monthIndex(p.year, p.month) <= end - 13) return;
      const raw = (cols[t.roles.category]?.[row] ?? '').trim();
      if (!raw || known.has(raw.toLowerCase())) return;
      const n = toNumber(cols[t.roles.amount]?.[row]);
      if (!Number.isFinite(n) || n === 0) return;
      const k = `${t.key}|${raw.toLowerCase()}`;
      const u = map.get(k) ?? { table: t.key, category: raw, count: 0, total: 0 };
      u.count += 1;
      u.total += t.spendPositive ? n : -n;
      map.set(k, u);
    });
  }
  return [...map.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
}

/** Everything missing or not linked: sheet health problems, unlinked bank categories, columns without merchants. */
export function missingChecks(ledger: Ledger, today: Date): StatusItem[] {
  const cfg = ledger.data.config;
  const items: StatusItem[] = sheetHealth(ledger)
    .filter((h) => h.level !== 'ok')
    .map((h) => ({ level: h.level === 'error' ? 'missing' : 'info', title: h.text }));
  for (const u of unlinkedCategories(ledger, today)) {
    items.push({
      level: 'missing',
      title: `Bank category "${u.category}" isn't linked to a sheet column`,
      detail: `${u.count} row${u.count > 1 ? 's' : ''} in the ${u.table} table in the last 12 months. Add it to a "bankcat" row in the settings tab to see its merchants.`,
    });
  }
  if (cfg.bankTables.length) {
    const linked = new Set(cfg.bankCategories.map((b) => b.column));
    const parents = new Set(cfg.categories.map((c) => c.key));
    const noBank = Object.values(cfg.fields).filter((f) => f.parent && parents.has(f.parent) && !linked.has(f.key));
    if (noBank.length) {
      items.push({
        level: 'info',
        title: `${noBank.length} spending column${noBank.length > 1 ? 's have' : ' has'} no bank categories, so no merchants`,
        detail: noBank.map((f) => f.label).join(', '),
      });
    }
  }
  return items;
}

export interface RoadmapItem {
  title: string;
  state: 'done' | 'next' | 'later';
  detail: string;
}

/** What the app does and will do. Generic on purpose: nothing personal belongs here. */
export const ROADMAP: RoadmapItem[] = [
  { title: 'Home', state: 'done', detail: 'Latest month, what changed since the month before, balances and sheet health.' },
  { title: 'Spending: money flow', state: 'done', detail: 'Where the money went, by period, with the year before.' },
  { title: 'Spending: merchants', state: 'done', detail: 'Merchants inside each category from the bank tables.' },
  { title: 'Spending: needs, wants and trends', state: 'done', detail: 'Needs and wants per year and a drill-down over the years.' },
  { title: 'Status and checklist', state: 'done', detail: 'This screen.' },
  { title: 'Investments', state: 'done', detail: 'Growth against the market, where the gap comes from, 12-month returns, holdings and gaps to the world market.' },
  { title: 'Investments: concentration and hedging', state: 'done', detail: 'Biggest companies, concentration over time, hedged or unhedged, and your hedges.' },
  { title: 'Future: what-if', state: 'done', detail: 'Your yearly plan re-run with your own return, inflation, retirement ages and spending, with sliders.' },
  { title: 'Future: job loss', state: 'done', detail: 'Redundancy pay, safe points, spending options and every job-loss age.' },
  { title: 'Spending: against budget', state: 'done', detail: "This year against your targets, spending against the plan's model, and spending against what the investments could pay." },
  { title: 'Investments: returns over time', state: 'done', detail: 'Yearly returns, worst fall and recovery, and returns by platform.' },
  { title: 'Future: plan check', state: 'done', detail: "The yearly plan with one assumption changed at a time, and when the money runs out under each." },
  { title: 'Reference figures', state: 'done', detail: 'Comparison figures from a tab in the sheet, in More.' },
  { title: 'Home: needs a look and worth a look', state: 'done', detail: 'Targets off course, a moved job-loss safe age and stale holdings, plus three short insights.' },
  { title: 'Partner, home assets, coming up and method notes', state: 'done', detail: 'Extra sections in More.' },
  { title: 'Saved scenarios side by side', state: 'done', detail: 'Name a what-if or job-loss setup and compare two.' },
  { title: 'Tax', state: 'done', detail: 'What to collect for the tax year, what is in, past years and how it works (More).' },
  { title: 'Home: on track against the plan', state: 'done', detail: 'Investments now against where the yearly plan expected them, with money added and growth.' },
  { title: 'Future: range of outcomes', state: 'done', detail: 'The what-if run 500 times with returns that rise and fall: the chance the money lasts, and a bad and typical case.' },
  { title: 'Future: can I afford it?', state: 'done', detail: 'A one-off or monthly cost and what it does to the earliest retirement age.' },
  { title: 'Privacy mode', state: 'done', detail: 'Hide amounts on every screen with one tap; percentages and chart shapes stay.' },
  { title: 'Spending: subscriptions and bills', state: 'done', detail: 'Regular charges found in the bank data, price rises and ones that stopped.' },
  { title: 'Investments: mix against your target', state: 'done', detail: 'Drift from a target mix, what to buy or sell, and a Home alert.' },
  { title: 'Sync between devices', state: 'done', detail: 'Saved scenarios, ticks and what-if settings through a Dropbox app folder (optional).' },
  { title: 'Investments: Returns, Holdings, Risk and Currency', state: 'done', detail: 'Each holding with its share and gain or loss, flags when one company, platform, sector or currency is too big, and reminders on a set day.' },
  { title: 'Figures from the Finance Tool', state: 'done', detail: 'A locked copy from the tool on your PC instead of the Google sheet, with a switch in More (optional).' },
  { title: 'PC helper for holdings updates', state: 'later', detail: 'Reads provider exports from a folder and updates the holdings workbook, history and snapshot.' },
];

/** How many things are left to update this period (checks plus unticked reminders). */
export function openCount(ledger: Ledger, today: Date, ticks: Record<string, boolean>): number {
  return updateChecks(ledger, today).filter((c) => c.level !== 'ok').length
    + ledger.data.config.tasks.filter((t) => {
      const p = taskPeriod(t, today);
      return p && !ticks[tickKey(t, p)];
    }).length;
}
