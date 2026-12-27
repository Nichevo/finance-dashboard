/**
 * Bank rows from Akahu that no statement file has yet.
 *
 * They are only there to look at. None of them goes into the master file, a total, the app or Google: that stays the work of
 * the statement files. A row goes away here once a statement has it, so nothing is ever counted twice.
 */
import type { Book, Txn } from './book';
import { addDays } from './dates';
import { inOnePiece } from './split';
import { COLUMNS, KINDS, type Kind } from './statements';
import type { Matcher } from './suggest';
import { cents, squash } from './text';
import { nextNzd } from './wise';

/** An account that Akahu can see. The names are those of `desktop/bank-rows`, where all of this comes from. */
export interface AkahuAccount {
  id: string;
  bank: string;
  name: string;
  number: string;
  currency: string;
  /** Less than 0 is owed. */
  balance: number | null;
  /** When Akahu last asked the bank for them. */
  balance_at: string | null;
  rows_at: string | null;
  /** False when the bank doesn't let Akahu in any more. */
  works: boolean;
  /** You gave access at the bank itself, or Akahu signs in as you. */
  official: boolean | null;
}

/** Money that goes out is less than 0, also on a card. */
export interface AkahuRow {
  id: string;
  account: string;
  date: string;
  amount: number;
  what: string;
  shop: string;
  note: string;
}

/** What you chose about using it. */
export interface AkahuChoices {
  /** Which of the tool's tables an account belongs to, by Akahu's id. The others aren't used. */
  accounts: Record<string, Kind>;
  daily: boolean;
  /** Show the rows on Statements, and go by the balance on Bills. */
  rows: boolean;
  balance: boolean;
}

export interface Akahu {
  key: boolean;
  choices: AkahuChoices;
  accounts: AkahuAccount[];
  rows: AkahuRow[];
  /** When the rows were last got, in milliseconds. */
  at: number | null;
}

export const noAkahu = (): Akahu => ({ key: false, choices: { accounts: {}, daily: false, rows: true, balance: true }, accounts: [], rows: [], at: null });

/** What the program says. Null is one that was never used. */
export function readAkahu(text: string | null): Akahu {
  if (text === null) return noAkahu();
  const j = JSON.parse(text) as Partial<Akahu>;
  if (typeof j.key !== 'boolean' || !j.choices || !Array.isArray(j.accounts) || !Array.isArray(j.rows)) throw new Error('What came from Akahu can’t be read.');
  return { ...noAkahu(), ...j };
}

const inNz = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The day in New Zealand. Akahu writes the start of 5 January there as 11 o'clock on the 4th. */
export function dayOf(at: string): string {
  if (/^\d{4}-\d\d-\d\d$/.test(at)) return at;
  const t = Date.parse(at);
  return Number.isNaN(t) ? '' : inNz.format(t);
}

const lastFour = (s: string) => s.replace(/[^0-9]/g, '').slice(-4);

/** Which table an account seems to belong to: the one whose statements have the same last digits. Null when that can't be told. */
export function looksLike(a: AkahuAccount, book: Book): Kind | null {
  if (/\bwise\b/i.test(a.bank)) return 'wise';
  const four = lastFour(a.number);
  const has = four.length === 4 && [...book.statements].reverse().find((s) => s.kind !== 'wise' && lastFour(s.account) === four);
  return has ? has.kind : null;
}

/** A bank may put a row on another day than its statement does, for a card mostly. */
const DAYS_APART = 5;

/** The last day that the statements of a table reach. Wise has one for each currency. */
function reach(book: Book, kind: Kind, currency: string): string {
  const its = book.rows.filter((r) => r.kind === kind && r.currency === currency).map((r) => r.date);
  const files = kind === 'wise' ? [] : book.statements.filter((s) => s.kind === kind).map((s) => s.balance?.asOf ?? '');
  return [...its, ...files].reduce((a, b) => (b > a ? b : a), '');
}

const keyOf = (kind: Kind, currency: string, amount: number) => `${kind} ${currency} ${cents(amount)}`;
const apart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

