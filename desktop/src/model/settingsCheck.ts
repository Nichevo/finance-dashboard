/**
 * What the app's settings find, and what is wrong with them. Whoever opens their tab sees that beside it, with a click for
 * what can be put right.
 */
import { CONFIG_COLUMNS, CONFIG_TAB, type AppConfig, type DatasetDef } from '../../../src/config/appConfig';
import { indexToCol, parseRange } from '../../../src/data/a1';
import { norm } from '../../../src/data/load';
import { formulaKeys, parseFormula } from '../../../src/model/formula';
import { configPlaces, configRows, namedBy, occurrenceIn, planHeadings, type ConfigColumn, type ConfigRow } from './appColumns';
import { configOf, rowsByKey } from './appSettings';
import type { Book } from './book';
import type { AppPart } from './forApp';
import { nearest } from './near';
import type { Calc } from './sheetCalc';
import { isKnownSetting, KIND_HELP, settingNames } from './settingsHelp';
import type { TabEntry } from './tabEdit';
import { textIn } from './tabCalc';
import type { Tab } from './tabs';
import { workbookIn } from './workbooks';

/** Something to do about it with one click. */
export interface Fix {
  says: string;
  entries: TabEntry[];
}

export interface Trouble {
  row: number;
  /** What the row is about. */
  name: string;
  says: string;
  /** A note is something that may well be meant like that. */
  isNote?: true;
  fixes?: Fix[];
}

/** Everything that is asked again and again about the settings. */
export interface SettingsView {
  part: AppPart;
  config: AppConfig;
  rows: ConfigRow[];
  at: Record<ConfigColumn, number>;
}

/** `part` is what the app reads with the settings that there are now. */
export function viewOf(part: AppPart): SettingsView {
  const grid = part.sheet.configGrid;
  return { part, config: configOf(grid), rows: configRows(grid), at: configPlaces(grid) };
}

export const entryFor = ({ at }: SettingsView, row: number, column: ConfigColumn, v: string | number): TabEntry[] => (at[column] ? [{ row, col: at[column], to: v === '' ? null : { v } }] : []);

/** The tabs that a row can name: those of the finance sheet, or of another workbook. */
export function tabsFor(book: Book, workbook = ''): string[] {
  return workbook ? (workbookIn(book, workbook)?.tabs ?? []).map((t) => t.name) : [...book.behind, ...book.tabs].map((t) => t.name);
}

/** A column that a row can name, as it is called here. */
export interface Choosable {
  /** Counted from 0. */
  col: number;
  name: string;
  /** Such as "H", or nothing while Google doesn't have it. */
  letters: string;
}

/** The columns with a heading in a tab. */
export function columnsToChoose(book: Book, part: AppPart, tab: string): Choosable[] {
  const there = part.sheet.headers[tab];
  if (!there) return [];
  const here = tab === book.google?.plan?.tab ? planHeadings(book, there).here : there;
  return here.flatMap((h, col) => (norm(h ?? '') ? [{ col, name: h.replace(/\s+/g, ' ').trim(), letters: col < there.length ? indexToCol(col) : '' }] : []));
}

/** What a row has to say to find this column. */
export function toColumn(book: Book, view: SettingsView, row: ConfigRow, tab: string, col: number): TabEntry[] {
  const there = view.part.sheet.headers[tab] ?? [];
  const { header, occurrence } = namedBy(tab === book.google?.plan?.tab ? planHeadings(book, there).here : there, col);
  return [
    ...(tab === row.tab ? [] : entryFor(view, row.row, 'tab', tab)),
    ...entryFor(view, row.row, 'header', header),
    ...entryFor(view, row.row, 'occurrence', occurrence),
  ];
}

/** The kinds of rows with a formula that goes by keys of columns. */
const WITH_FORMULA = ['source', 'category', 'bucket', 'target', 'csp'];
/** The settings that are such a formula, a key, or some keys. */
const FORMULA_SETTINGS = ['day_to_day', 'day_to_day_budget', 'plan_compare_spending', 'partner_food'];
const KEY_SETTINGS = ['month_field', 'actual_month_fields', 'csp_gross', 'tax_pay_field', 'tax_paye_field'];
/** Of these, the app only takes one with each key. */
const ONCE = ['setting', 'field'];

