/**
 * The way back to a normal spreadsheet: a copy of everything as an .xlsx file. It looks like the planning table, and
 * each figure in it is a simple formula. It is made again after every change, so it is there even when the tool isn't.
 */
import { strFromU8, unzipSync } from 'fflate';
import { rowMonth, spent, type Book, type PlanColumn, type Txn } from './book';
import { AHEAD, bankSum, BREAKDOWNS, first, heads, layout, monthCell, NOTE, PAST, placed, PLANNING, ROWS, startOf, TOP, type FormulaOf, type Placed } from './copyParts';
import { addMonths, dateLabel, toSerial } from './dates';
import { breakdownsTab, detailColumns } from './detailsCopy';
import { formulaFor } from './entry';
import { figuresOf, type Figures } from './figures';
import { worthsOf } from './holdings';
import { HOLDINGS, holdingTabs, RETURNS } from './holdingsCopy';
import { makeXlsx, type OutCell, type OutTab } from './makeXlsx';
import { monthsFor, type Measure } from './measures';
import { entryAt } from './planEdit';
import { hiddenColumns, type Hidden } from './planHide';
import { blocksOf, cellAt, colourOf, lastTwelve, nextTwelve, sumAt, yearsOf, type TableColumn, type TableRow } from './planTable';
import type { Prices } from './prices';
import { pricesFor } from './googlePrices';
import { awayIn } from './resets';
import { inside, plainName, workbookIn } from './workbooks';
import { KEPT, resetsTab } from './resetsCopy';
import { SHARES, sharesTab } from './sharesCopy';
import { COLUMNS, TABLE_NAMES } from './statements';
import { sheetTime } from './tabCalc';
import { tabsCopy, type TabsCopy } from './tabsCopy';
import { catKey } from './text';
import { besides } from './totals';

const PROGRAM = 'Finance Tool';
const ABOUT = 'About this copy';
/** What the category column says for a row that still needs one. Rows that don't count have nothing there. */
const UNDECIDED = 'To decide';

/** Every bank row, oldest first. */
function rowsTab(rows: Txn[], nameOf: (category: string) => string): OutTab {
  const byDate = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return {
    name: ROWS,
    widths: [12, 10, 11, 36, 36, 12, 9, 12, 24, 22],
    freeze: { rows: 1, columns: 0, start: Math.max(2, byDate.length - 28) },
    filter: true,
    rows: [
      ['Date', 'Month', 'Account', 'Paid to', 'Note', 'Amount', 'Currency', 'Spent (NZ$)', 'Category', 'Bank’s id'].map((v) => ({ v, look: 'head', fill: 'E6F2F6' })),
      ...byDate.map((r, i): (OutCell | undefined)[] => [
        { v: toSerial(r.date), look: 'day' },
        // A row that was moved to another month keeps the month it was given.
        { v: first(rowMonth(r)), f: r.month ? undefined : `DATE(YEAR(A${i + 2}),MONTH(A${i + 2}),1)`, look: 'month' },
        { v: TABLE_NAMES[r.kind] },
        { v: r.who },
        { v: r.note },
        { v: r.amount, look: 'money' },
        { v: r.currency },
        { v: spent(r), look: 'money' },
        { v: r.category === undefined ? UNDECIDED : r.category && nameOf(r.category) },
        { v: r.raw[COLUMNS[r.kind].indexOf(r.kind === 'wise' ? 'TransferWise ID' : 'Unique Id')] },
      ]),
    ],
  };
}

/** `plan` is missing for categories that the plan has no column for, and for percentages and averages. */
type Column = Placed<TableColumn & { plan?: PlanColumn }>;

/** The planning table's columns, with everything open. The hidden ones are there as well, folded away. */
function columnsOf(book: Book, figures: Figures, hidden: Hidden): Column[] {
  const byKey = new Map(book.plan.map((c) => [c.key, c]));
  const blocks = blocksOf(book, figures, { folded: new Set(), months: figures.months, hidden, all: true });
  return placed(blocks, (n) => colourOf(blocks, n)).map((c) => ({ ...c, plan: byKey.get(c.key) }));
}

/** Adds up a total's parts in one row: SUM(D7:G7)-K7. */
function partsFormula(c: PlanColumn, columns: Column[], row: number): string {
  const runs = (keys: string[] = []) => {
    const out: [number, number][] = [];
    for (const i of columns.flatMap((x, n) => (keys.includes(x.key) ? [n] : []))) {
      if (out.length && out[out.length - 1][1] === i - 1) out[out.length - 1][1] = i;
      else out.push([i, i]);
    }
    return out.map(([a, b]) => (a === b ? `${columns[a].letter}${row}` : `SUM(${columns[a].letter}${row}:${columns[b].letter}${row})`));
  };
  const takes = runs(c.takes).map((r) => `-${r}`).join('');
  return runs(c.adds).join('+') + takes;
}

