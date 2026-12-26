/**
 * The app's map of the spreadsheet, read from a settings tab in the sheet
 * itself (default name "AppConfig"). Keeping it in the sheet means:
 *  - no column letters, labels or names from the real sheet live in this repo;
 *  - when the sheet changes, you fix one row in the sheet, not the code.
 *
 * Columns are found by their header text (plus which occurrence, for repeated
 * headers), so inserting a column in the sheet does not break anything.
 *
 * Tab layout (header row 1):
 *   Type | Key | Label | Tab | Header | Occurrence | Parent | Group | Formula | Value | Notes
 *
 * See docs/appconfig.md for every row type.
 */
import type { Grid } from '../data/source';

export const CONFIG_TAB = 'AppConfig';
export const CONFIG_RANGE = `'${CONFIG_TAB}'!A1:K1000`;

export interface FieldDef {
  key: string;
  label: string;
  tab: string;
  header: string;
  occurrence: number;
  /** For detail columns: the category this column belongs to. */
  parent: string;
  /** For detail columns: needs/wants group code (nc, no, wc, wo, wp, wx). */
  group: string;
}

export interface CategoryDef {
  key: string;
  label: string;
  formula: string;
  /** Colour family: need, want or mixed. */
  group: string;
  /** "capped": never more than what is left of total spending after the other categories. */
  capped: boolean;
}

export interface SourceDef {
  key: string;
  label: string;
  formula: string;
}

export interface BucketDef {
  key: string;
  label: string;
  formula: string;
  group: string;
}

export interface BalanceDef {
  key: string;
  label: string;
  /** "debt" for loans (stored negative in the sheet), "locked" for money you cannot reach yet. */
  group: string;
  /** Optional field key holding the money added to this balance each month (for its return). */
  added: string;
}

/** One bank-statement table: which fields hold its month, amount, category and text. */
export interface BankTableDef {
  key: string;
  /** Role -> field key, e.g. { month: 'bank_month_card', amount: 'card_amount', category: ..., text: ... }. */
  roles: Record<string, string>;
  /** True when spending is a positive amount (card statements); false when it is negative (bank accounts). */
  spendPositive: boolean;
  /** How to pick the merchant text: "card" (text), "account" (type/payee/memo rules) or "wise" (merchant, else text). */
  style: string;
}

/** Bank category names that belong to one sheet column. */
export interface BankCategoryDef {
  /** Field key of the sheet column. */
  column: string;
  names: string[];
}

/** A merchant naming rule: the first rule whose pattern matches wins. */
export interface MerchantRule {
  name: string;
  pattern: RegExp;
}

/** A reminder of something to update in the sheet, shown on the Status screen. */
export interface TaskDef {
  key: string;
  label: string;
  /** monthly, quarterly or yearly. */
  every: 'monthly' | 'quarterly' | 'yearly';
  /** For yearly tasks: the month numbers (1-12) it is due in. Quarterly tasks are due in Jan, Apr, Jul and Oct. */
  months: number[];
  /** Day of the month it falls due (e.g. 21), or null for the old behaviour: due for last month's figures. */
  day: number | null;
  notes: string;
}

/** A block of cells read as a table (first row = column names), e.g. from the holdings workbook. */
export interface DatasetDef {
  key: string;
  tab: string;
  /** A1 range inside the tab, e.g. A2:AB80. */
  range: string;
  /** Setting that holds the other workbook's ID or link; blank = this sheet. */
  workbook: string;
}

/** A column of the investment series drawn as a yardstick. Group "yardstick" = named, not drawn by default. */
export interface BenchmarkDef {
  key: string;
  label: string;
  group: string;
}

/** One step from a starting index to an ending one, worked out on yearly growth, e.g. "nz_mix - no_nz". */
export interface GapStepDef {
  label: string;
  formula: string;
}

/**
 * A line of the conscious spending plan: a formula over fields in one section.
 * Pool says which spending total it comes out of (need or want), so whatever
 * isn't on a line still shows up (as Miscellaneous or guilt-free spending).
 * Blank pool = not part of total spending (investing, mortgage principal).
 */
export interface CspLineDef {
  key: string;
  label: string;
  /** fixed, invest, savings or guiltfree. */
  group: string;
  pool: '' | 'need' | 'want';
  formula: string;
}

/** A line on "This year against your targets": a formula over fields, read on the goals rows too. */
export interface TargetDef {
  key: string;
  label: string;
  formula: string;
  /** True for income and saving lines, where coming in under the target is the miss. */
  more: boolean;
}

