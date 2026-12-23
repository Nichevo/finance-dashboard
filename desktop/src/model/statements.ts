/**
 * Reads the statement files the banks give out: a card statement, a bank
 * account statement, and Wise's one-file-per-currency statements (also zipped).
 *
 * A row keeps the file's own columns as text, in the file's order. Nothing is
 * thrown away, so a row can always be pasted back into a spreadsheet exactly as
 * the bank wrote it. What the tool needs is worked out from them in `facts`.
 */
import { strFromU8, unzipSync } from 'fflate';
import { fromDmy, fromYmd } from './dates';
import { cents, parseDelimited, squash, toAmount } from './text';

export type Kind = 'card' | 'account' | 'wise';
export const KINDS: Kind[] = ['card', 'account', 'wise'];
/** What the tool calls them. */
export const TABLE_NAMES: Record<Kind, string> = { card: 'Visa', account: 'Main bank', wise: 'Wise' };

/** The banks' own column names, in the order the files and the spreadsheet have them. */
export const COLUMNS: Record<Kind, string[]> = {
  card: ['Date Processed', 'Date of Transaction', 'Unique Id', 'Tran Type', 'Reference', 'Description', 'Amount'],
  account: ['Date', 'Unique Id', 'Tran Type', 'Cheque Number', 'Payee', 'Memo', 'Amount'],
  wise: [
    'TransferWise ID', 'Date', 'Date Time', 'Amount', 'Currency', 'Description', 'Payment Reference', 'Running Balance',
    'Exchange From', 'Exchange To', 'Exchange Rate', 'Payer Name', 'Payee Name', 'Payee Account Number', 'Merchant',
    'Card Last Four Digits', 'Card Holder Full Name', 'Attachment', 'Note', 'Total fees', 'Exchange To Amount',
    'Transaction Type', 'Transaction Details Type',
  ],
};

/** Columns a Wise file must have. Older files lack some of the others. */
const WISE_NEEDED = ['TransferWise ID', 'Date', 'Amount', 'Currency', 'Description', 'Running Balance'];

export interface Balance {
  amount: number;
  /** ISO date. */
  asOf: string;
}

export interface Statement {
  kind: Kind;
  /** The file's name, for messages. */
  file: string;
  /** Last four digits of the card or account number, or the Wise currency. */
  account: string;
  /** The dates the file was asked for, when it says so. */
  from?: string;
  to?: string;
  /** The bank's own balance. Card files don't have one. */
  balance?: Balance;
  rows: string[][];
  /** Lines that couldn't be read, in words for the screen. */
  problems: string[];
}

const lastFour = (s: string) => s.replace(/[^0-9]/g, '').slice(-4);
const sameHeader = (row: string[], want: string[]) => want.every((name, i) => squash(row[i] ?? '').toLowerCase() === name.toLowerCase());

/** Which statement the text is, and its rows. Null when it isn't a statement the tool knows. */
export function readStatement(text: string, file = 'Pasted rows'): Statement | null {
  const firstLine = text.slice(0, 4000);
  const sep = (firstLine.match(/\t/g)?.length ?? 0) > 5 ? '\t' : ',';
  const lines = parseDelimited(text, sep);
  const wise = lines.findIndex((r) => WISE_NEEDED.every((n) => r.some((c) => squash(c).toLowerCase() === n.toLowerCase())));
  if (wise >= 0) return readWise(lines, wise, file);
  for (const kind of ['card', 'account'] as const) {
    const head = lines.findIndex((r) => sameHeader(r, COLUMNS[kind]));
    if (head >= 0) return readBank(lines, head, kind, file);
  }
  return null;
}

function readBank(lines: string[][], head: number, kind: 'card' | 'account', file: string): Statement {
  const out: Statement = { kind, file, account: '', rows: [], problems: [] };
  for (const r of lines.slice(0, head)) {
    const line = r.join(',').trim();
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^card number\s+([0-9Xx*-]+)/i)) || (m = line.match(/account\s+([0-9-]+)/i))) out.account = lastFour(m[1]);
    else if ((m = line.match(/^from date\s+(\d{8})/i))) out.from = fromYmd(m[1]) ?? undefined;
    else if ((m = line.match(/^to date\s+(\d{8})/i))) out.to = fromYmd(m[1]) ?? undefined;
    else if ((m = line.match(/^ledger balance\s*:\s*(\S+)\s+as of\s+(\d{8})/i))) {
      const amount = toAmount(m[1]);
      const asOf = fromYmd(m[2]);
      if (amount !== null && asOf) out.balance = { amount, asOf };
    }
  }
  const width = COLUMNS[kind].length;
  for (const [i, r] of lines.slice(head + 1).entries()) {
    if (r.every((c) => c.trim() === '')) continue;
    const row = Array.from({ length: width }, (_, c) => (r[c] ?? '').trim());
    if (!fromYmd(row[0]) || toAmount(row[width - 1]) === null) out.problems.push(`Line ${head + 2 + i} has no date or amount, so it was left out.`);
    else out.rows.push(row);
  }
  return out;
}

