/** How figures and times look on the screen. */
import { spent, type Detail, type Txn } from '../model/book';
import { dayLabel } from '../model/dates';

const two = new Intl.NumberFormat('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const one = new Intl.NumberFormat('en-NZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const none = new Intl.NumberFormat('en-NZ', { maximumFractionDigits: 0 });

/** $1,234.50, with a real minus sign. Amounts that round to nothing are $0.00, never -$0.00. */
export function money(n: number): string {
  const s = two.format(Math.abs(n));
  return `${n < 0 && s !== '0.00' ? '−' : ''}$${s}`;
}

/** $1,235 */
export function dollars(n: number): string {
  const s = none.format(Math.abs(n));
  return `${n < 0 && s !== '0' ? '−' : ''}$${s}`;
}

/** $950, $1.2k, $34k or $1.2m, for the side of a graph. */
export function short(n: number): string {
  const a = Math.abs(n);
  // What rounds up to the next word gets that word: $1m, never $1000k.
  const [by, word] = a >= 999_500 ? [1e6, 'm'] : a >= 999.5 ? [1e3, 'k'] : [1, ''];
  if (!word) return dollars(n);
  const digits = a / by >= 9.95 ? 0 : 1;
  return `${n < 0 ? '−' : ''}$${(a / by).toFixed(digits).replace('.0', '')}${word}`;
}

/** 1,235 */
export function whole(n: number): string {
  const s = none.format(Math.abs(n));
  return `${n < 0 && s !== '0' ? '−' : ''}${s}`;
}

/** 51.6% */
export function percent(n: number): string {
  const s = one.format(Math.abs(n) * 100);
  return `${n < 0 && s !== '0.0' ? '−' : ''}${s}%`;
}

const byDigits = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((digits) => new Intl.NumberFormat('en-NZ', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
/** The way a column that says more about another one has it: 1,235 units, $0.2950 a unit, or 4.5%. */
export function inDigits(n: number, { sign, digits }: Pick<Detail, 'sign' | 'digits'>): string {
  const s = byDigits[digits].format(Math.abs(sign === '%' ? n * 100 : n));
  return `${n < 0 && /[1-9]/.test(s) ? '−' : ''}${sign === '$' ? '$' : ''}${s}${sign === '%' ? '%' : ''}`;
}

/** Two figures that aren't the same, with as many decimals as it takes to see that. */
export function apart(a: number, b: number, how: Pick<Detail, 'sign' | 'digits'>): [string, string] {
  const [x, y] = [inDigits(a, how), inDigits(b, how)];
  return x === y && byDigits[how.digits + 1] ? apart(a, b, { ...how, digits: how.digits + 1 }) : [x, y];
}

/** What a row did to your pocket: $74.50 out, or +$6,200.00 in. */
export function rowMoney(t: Txn): { text: string; in: boolean } {
  const out = spent(t);
  return out < 0 ? { text: `+${money(-out)}`, in: true } : { text: money(out), in: false };
}

/** The amount in its own currency, for rows that weren't in New Zealand dollars. */
export const foreign = (t: Txn) => (t.currency === 'NZD' ? '' : `${two.format(Math.abs(t.amount))} ${t.currency}`);

export const plural = (n: number, one: string, more = `${one}s`) => `${none.format(n)} ${n === 1 ? one : more}`;

/** "Food", "Food and Car" or "Food, Car and Fun" */
export const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? ''));

/** "2 to 31 Dec", "28 Nov to 3 Dec" or "5 Dec" */
export function dayRange(from: string, to: string): string {
  if (!from || from === to) return from ? dayLabel(from) : '';
  return from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))} to ${dayLabel(to)}` : `${dayLabel(from)} to ${dayLabel(to)}`;
}

const time = new Intl.DateTimeFormat('en-NZ', { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });

/** "10:42 am" */
export const clock = (ms: number) => time.format(ms);

/** "10:42 am" for earlier today, or "3 Dec 2026". */
export const clockOrDay = (ms: number, now = Date.now()) => (new Date(ms).toDateString() === new Date(now).toDateString() ? clock(ms) : day.format(ms));

/** "2 minutes ago", "10:42 am" for earlier today, or "3 Dec 2026". */
export function when(ms: number, now = Date.now()): string {
  const minutes = Math.round((now - ms) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  return clockOrDay(ms, now);
}