/**
 * A percentage or an average: over the months in these rows, or in one row that has a whole year or more in it. `months`
 * is how many there are.
 */
function measureCell(m: Measure & { income?: string }, columns: Column[], v: number | undefined, from: number, to: number, months: number): OutCell | undefined {
  if (v === undefined) return undefined;
  const all = (key: string | undefined) => {
    const { letter } = columns.find((c) => c.key === key)!;
    return from === to ? `${letter}${to}` : `SUM(${letter}${from}:${letter}${to})`;
  };
  return m.as === 'share' ? { v, f: `IFERROR(${all(m.of)}/${all(m.income)},"")`, look: 'share' } : { v, f: `${all(m.of)}/${months}`, look: 'sum' };
}

/** Every month going down: the bank rows added up for those that are over, and the forecasts as they were typed in. */
function planningTab(book: Book, figures: Figures, columns: Column[], formulaOf: FormulaOf): OutTab {
  const cell = (c: Column, m: string, row: number): OutCell | undefined => {
    const { plan, letter } = c;
    const ahead = m > figures.over;
    if (c.measure) {
      const line: TableRow = { is: 'month', when: m, ahead };
      const cell = measureCell(c.measure, columns, cellAt(book, figures, line, c), row + 1 - c.measure.months, row, monthsFor(c.measure, figures, line).length);
      return { ...cell, fill: c.fills[1] };
    }
    const v = figures.at(m, c.key);
    if (c.words) return { v: book.words[m]?.[c.key] };
    const e = plan && !(c.total && ahead) ? entryAt(book, plan, m, figures.over) : null;
    if (typeof e === 'string') {
      const f = formulaOf(PLANNING, c.key, m, e);
      return { v, f, look: f ? 'total' : 'typed' };
    }
    if (e !== null) return { v: e, look: 'typed', ...(c.total ? { fill: c.fills[1] } : {}) };
    if (c.total) return { v: v ?? 0, f: partsFormula(plan!, columns, row) || undefined, look: 'sum', fill: c.fills[1] };
    if (ahead || plan?.holds) return v === undefined ? undefined : { v, look: 'typed' };
    const extra = besides(book, m, c.key);
    const more = extra ? formulaOf(PLANNING, c.key, m, extra) : '';
    if (more === undefined) return { v, look: 'typed' };
    return { v, f: `${plan?.income ? '-' : ''}${bankSum(c.name, `${letter}$${TOP - 1}`, `'${ROWS}'!$B:$B,$A${row}`)}${/^(-|$)/.test(more) ? '' : '+'}${more}`, look: 'total' };
  };
  return {
    name: PLANNING,
    ...layout(columns, startOf(figures.months, figures.over)),
    rows: [...heads('Month', columns), ...figures.months.map((m, i) => [monthCell(m, figures.over), ...columns.map((c) => cell(c, m, TOP + i))])],
  };
}

/** A row for each year with its budget under it, in the same columns as the months. */
function yearsTab(book: Book, figures: Figures, columns: Column[]): OutTab {
  const rows: (OutCell | undefined)[][] = heads('Year', columns);
  const place = new Map(figures.months.map((m, i) => [m, TOP + i]));
  const add = (label: string, fill: string, cell: (c: Column, row: number) => OutCell | undefined) => {
    const row = rows.length + 1;
    rows.push([{ v: label, look: 'head', fill }, ...columns.map((c) => (c.words ? undefined : cell(c, row)))]);
    return row;
  };
  const sums = (label: string, months: string[], fill: string) => {
    const some = months.filter((m) => place.has(m));
    if (!some.length) return 0;
    const [from, to] = [place.get(some[0]), place.get(some[some.length - 1])];
    return add(label, fill, (c, row) => {
      if (c.measure) return { ...measureCell(c.measure, columns, sumAt(figures, some, c), row, row, some.length), fill: c.fills[1] };
      return { v: figures.sum(some, c.key), f: `SUM(${PLANNING}!${c.letter}${from}:${c.letter}${to})`, look: c.total ? 'sum' : 'total', ...(c.total ? { fill: c.fills[1] } : {}) };
    });
  };
  for (const y of yearsOf(figures)) {
    const year = sums(y, figures.months.filter((m) => m.startsWith(y)), `${y}-12` <= figures.over ? PAST : AHEAD);
    if (!book.entered[y]) continue;
    const at = (is: 'budget' | 'left', c: Column) => cellAt(book, figures, { is, when: y }, c);
    const budget = add(`Budget ${y}`, NOTE, (c, row) => {
      if (c.measure) return measureCell(c.measure, columns, at('budget', c), row, row, 12);
      const e = book.entered[y][c.key];
      if (e !== undefined) return { v: at('budget', c), f: typeof e === 'string' ? e : undefined, look: 'typed' };
      return at('budget', c) === undefined ? undefined : { v: at('budget', c), f: partsFormula(c.plan!, columns, row), look: 'sum' };
    });
    add(`Left ${y}`, NOTE, (c) => (at('left', c) === undefined ? undefined : { v: at('left', c), f: c.income ? `${c.letter}${year}-${c.letter}${budget}` : `${c.letter}${budget}-${c.letter}${year}`, look: 'total' }));
  }
  sums('Last 12 months', lastTwelve(figures), PAST);
  sums('Next 12 months', nextTwelve(figures), AHEAD);
  return { name: 'Years', ...layout(columns, TOP), rows };
}