export interface AppConfig {
  settings: Record<string, string>;
  fields: Record<string, FieldDef>;
  categories: CategoryDef[];
  sources: SourceDef[];
  buckets: BucketDef[];
  balances: BalanceDef[];
  bankTables: BankTableDef[];
  bankCategories: BankCategoryDef[];
  merchants: MerchantRule[];
  tasks: TaskDef[];
  datasets: DatasetDef[];
  benchmarks: BenchmarkDef[];
  gapSteps: GapStepDef[];
  targets: TargetDef[];
  csp: CspLineDef[];
  /** Rows the parser could not use, with the reason. */
  problems: string[];
}

/** Setting defaults; any of these can be overridden by a "setting" row. */
export const DEFAULT_SETTINGS: Record<string, string> = {
  month_field: 'month',
  years_marker: 'Year:',
  goals_marker: 'Goals/Budget:',
  currency: 'USD',
  locale: '',
  small_band: '5',
};

/** The columns of the tab, by their headings in small letters. */
export const CONFIG_COLUMNS = ['type', 'key', 'label', 'tab', 'header', 'occurrence', 'parent', 'group', 'formula', 'value', 'notes'] as const;

export function emptyConfig(): AppConfig {
  return { settings: { ...DEFAULT_SETTINGS }, fields: {}, categories: [], sources: [], buckets: [], balances: [], bankTables: [], bankCategories: [], merchants: [], tasks: [], datasets: [], benchmarks: [], gapSteps: [], targets: [], csp: [], problems: [] };
}