/** A formula with another key in the place of this one. */
const withKey = (formula: string, was: string, key: string) => formula.replace(new RegExp(`(?<![A-Za-z0-9_.:])${was.replace(/[.]/g, '\\.')}(?![A-Za-z0-9_.:])`, 'g'), key);
const splitUp = (text: string) => text.split(/[;,]/).map((t) => t.trim()).filter(Boolean);

function unknownKeys(view: SettingsView, r: ConfigRow, column: ConfigColumn, keys: string[], put = (key: string, by: string) => withKey(r[column], key, by)): Trouble[] {
  const { config } = view;
  return [...new Set(keys)].filter((k) => !config.fields[k]).map((k) => ({
    row: r.row, name: r.label || r.key,
    says: `There is no column with the key “${k}”, so it counts as nothing.`,
    fixes: nearest(k, Object.keys(config.fields)).map((by) => ({ says: by, entries: entryFor(view, r.row, column, put(k, by)) })),
  }));
}

function inFormula(view: SettingsView, r: ConfigRow, column: ConfigColumn): Trouble[] {
  try {
    return unknownKeys(view, r, column, formulaKeys(r[column]));
  } catch {
    return [{ row: r.row, name: r.label || r.key, says: 'The app can’t read this formula. It is made of keys and numbers, with + and - between them.' }];
  }
}

/** Why the app doesn't find a column, and what it could be. */
function noColumn(book: Book, view: SettingsView, r: ConfigRow): Trouble {
  const { part } = view;
  const [base, columns] = [{ row: r.row, name: r.label || r.key }, columnsToChoose(book, part, r.tab)];
  if (!part.sheet.headers[r.tab]) {
    const tabs = tabsFor(book);
    if (tabs.includes(r.tab)) return { ...base, says: `The row of ${r.tab} that should have the headings is empty. The setting header_row:${r.tab} says which row that is.` };
    return { ...base, says: `There is no tab called “${r.tab}”.`, fixes: nearest(r.tab, tabs).map((tab) => ({ says: tab, entries: entryFor(view, r.row, 'tab', tab) })) };
  }
  const same = columns.filter((c) => norm(c.name) === norm(r.header));
  if (same.length) return { ...base, says: `${r.tab} has ${same.length === 1 ? 'only one column' : `only ${same.length} columns`} called “${r.header}”, and this is number ${occurrenceIn(r.occurrence)}.`, fixes: same.slice(0, 3).map((c) => ({ says: `${c.name}${c.letters && `, ${c.letters}`}`, entries: toColumn(book, view, r, r.tab, c.col) })) };
  const near = nearest(r.header, columns.map((c) => c.name));
  return { ...base, says: `${r.tab} has no column called “${r.header}”.`, fixes: near.map((name) => ({ says: name, entries: toColumn(book, view, r, r.tab, columns.find((c) => c.name === name)!.col) })) };
}

/** Why the app doesn't find a list. */
function noList(book: Book, view: SettingsView, r: ConfigRow, d: DatasetDef): Trouble {
  const { config } = view;
  const base = { row: r.row, name: r.key };
  if (d.workbook && !config.settings[d.workbook]) return { ...base, says: `It is in another workbook, but there is no setting called “${d.workbook}” with its link.`, fixes: nearest(d.workbook, [...new Set(config.datasets.map((x) => x.workbook))].filter((w) => config.settings[w])).map((w) => ({ says: w, entries: entryFor(view, r.row, 'value', w) })) };
  const tabs = tabsFor(book, d.workbook);
  if (d.workbook && !tabs.length) return { ...base, says: 'The tool doesn’t have this workbook yet. Load a copy of it on the Google screen.', isNote: true };
  if (!tabs.includes(d.tab)) return { ...base, says: `There is no tab called “${d.tab}”${d.workbook ? ' in that workbook' : ''}.`, fixes: nearest(d.tab, tabs).map((tab) => ({ says: tab, entries: entryFor(view, r.row, 'tab', tab) })) };
  return { ...base, says: `There is nothing in ${d.range} of ${d.tab}.` };
}

/** What was taken out in the tool and is still in the sheet. */
function goneHere(book: Book, { part }: SettingsView, r: ConfigRow): boolean {
  const plan = book.google?.plan;
  const at = part.sheet.found[r.key];
  if (!plan || !at || r.tab !== plan.tab) return false;
  const col = (parseRange(at).c0 ?? -1) + 1;
  const key = Object.keys(plan.columns).find((k) => plan.columns[k] === col);
  return !!key && !!book.shape?.removed.some((c) => c.key === key);
}