/** What there is a tab for. `away` means that some of the other tabs are hidden. */
type Has = Record<'details' | 'holdings' | 'shares' | 'kept' | 'away', boolean>;

function aboutTab(now: string, has: Has, others: TabsCopy): OutTab {
  const steps = [
    `Type or paste new rows at the bottom of ${ROWS}, and copy the Month formula down.`,
    `When a month is over, copy its row in ${PLANNING} from the month above it, except for the date. Then the bank rows count instead of the forecasts.`,
    ...(has.details ? [`Type new readings and prices in ${BREAKDOWNS}, in the row of their month.`] : []),
    ...(has.holdings ? [`Type what everything is worth over the forecasts in ${HOLDINGS}. The months below it go on from there.`] : []),
    ...(has.shares ? [`For your shares, type new prices and exchange rates in ${SHARES}. The totals below them are what to type in ${HOLDINGS}.`] : []),
  ];
  const lines = [
    `A copy of everything in your Finance Tool, made on ${dateLabel(now.slice(0, 10))}.`,
    '',
    `${PLANNING} has the same groups and colours as the tool. Orange months are over: each figure adds up your bank rows with one formula. Green months are forecasts, with the same rules that you typed in. A number in blue was typed in.`,
    'Years adds up each year, with your budget for it and what is left of that.',
    ...(has.details ? [`${BREAKDOWNS} has what is behind the figures, such as the units and the prices of your bills. A number in blue was typed in, and the others are worked out.`] : []),
    ...(has.holdings
      ? [
          `${HOLDINGS} has what everything is worth. Orange months have the values that you typed in. Green ones go on from the month above them, with the growth that you expect, which is at the top, and what ${PLANNING} pays in. What you paid into each investment is on the right.`,
          `${RETURNS} has what each investment returned, by year.`,
        ]
      : []),
    ...(has.shares ? [`${SHARES} has how many shares you have, and what they are worth with the last prices.`] : []),
    ...(has.kept ? [`${KEPT} has your plan by age as it was each time that you reset it.`] : []),
    'Columns that are hidden in the tool are folded away here. Click a + above the letters of the columns to see them.',
    `${ROWS} has every row from your statements. A row without a category isn’t counted, and “${UNDECIDED}” still needs one.`,
    ...(others.tabs.length
      ? [
          `The tabs after that are the other tabs of your Google sheet, with their formulas.${others.plan ? ` These look for the figures of ${PLANNING} where Google has them, so ${others.plan} has them there. It takes them from the tabs of this copy.` : ''}`,
          `What only Google can work out, such as live prices, stays as it was.${others.noRows ? ` So do the ${others.noRows.toLocaleString('en-NZ')} formulas that look at the bank tab of your Google sheet.` : ''}`,
          ...(has.away ? ['The ones that are put away in the tool are hidden here. Right-click the name of any tab and choose Unhide to see them.'] : []),
        ]
      : []),
    '',
    'To carry on without the tool:',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
    '',
    'If you change this file, the tool leaves it alone and makes its next copy under another name.',
  ];
  return wordsTab(lines);
}

const wordsTab = (lines: string[]): OutTab => ({ name: ABOUT, widths: [120], rows: lines.map((v, i) => [{ v, look: i ? 'plain' : 'head' }]) });