export function parseConfig(grid: Grid): AppConfig {
  const cfg = emptyConfig();
  if (grid.length === 0) {
    cfg.problems.push(`The "${CONFIG_TAB}" tab is missing or empty.`);
    return cfg;
  }
  const header = grid[0].map((h) => h.trim().toLowerCase());
  const at = Object.fromEntries(CONFIG_COLUMNS.map((c) => [c, header.indexOf(c)]));
  const cell = (row: string[], c: (typeof CONFIG_COLUMNS)[number]) => (at[c] >= 0 ? (row[at[c]] ?? '').trim() : '');

  grid.slice(1).forEach((row, i) => {
    const type = cell(row, 'type').toLowerCase();
    const key = cell(row, 'key');
    const where = `${CONFIG_TAB} row ${i + 2}`;
    if (!type || type.startsWith('#')) return;
    if (!key) {
      cfg.problems.push(`${where}: no Key.`);
      return;
    }
    const label = cell(row, 'label') || key;
    switch (type) {
      case 'setting':
        cfg.settings[key] = cell(row, 'value');
        break;
      case 'field': {
        const tab = cell(row, 'tab');
        const headerText = cell(row, 'header');
        if (!tab || !headerText) {
          cfg.problems.push(`${where}: field "${key}" needs a Tab and a Header.`);
          return;
        }
        const occ = Number(cell(row, 'occurrence') || '1');
        cfg.fields[key] = {
          key,
          label,
          tab,
          header: headerText,
          occurrence: Number.isInteger(occ) && occ > 0 ? occ : 1,
          parent: cell(row, 'parent'),
          group: cell(row, 'group').toLowerCase(),
        };
        break;
      }
      case 'category':
        cfg.categories.push({
          key,
          label,
          formula: cell(row, 'formula') || key,
          group: cell(row, 'group').toLowerCase() || 'mixed',
          capped: cell(row, 'value').toLowerCase() === 'capped',
        });
        break;
      case 'source':
        cfg.sources.push({ key, label, formula: cell(row, 'formula') || key });
        break;
      case 'bucket':
        cfg.buckets.push({ key, label, formula: cell(row, 'formula') || key, group: cell(row, 'group').toLowerCase() });
        break;
      case 'task': {
        const g = cell(row, 'group').toLowerCase();
        const every = g.startsWith('q') ? 'quarterly' : g.startsWith('y') || g.startsWith('a') ? 'yearly' : 'monthly';
        const { months, day } = taskWhen(cell(row, 'value'), every);
        if (every === 'yearly' && !months.length) {
          cfg.problems.push(`${where}: yearly task "${key}" needs the month it is due in Value (e.g. 4 or Apr).`);
          return;
        }
        cfg.tasks.push({ key, label: label || key, every, months, day, notes: cell(row, 'notes') });
        break;
      }
      case 'dataset':
        if (!cell(row, 'tab') || !/^[A-Z]+\d*:[A-Z]+\d*$/i.test(cell(row, 'header'))) {
          cfg.problems.push(`${where}: dataset "${key}" needs a Tab and a range like A2:AB80 in Header.`);
          return;
        }
        cfg.datasets.push({ key, tab: cell(row, 'tab'), range: cell(row, 'header').toUpperCase(), workbook: cell(row, 'value') });
        break;
      case 'benchmark':
        cfg.benchmarks.push({ key, label: label || key, group: cell(row, 'group').toLowerCase() });
        break;
      case 'gapstep':
        if (!cell(row, 'formula')) {
          cfg.problems.push(`${where}: gap step "${key}" needs a Formula.`);
          return;
        }
        cfg.gapSteps.push({ label: label || key, formula: cell(row, 'formula') });
        break;
      case 'target':
        cfg.targets.push({ key, label, formula: cell(row, 'formula') || key, more: /^(more|income|save|saving)/.test(cell(row, 'group').toLowerCase()) });
        break;
      case 'csp': {
        const pool = cell(row, 'parent').toLowerCase();
        cfg.csp.push({
          key,
          label: label || key,
          group: cell(row, 'group').toLowerCase().replace(/[\s-]+/g, ''),
          pool: pool.startsWith('n') ? 'need' : pool.startsWith('w') ? 'want' : '',
          formula: cell(row, 'formula') || key,
        });
        break;
      }
      case 'balance':
        cfg.balances.push({ key, label, group: cell(row, 'group').toLowerCase(), added: cell(row, 'formula') });
        break;
      case 'banktable': {
        const roles: Record<string, string> = {};
        for (const part of cell(row, 'formula').split(/[;,]/)) {
          const [r, f] = part.split('=').map((x) => x.trim());
          if (r && f) roles[r.toLowerCase()] = f;
        }
        if (!roles.month || !roles.amount || !roles.category) {
          cfg.problems.push(`${where}: bank table "${key}" needs month=, amount= and category= in Formula.`);
          return;
        }
        cfg.bankTables.push({
          key,
          roles,
          spendPositive: !/neg/i.test(cell(row, 'value')),
          style: cell(row, 'group').toLowerCase() || 'card',
        });
        break;
      }
      case 'bankcat':
        cfg.bankCategories.push({
          column: key,
          names: cell(row, 'value').split(',').map((n) => n.trim().toLowerCase()).filter(Boolean),
        });
        break;
      case 'merchant': {
        const src = cell(row, 'value');
        try {
          cfg.merchants.push({ name: key, pattern: new RegExp(src || key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') });
        } catch {
          cfg.problems.push(`${where}: merchant pattern for "${key}" isn't a valid pattern.`);
        }
        break;
      }
      default:
        cfg.problems.push(`${where}: unknown Type "${type}".`);
    }
  });
  return cfg;
}

/** The header row of a tab (1-based), from a "header_row:<Tab>" setting; default 1. */
export function headerRow(cfg: AppConfig, tab: string): number {
  const n = Number(cfg.settings[`header_row:${tab}`] ?? '1');
  return Number.isInteger(n) && n > 0 ? n : 1;
}

export function listSetting(cfg: AppConfig, key: string): string[] {
  return (cfg.settings[key] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * A task's Value: the month(s) for yearly tasks and an optional day of the month,
 * e.g. `21` (monthly), `21st`, `day 1`, `Apr 21st`, `4, 10 day 15`.
 * For monthly and quarterly tasks a bare number is the day.
 */
export function taskWhen(value: string, every: TaskDef['every']): { months: number[]; day: number | null } {
  let day: number | null = null;
  const rest = value.replace(/\bday\s*(\d{1,2})\b|\b(\d{1,2})(?:st|nd|rd|th)\b/gi, (_, a, b) => {
    day = Number(a ?? b);
    return ' ';
  });
  const tokens = rest.split(/[,\s]+/).filter(Boolean);
  if (every !== 'yearly' && day == null) {
    const bare = tokens.find((s) => /^\d{1,2}$/.test(s));
    if (bare) day = Number(bare);
  }
  const months = every === 'yearly' ? tokens.map(monthNumber).filter((m): m is number => m != null) : [];
  const d = day as number | null;
  return { months, day: d != null && d >= 1 && d <= 31 ? d : null };
}

const MONTH_ABBR = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function monthNumber(t: string): number | null {
  const s = t.trim().toLowerCase();
  if (!s) return null;
  if (/^\d{1,2}$/.test(s)) return Number(s) >= 1 && Number(s) <= 12 ? Number(s) : null;
  const i = MONTH_ABBR.indexOf(s.slice(0, 3));
  return i >= 0 ? i + 1 : null;
}