/** Everything in the settings that the app can't use, or that may not be meant like that. From top to bottom. */
export function troublesIn(book: Book, view: SettingsView): Trouble[] {
  const { part, config, rows } = view;
  const missing = new Set(part.sheet.missing.map((m) => m.key));
  const fields = rowsByKey(rows, 'field');
  const lists = rowsByKey(rows, 'dataset');
  const byRow = new Map(rows.map((r) => [r.row, r]));
  const nameAt = (row: number) => byRow.get(row)?.label || byRow.get(row)?.key || '';
  const out: Trouble[] = config.problems.map((text) => {
    const [, row = '1', says = text] = text.match(new RegExp(`^${CONFIG_TAB} row (\\d+): (.*)$`, 's')) ?? [];
    const r = byRow.get(Number(row));
    const isUnknown = !!r && !KIND_HELP[r.type];
    return {
      row: Number(row), name: nameAt(Number(row)), says: isUnknown ? `The app has no rows of the type “${r.type}”.` : says[0].toUpperCase() + says.slice(1),
      ...(isUnknown ? { fixes: nearest(r.type, Object.keys(KIND_HELP)).map((k) => ({ says: k, entries: entryFor(view, r.row, 'type', k) })) } : {}),
    };
  });
  const last = new Map(rows.map((r) => [`${r.type} ${r.key}`, r.row]));
  const sets = new Map(config.datasets.map((d) => [d.key, d]));
  const parents = new Set(config.categories.map((c) => c.key));
  const workbooks = new Set(config.datasets.map((d) => d.workbook));
  for (const r of rows) {
    if (!r.key) continue;
    const base = { row: r.row, name: r.label || r.key };
    const again = last.get(`${r.type} ${r.key}`)!;
    if (again !== r.row && (ONCE.includes(r.type) || r.type === 'dataset')) {
      out.push({ ...base, says: r.type === 'dataset' ? `Row ${again} has the same list, and that one counts when it has something in it.` : `Row ${again} has the same key, and that one counts.`, isNote: true });
      continue;
    }
    if (r.type === 'field' && fields.get(r.key) === r && r.tab && r.header) {
      if (r.occurrence && Number(r.occurrence) !== occurrenceIn(r.occurrence)) out.push({ ...base, says: `Occurrence is a number, such as 1 or 2. With “${r.occurrence}” the app takes the first one.` });
      if (missing.has(r.key)) out.push(noColumn(book, view, r));
      else if (goneHere(book, view, r)) out.push({ ...base, says: 'You took this column out in the tool, so the app gets nothing for it. Once it is out of Google too, this row can go.', isNote: true });
      if (r.parent && !parents.has(r.parent) && !config.fields[r.parent]) out.push({ ...base, says: `There is no category with the key “${r.parent}”, which this is a part of.`, fixes: nearest(r.parent, [...parents]).map((p) => ({ says: p, entries: entryFor(view, r.row, 'parent', p) })) });
    } else if (r.type === 'dataset' && lists.get(r.key) === r && missing.has(r.key) && sets.has(r.key)) out.push(noList(book, view, r, sets.get(r.key)!));
    else if (WITH_FORMULA.includes(r.type)) out.push(...(r.formula ? inFormula(view, r, 'formula') : unknownKeys(view, r, 'formula', [r.key], (_, by) => by)));
    else if (r.type === 'balance') out.push(...unknownKeys(view, r, 'key', [r.key], (_, by) => by), ...(r.formula ? inFormula(view, r, 'formula') : []));
    else if (r.type === 'bankcat') out.push(...unknownKeys(view, r, 'key', [r.key], (_, by) => by));
    else if (r.type === 'banktable') out.push(...unknownKeys(view, r, 'formula', splitUp(r.formula).flatMap((p) => p.split('=')[1]?.trim() || [])));
    else if (r.type === 'setting') {
      if (FORMULA_SETTINGS.includes(r.key) && r.value) out.push(...inFormula(view, r, 'value'));
      else if (KEY_SETTINGS.includes(r.key)) out.push(...unknownKeys(view, r, 'value', splitUp(r.value)));
      else if (r.key.startsWith('header_row:')) {
        const [tab, tabs] = [r.key.slice('header_row:'.length), tabsFor(book)];
        if (!tabs.includes(tab)) out.push({ ...base, says: `There is no tab called “${tab}”.`, fixes: nearest(tab, tabs).map((t) => ({ says: t, entries: entryFor(view, r.row, 'key', `header_row:${t}`) })) });
      } else if (!workbooks.has(r.key) && !isKnownSetting(r.key)) out.push({ ...base, says: 'The app doesn’t know a setting with this name.', isNote: true, fixes: nearest(r.key, settingNames).map((k) => ({ says: k, entries: entryFor(view, r.row, 'key', k) })) });
    }
  }
  return out.map((t) => (t.fixes && !t.fixes.length ? { row: t.row, name: t.name, says: t.says, ...(t.isNote ? { isNote: t.isNote } : {}) } : t)).sort((a, b) => a.row - b.row);
}