/** The whole book as an .xlsx file. `from` says which version of the master file it was made from, and `away` which of the other tabs are out of the list. */
export function spreadsheetOf(book: Book, from: string, now: string, prices: Prices | null = null, away: Set<string> = new Set()): Uint8Array {
  const figures = figuresOf(book);
  const hidden = hiddenColumns(book, figures);
  const [columns, details] = [columnsOf(book, figures, hidden), detailColumns(book, hidden)];
  // Categories count as the same whatever their capitals, and the formulas match on the heading.
  const names = new Map(columns.filter((c) => !c.plan?.holds && !c.measure).map((c) => [catKey(c.name), c.name]));
  const letters = new Map([...details.filter((c) => c.detail).map((c) => [c.key, `${BREAKDOWNS}!${c.letter}`] as const), ...columns.map((c) => [c.key, `${PLANNING}!${c.letter}`] as const)]);
  const places = new Map(figures.months.map((m, i) => [m, TOP + i]));
  const cellOf = (key: string, row: string | number | undefined) => (letters.has(key) && row ? `${letters.get(key)}${row}` : undefined);
  const at = (key: string, month: string) => cellOf(key, places.get(month));
  const holdings = holdingTabs(book, figures, { at, nameOf: (key) => cellOf(key, `$${TOP - 1}`) });
  /** Whether a formula leaves this one blank. Other programs take that for text, and can't count with it. */
  const isText = (key: string, month: string) => typeof book.entered[month]?.[key] === 'string' && figures.at(month, key) === undefined;
  const formulaOf: FormulaOf = (tab, key, month, entry) =>
    formulaFor(entry, (back, of) => {
      const [k, m] = [of ?? key, addMonths(month, -back)];
      return isText(k, m) && !isText(key, month) ? undefined : (at(k, m) ?? holdings.cellOf(k, m))?.replace(`${tab}!`, '');
    })?.replace(/^=/, '');
  const shares = sharesTab(book, prices);
  const kept = resetsTab(book.resets);
  const mine = [
    planningTab(book, figures, columns, formulaOf),
    yearsTab(book, figures, columns),
    ...(details.length ? [breakdownsTab(book, figures, details, formulaOf, at)] : []),
    ...holdings.tabs,
    ...(shares ? [shares] : []),
    ...(kept ? [kept] : []),
    rowsTab(book.rows, (c) => names.get(catKey(c)) ?? c),
  ];
  const others = tabsCopy(book, sheetTime(new Date(now)), [...mine.map((t) => t.name), ABOUT], { figures, worths: worthsOf(book, figures), at: (key, month) => at(key, month) ?? holdings.cellOf(key, month) });
  const theirs = others.tabs.map((t, i) => (away.has(book.tabs[i]?.name) ? { ...t, isHidden: true } : t));
  return makeXlsx([...mine, ...theirs, aboutTab(now, { details: details.length > 0, holdings: holdings.tabs.length > 0, shares: !!shares, kept: !!kept, away: theirs.some((t) => t.isHidden) }, others)], { program: PROGRAM, from });
}

/** One of the other workbooks as an .xlsx file of its own, with all of its tabs as they are. */
export function workbookCopy(book: Book, key: string, from: string, now: string, prices: Prices | null = null): Uint8Array {
  const [w, its] = [workbookIn(book, key)!, inside(book, key)!];
  const away = awayIn(its, null);
  const { tabs } = tabsCopy(its, sheetTime(new Date(now)), [ABOUT], undefined, pricesFor(w, prices));
  const lines = [
    `A copy of ${plainName(w.file)} in your Finance Tool, made on ${dateLabel(now.slice(0, 10))}.`,
    '',
    'The tabs have the same names, cells and formulas as in your Google sheet. What only Google can work out, such as live prices, has the last value that the tool had.',
    ...(away.size ? ['The ones that are put away in the tool are hidden here. Right-click the name of any tab and choose Unhide to see them.'] : []),
    '',
    'If you change this file, the tool leaves it alone and makes its next copy under another name.',
  ];
  const theirs = tabs.map((t, i) => (away.has(its.tabs[i].name) ? { ...t, isHidden: true } : t));
  return makeXlsx([...theirs, wordsTab(lines)], { program: PROGRAM, from });
}

/** Which version of the master file this copy was made from. Null when something other than the tool saved it last. */
export function madeFrom(bytes: Uint8Array): string | null {
  try {
    const files = unzipSync(bytes, { filter: (f) => f.name === 'docProps/app.xml' || f.name === 'docProps/core.xml' });
    if (!strFromU8(files['docProps/app.xml']).includes(`<Application>${PROGRAM}</Application>`)) return null;
    return strFromU8(files['docProps/core.xml']).match(/<dc:identifier>([^<]*)<\/dc:identifier>/)?.[1] ?? null;
  } catch {
    return null;
  }
}