function txnOf(r: AkahuRow, kind: Kind, currency: string, book: Book): Txn {
  const raw = COLUMNS[kind].map(() => '');
  if (kind === 'account') {
    raw[4] = r.what;
    raw[5] = r.note;
  }
  // A card's statement has what was spent as more than 0.
  const amount = kind === 'card' ? -r.amount : r.amount;
  const who = squash(r.what) || r.shop || 'No description';
  const t: Txn = { kind, raw, id: `akahu ${r.id}`, date: dayOf(r.date), amount, currency, who, note: r.note, match: squash(r.what) };
  return kind === 'wise' ? { ...t, nzd: nextNzd(book.rates, raw, amount, currency).nzd } : t;
}

/** The rows that no statement has yet, newest first. */
export function notInStatements(book: Book, akahu: Akahu): Txn[] {
  const accounts = new Map(akahu.accounts.map((a) => [a.id, a]));
  const all = akahu.rows.flatMap((r) => {
    const kind = akahu.choices.accounts[r.account];
    const t = kind && KINDS.includes(kind) ? txnOf(r, kind, accounts.get(r.account)?.currency ?? 'NZD', book) : null;
    return t?.date ? [t] : [];
  });
  const oldest = addDays(all.reduce((d, t) => (t.date < d ? t.date : d), '9999-01-01'), -DAYS_APART);
  const there = new Map<string, string[]>();
  for (const r of inOnePiece(book.rows)) {
    if (r.date < oldest) continue;
    const key = keyOf(r.kind, r.currency, r.amount);
    const had = there.get(key);
    if (had) had.push(r.date);
    else there.set(key, [r.date]);
  }
  const until = new Map<string, string>();
  const reaches = (t: Txn) => {
    const key = `${t.kind} ${t.currency}`;
    if (!until.has(key)) until.set(key, reach(book, t.kind, t.currency));
    return until.get(key)!;
  };
  return all
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    .filter((t) => {
      // Each row of a statement stands for one of these: two coffees at one price are two rows.
      const days = there.get(keyOf(t.kind, t.currency, t.amount)) ?? [];
      const near = days.map((d, i) => [apart(d, t.date), i]).filter(([n]) => n <= DAYS_APART).sort((a, b) => a[0] - b[0])[0];
      if (near) {
        days.splice(near[1], 1);
        return false;
      }
      // Further back the statement is right, whatever Akahu says.
      const last = reaches(t);
      return !last || t.date > addDays(last, -DAYS_APART);
    })
    .reverse();
}

/**
 * The same rows with the category that each of them probably has. Akahu has one text where the main bank's statement has a
 * payee and a memo, so it is tried as either, and then the shop that Akahu recognised. What is sure goes first.
 */
export function withGuesses(rows: Txn[], akahu: Akahu, matcher: Matcher): Txn[] {
  const shops = new Map(akahu.rows.map((r) => [`akahu ${r.id}`, r.shop]));
  return rows.map((t) => {
    const ways = [t];
    if (t.kind === 'account') ways.push({ ...t, match: '', note: '', raw: t.raw.map((c, i) => (i === 4 ? '' : i === 5 ? t.match : c)) });
    const shop = shops.get(t.id);
    if (shop) ways.push({ ...t, match: shop, who: shop });
    const all = ways.map((w) => matcher.suggest(w)).filter((s) => s.guesses.length);
    const guess = (all.find((s) => s.sure) ?? all[0])?.guesses[0];
    return guess === undefined ? t : { ...t, category: guess, by: 'tool' as const };
  });
}

/** The book as it would be with these rows, to add up a month. It is never saved. */
export const bookWith = (book: Book, rows: Txn[]): Book => ({ ...book, rows: [...book.rows, ...rows] });

/** What is in the main bank account, and on which day. Null when it isn't used, or more than one account is. */
export function balanceIn(akahu: Akahu): { date: string; amount: number } | null {
  if (!akahu.choices.balance) return null;
  const its = akahu.accounts.filter((a) => akahu.choices.accounts[a.id] === 'account');
  const [a] = its;
  const date = its.length === 1 && a.balance !== null && a.balance_at ? dayOf(a.balance_at) : '';
  return date ? { date, amount: a.balance! } : null;
}

