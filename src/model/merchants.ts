/**
 * Bank statements → merchants.
 *
 * Each bank row whose category maps to a sheet column becomes a spending
 * transaction with a cleaned-up merchant name. Brand rules and place names
 * come from the AppConfig tab, so no real merchant or location is in the code.
 * Payments to and from people are never named.
 */
import type { AppConfig, BankTableDef, MerchantRule } from '../config/appConfig';
import { listSetting } from '../config/appConfig';
import type { Ledger } from '../data/ledger';
import { parseDateMonth } from '../data/ledger';
import { toNumber } from '../data/types';

export interface Txn {
  table: string;
  year: number;
  month: number;
  /** Field key of the sheet column the bank category maps to. */
  column: string;
  /** Category key (the column's Parent), or '' if the column has none. */
  category: string;
  merchant: string;
  /** Spending as a positive number; refunds are negative. */
  amount: number;
  /** One raw description, blank for payments to or from people. */
  description: string;
}

export const MASKED = {
  toPerson: 'Payment to a person or account',
  fromPerson: 'Money received from others',
  unclear: 'Unclear description',
} as const;

const BUSINESS = /\b(LTD|LIMITED|LLC|LLP|INC|CORP|CORPORATION|COMPANY|CO|GROUP|TRUST|SERVICES|COUNCIL|INSURANCE|ENERGY|BANK|PTY|PLC|GMBH|HOLDINGS|HOSPITAL|CLINIC|SCHOOL|UNIVERSITY|PHARMACY|STORE|SHOP)\b/i;
const PREFIXES = [/^card transaction of .*? issued by\s*/i, /^paypal\s*\*?\s*/i, /^pmt to\s*/i, /^bill payment to\s*/i];

/** "… 5.00 US DOLLAR at a Conversion Rate of 0.59 …" on foreign card payments. */
const FOREIGN = /\s+[\d.,]+\s+[A-Z][A-Z ]*?\s+at a conversion rate\b.*$/i;

const titleCase = (s: string) => s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());

export interface Cleaner {
  rules: MerchantRule[];
  /** Upper-case place names (one or more words) stripped from the end of descriptions. */
  places: string[][];
}

export function makeCleaner(cfg: AppConfig): Cleaner {
  const places = listSetting(cfg, 'merchant_places')
    .map((p) => p.toUpperCase().split(/\s+/).filter(Boolean))
    .filter((p) => p.length)
    .sort((a, b) => b.length - a.length);
  return { rules: cfg.merchants, places };
}

function brand(text: string, c: Cleaner): string | null {
  for (const r of c.rules) if (r.pattern.test(text)) return r.name;
  return null;
}

