/**
 * Splitting a payment over more than one category.
 *
 * Each part is a bank row of its own, with everything that the bank wrote except for its amount, so that every total, the
 * app and the Google sheet count the parts like other rows. The bank's number of the payment says which part it is, and what
 * the payment was: "2026120101 (1/2 of 120.00)". So a part can always be told from another payment, also when it comes
 * back from the sheet, and any part is enough to know the payment that it was.
 */
import { makeTxn, type Book, type Txn } from './book';
import { withForecasts } from './figures';
import { COLUMNS, facts, type Kind } from './statements';
import { cents } from './text';

const ID: Record<Kind, number> = { card: COLUMNS.card.indexOf('Unique Id'), account: COLUMNS.account.indexOf('Unique Id'), wise: COLUMNS.wise.indexOf('TransferWise ID') };
const AMOUNT: Record<Kind, number> = { card: COLUMNS.card.indexOf('Amount'), account: COLUMNS.account.indexOf('Amount'), wise: COLUMNS.wise.indexOf('Amount') };
const PART = /^(.*?) ?\((\d+)\/(\d+) of ([^()]+)\)$/;

export const isPart = (t: Txn) => PART.test(t.raw[ID[t.kind]].trim());

/** The payment as the bank has it, from the columns of any of its parts. The columns of another row stay as they are. */
export function wholeRaw(kind: Kind, raw: string[]): string[] {
  const m = raw[ID[kind]].trim().match(PART);
  if (!m) return raw;
  const out = [...raw];
  out[ID[kind]] = m[1];
  out[AMOUNT[kind]] = m[4];
  return out;
}

/** The id of the payment that a row is, or is a part of. */
export const wholeId = (t: Txn) => (isPart(t) ? facts(t.kind, wholeRaw(t.kind, t.raw)).id : t.id);

/** The rows with every payment in one piece, to hold them against what the bank says. */
export function inOnePiece(rows: Txn[]): Txn[] {
  const seen = new Set<string>();
  return rows.flatMap((r) => {
    if (!isPart(r)) return [r];
    const whole = makeTxn(r.kind, wholeRaw(r.kind, r.raw));
    if (seen.has(whole.id)) return [];
    seen.add(whole.id);
    return [whole];
  });
}

/** Every row of the payment that this one is, or is a part of. */
export function partsOf(book: Book, id: string): Txn[] {
  const row = book.rows.find((r) => r.id === id);
  if (!row) return [];
  if (!isPart(row)) return [row];
  const whole = wholeId(row);
  return book.rows.filter((r) => r.kind === row.kind && isPart(r) && wholeId(r) === whole);
}

/** What the payment came to, in its own currency and without a minus. */
export const wholeAmount = (t: Txn) => Math.abs(facts(t.kind, wholeRaw(t.kind, t.raw)).amount);

export interface Part {
  category: string;
  /** In the payment's own currency, without a minus. */
  amount: number;
}

/**
 * Puts these parts in the place of a payment, or of the parts that it had. One part puts it back in one piece. Gives the
 * same book back when they don't add up to the payment, or when it is in the Google sheet already.
 */
export function split(book: Book, id: string, parts: Part[]): Book {
  const had = partsOf(book, id);
  const [first] = had;
  if (!first || !parts.length || had.some((r) => r.sheetRow)) return book;
  const raw = wholeRaw(first.kind, first.raw);
  const whole = facts(first.kind, raw).amount;
  if (parts.some((p) => cents(p.amount) <= 0) || parts.reduce((n, p) => n + cents(p.amount), 0) !== Math.abs(cents(whole))) return book;
  const nzd = had.reduce((n, r) => n + (r.nzd ?? 0), 0);
  const { month, file } = first;
  const rows = parts.map(({ category, amount }, i) => {
    const its = [...raw];
    if (parts.length > 1) {
      its[ID[first.kind]] = `${raw[ID[first.kind]].trim()} (${i + 1}/${parts.length} of ${raw[AMOUNT[first.kind]].trim()})`.trim();
      its[AMOUNT[first.kind]] = (Math.sign(whole) * amount).toFixed(2);
    }
    return makeTxn(first.kind, its, { category, by: 'you', ...(month && { month }), ...(file && { file }), ...(first.nzd !== undefined && { nzd: parts.length > 1 ? (nzd * amount) / Math.abs(whole) : nzd }) });
  });
  const mine = new Set(had);
  return withForecasts({ ...book, rows: book.rows.flatMap((r) => (r === first ? rows : mine.has(r) ? [] : [r])) });
}