function readWise(lines: string[][], head: number, file: string): Statement {
  const names = lines[head].map((c) => squash(c).toLowerCase());
  const at = COLUMNS.wise.map((n) => names.indexOf(n.toLowerCase()));
  const out: Statement = { kind: 'wise', file, account: '', rows: [], problems: [] };
  const date = COLUMNS.wise.indexOf('Date');
  const amount = COLUMNS.wise.indexOf('Amount');
  for (const [i, r] of lines.slice(head + 1).entries()) {
    if (r.every((c) => c.trim() === '')) continue;
    const row = at.map((c) => (c < 0 ? '' : (r[c] ?? '').trim()));
    if (!fromDmy(row[date]) || toAmount(row[amount]) === null) out.problems.push(`Line ${head + 2 + i} has no date or amount, so it was left out.`);
    else out.rows.push(row);
  }
  out.account = out.rows[0]?.[COLUMNS.wise.indexOf('Currency')] ?? (file.match(/_([A-Z]{3})_[^/\\]*$/)?.[1] ?? '');
  const dates = out.rows.map((r) => fromDmy(r[date]) as string).sort();
  if (dates.length) {
    out.from = dates[0];
    out.to = dates[dates.length - 1];
  }
  return out;
}

/** Every statement inside a file: one for a .csv, one per currency for a Wise .zip. */
export function readFile(name: string, bytes: Uint8Array): Statement[] {
  if (!/\.zip$/i.test(name)) {
    const s = readStatement(strFromU8(bytes), name);
    return s ? [s] : [];
  }
  const inside = unzipSync(bytes, { filter: (f) => /\.csv$/i.test(f.name) && f.originalSize < 50_000_000 });
  return Object.keys(inside)
    .sort()
    .flatMap((n) => readStatement(strFromU8(inside[n]), `${name} / ${n}`) ?? []);
}

/** What the tool needs to know about a row, worked out from the file's own columns. */
export interface Facts {
  /** Tells two transactions apart. The same one in two files gets the same id. */
  id: string;
  /** ISO date that decides the month. */
  date: string;
  /** As the file has it: spending is positive on a card, negative on the others. */
  amount: number;
  currency: string;
  /** Who was paid, tidied for the screen. */
  who: string;
  /** Anything else worth showing, such as the memo. */
  note: string;
  /** The text that the same payee has every time, for matching. */
  match: string;
}

const W = Object.fromEntries(COLUMNS.wise.map((n, i) => [n, i])) as Record<string, number>;

/** A bank's number as text: a spreadsheet hands back 2026120101 as 2026120101 or 2026120101.0. */
const idText = (s: string) => s.trim().replace(/\.0+$/, '');

export function facts(kind: Kind, raw: string[]): Facts {
  if (kind === 'card') {
    const amount = toAmount(raw[6]) ?? 0;
    return {
      id: `card|${idText(raw[2])}|${cents(amount)}`,
      date: fromYmd(raw[0]) ?? '',
      amount,
      currency: 'NZD',
      who: squash(raw[5]),
      note: '',
      match: squash(raw[5]),
    };
  }
  if (kind === 'account') {
    const amount = toAmount(raw[6]) ?? 0;
    return {
      id: `account|${idText(raw[1])}|${cents(amount)}`,
      date: fromYmd(raw[0]) ?? '',
      amount,
      currency: 'NZD',
      who: squash(raw[4]) || squash(raw[5]) || squash(raw[2]),
      note: squash(raw[4]) ? squash(raw[5]) : '',
      match: squash(raw[4]),
    };
  }
  const amount = toAmount(raw[W.Amount]) ?? 0;
  const balance = toAmount(raw[W['Running Balance']]);
  const merchant = squash(raw[W.Merchant]);
  const text = squash(raw[W.Description]);
  return {
    id: `wise|${raw[W['TransferWise ID']].trim()}|${raw[W.Currency]}|${cents(amount)}|${balance === null ? '' : cents(balance)}`,
    date: fromDmy(raw[W.Date]) ?? '',
    amount,
    currency: raw[W.Currency],
    who: merchant || squash(raw[W['Payee Name']]) || text,
    note: merchant || squash(raw[W['Payee Name']]) ? text : squash(raw[W['Payment Reference']]),
    match: merchant || text,
  };
}