/** Turns a raw bank description into a merchant name. */
export function cleanMerchant(raw: string, c: Cleaner): string {
  let s = raw.trim().replace(FOREIGN, '');
  for (const p of PREFIXES) s = s.replace(p, '');
  const b = brand(s, c);
  if (b) return b;
  let words = s.toUpperCase().replace(/[*#]/g, ' ').split(/\s+/).filter((w) => w && !/\d/.test(w));
  for (let round = 0; round < 4 && words.length > 1; round++) {
    const hit = c.places.find((p) => p.length < words.length && p.every((w, i) => words[words.length - p.length + i] === w));
    if (!hit) break;
    words = words.slice(0, words.length - hit.length);
  }
  // A place glued to the last word: "MIRABELLAKESIDE" -> "MIRABEL".
  if (words.length) {
    const last = words[words.length - 1];
    const glued = c.places.find((p) => p.length === 1 && p[0].length >= 4 && last.length > p[0].length + 2 && last.endsWith(p[0]));
    if (glued) words[words.length - 1] = last.slice(0, last.length - glued[0].length);
  }
  const name = titleCase(words.slice(0, 3).join(' ').trim());
  return name || MASKED.unclear;
}

const isBusiness = (s: string, c: Cleaner) => BUSINESS.test(s) || brand(s, c) !== null;
const stripAccount = (s: string) => s.replace(/\b[A-Z]{0,4}\d[\d-]{5,}\S*/gi, ' ').replace(/\s+/g, ' ').trim();

/** Picks and cleans the merchant for one row, by the table's style. Returns [merchant, description]. */
export function merchantFor(style: string, get: (role: string) => string, c: Cleaner): [string, string] {
  const text = get('text');
  if (style === 'wise') {
    const m = get('merchant');
    if (m) return [cleanMerchant(m, c), text];
    const sent = text.match(/^sent money to\s+(.*)$/i);
    if (sent) return isBusiness(sent[1], c) ? [cleanMerchant(sent[1], c), text] : [MASKED.toPerson, ''];
    return [cleanMerchant(text, c), text];
  }
  if (style === 'account') {
    const type = get('type').toUpperCase().trim();
    const payee = get('payee');
    const memo = get('memo');
    if (type === 'BILLPAY') {
      const ref = stripAccount(memo.replace(/^bill payment to\s*/i, '')) || payee;
      return [ref ? cleanMerchant(ref, c) : MASKED.unclear, ''];
    }
    if (type === 'DEBIT' && payee.toUpperCase().trim() === 'DEBIT') {
      const m = stripAccount(memo);
      return [m ? cleanMerchant(m, c) : MASKED.unclear, m];
    }
    if (['TFR IN', 'D/C', 'CREDIT', 'INT'].includes(type)) {
      return isBusiness(payee, c) ? [cleanMerchant(payee, c), payee] : [MASKED.fromPerson, ''];
    }
    if (['A/P', 'TFR OUT'].includes(type)) {
      return isBusiness(payee, c) ? [cleanMerchant(payee, c), payee] : [MASKED.toPerson, ''];
    }
    const t = payee || memo;
    return [t ? cleanMerchant(t, c) : MASKED.unclear, t];
  }
  return [text ? cleanMerchant(text, c) : MASKED.unclear, text];
}

/** Reads every bank table into spending transactions. */
export function bankTransactions(ledger: Ledger): Txn[] {
  const cfg = ledger.data.config;
  const cleaner = makeCleaner(cfg);
  const colOf = new Map<string, string>();
  for (const bc of cfg.bankCategories) for (const n of bc.names) colOf.set(n, bc.column);
  const out: Txn[] = [];
  for (const t of cfg.bankTables) readTable(ledger, t, colOf, cleaner, out);
  return out;
}

function readTable(ledger: Ledger, t: BankTableDef, colOf: Map<string, string>, cleaner: Cleaner, out: Txn[]) {
  const cols = ledger.data.columns;
  const monthCol = cols[t.roles.month] ?? [];
  for (let row = 0; row < monthCol.length; row++) {
    const ym = parseDateMonth(monthCol[row] ?? '');
    if (!ym) continue;
    const cat = (cols[t.roles.category]?.[row] ?? '').trim().toLowerCase();
    const column = colOf.get(cat);
    if (!column) continue;
    const n = toNumber(cols[t.roles.amount]?.[row]);
    if (!Number.isFinite(n) || n === 0) continue;
    const get = (role: string) => (t.roles[role] ? (cols[t.roles[role]]?.[row] ?? '').trim() : '');
    const [merchant, description] = merchantFor(t.style, get, cleaner);
    out.push({
      table: t.key,
      ...ym,
      column,
      category: ledger.data.config.fields[column]?.parent ?? '',
      merchant,
      amount: t.spendPositive ? n : -n,
      description,
    });
  }
}

export interface MerchantRow {
  merchant: string;
  /** Field key of the column most of its spending sits in. */
  column: string;
  count: number;
  total: number;
  was: number;
  /** Totals for the windows before "was", most recent first. */
  earlier: number[];
  description: string;
}

/** Which transactions count as "now", "before" and, optionally, the windows before that. */
export interface TxnWindow {
  now(t: Txn): boolean;
  was(t: Txn): boolean;
  /** Older windows, most recent first. */
  earlier: ((t: Txn) => boolean)[];
}

/** One year against the same months of earlier years (months = 12 for whole years). */
export const yearWindow = (year: number, months = 12, back = 3): TxnWindow => {
  const inYear = (y: number) => (t: Txn) => t.year === y && t.month <= months;
  return { now: inYear(year), was: inYear(year - 1), earlier: Array.from({ length: Math.max(0, back - 1) }, (_, i) => inYear(year - 2 - i)) };
};

/** An inclusive range of month indexes (year * 12 + month - 1) against runs of the same length before it. */
export const rangeWindow = (from: number, to: number, back = 3): TxnWindow => {
  const len = to - from + 1;
  const idx = (t: Txn) => t.year * 12 + t.month - 1;
  const run = (k: number) => (t: Txn) => idx(t) >= from - k * len && idx(t) <= to - k * len;
  return { now: run(0), was: run(1), earlier: Array.from({ length: Math.max(0, back - 1) }, (_, i) => run(i + 2)) };
};

/** Merchants for a set of columns in a window, with the period before; merchants that stopped are kept. */
export function merchantTable(txns: Txn[], columns: Set<string>, win: TxnWindow): MerchantRow[] {
  const map = new Map<string, MerchantRow & { byCol: Map<string, number> }>();
  for (const t of txns) {
    if (!columns.has(t.column)) continue;
    const now = win.now(t);
    const was = !now && win.was(t);
    const old = now || was ? -1 : win.earlier.findIndex((f) => f(t));
    if (!now && !was && old < 0) continue;
    let r = map.get(t.merchant);
    if (!r) {
      r = { merchant: t.merchant, column: t.column, count: 0, total: 0, was: 0, earlier: win.earlier.map(() => 0), description: '', byCol: new Map() };
      map.set(t.merchant, r);
    }
    if (now) {
      r.total += t.amount;
      r.count += 1;
      r.byCol.set(t.column, (r.byCol.get(t.column) ?? 0) + t.amount);
      if (!r.description && t.description) r.description = t.description;
    } else if (was) {
      r.was += t.amount;
      if (!r.byCol.size) r.column = t.column;
    } else {
      r.earlier[old] += t.amount;
    }
  }
  return [...map.values()]
    .map(({ byCol, ...r }) => {
      if (byCol.size) r.column = [...byCol.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return r;
    })
    .filter((r) => Math.abs(r.total) >= 0.5 || Math.abs(r.was) >= 0.5 || r.earlier.some((v) => Math.abs(v) >= 0.5))
    .sort((a, b) => b.total - a.total);
}