/** What a row finds, for whoever wants to know whether it is the right one. */
export type Finds =
  | { is: 'column'; tab: string; name: string; /** Nothing while Google doesn't have it. */ letters: string; now?: number | string }
  | { is: 'list'; tab: string; range: string; rows: number; heads: string[] }
  | { is: 'sum'; parts: { sign: 1 | -1; name: string }[]; now?: number };

/** What a column has in the last month that is over. */
function newest(book: Book, part: AppPart, calc: Calc, key: string): number | string | undefined {
  const [plan, at] = [book.google?.plan, part.sheet.found[key]];
  const place = at === undefined ? undefined : parseRange(at);
  const row = plan?.rows[plan.over];
  if (!plan || !place || place.tab !== plan.tab || !row) return undefined;
  const v = calc.value(plan.tab, row, (place.c0 ?? 0) + 1);
  return typeof v === 'number' || typeof v === 'string' ? v : undefined;
}

export function findsIn(book: Book, view: SettingsView, row: number, calc: Calc): Finds | null {
  const { part, config, rows } = view;
  const r = rows.find((x) => x.row === row);
  if (!r) return null;
  if (r.type === 'field' || r.type === 'balance' || r.type === 'bankcat') {
    const at = part.sheet.found[r.key];
    if (!at) return null;
    const { tab, c0 = 0 } = parseRange(at);
    const its = columnsToChoose(book, part, tab).find((c) => c.col === c0);
    return { is: 'column', tab, name: its?.name ?? config.fields[r.key].header, letters: its?.letters ?? '', now: newest(book, part, calc, r.key) };
  }
  if (r.type === 'dataset') {
    const d = config.datasets.findLast((x) => x.key === r.key);
    const tab: Tab | undefined = d && (d.workbook ? workbookIn(book, d.workbook)?.tabs : book.tabs)?.find((t) => t.name === d.tab);
    if (!d || !tab) return null;
    const { c0 = 0, c1 = Infinity, r0 = 0, r1 = Infinity } = parseRange(`T!${d.range}`);
    const has = (line: Tab['cells'][number] | undefined) => !!line?.some((c, i) => i >= c0 && i <= c1 && (c?.f !== undefined || (c?.v !== undefined && c.v !== '')));
    const lines = tab.cells.slice(r0, Math.min(r1 + 1, tab.cells.length)).filter(has).length;
    // Those of another workbook only look within it, and headings are seldom formulas.
    const heads = textIn(tab, d.workbook ? { value: () => null } : calc, { r0, r1: r0, c0, c1 })[r0] ?? [];
    return lines ? { is: 'list', tab: d.tab, range: d.range, rows: Math.max(0, lines - 1), heads: heads.map((h) => h.replace(/\s+/g, ' ').trim()).filter(Boolean) } : null;
  }
  if (WITH_FORMULA.includes(r.type)) {
    try {
      const terms = parseFormula(r.formula || r.key);
      const values = terms.map((t) => (t.key ? newest(book, part, calc, t.key) : t.value));
      return {
        is: 'sum',
        parts: terms.map((t) => ({ sign: t.sign, name: t.key ? (config.fields[t.key]?.label ?? t.key) : String(t.value) })),
        ...(values.every((v) => typeof v === 'number') ? { now: terms.reduce((n, t, i) => n + t.sign * (values[i] as number), 0) } : {}),
      };
    } catch {
      return null;
    }
  }
  return null;
}

/** The columns that a row of this kind goes by, in the order of the sheet. */
export const columnsUsed = (kind: string) => CONFIG_COLUMNS.filter((c) => KIND_HELP[kind]?.fill[c]);
