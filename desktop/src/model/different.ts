/** What made a month different: its biggest payments, without what is there in every month. */
import { findBills } from './bills';
import { rowMonth, spent, type Book, type Txn } from './book';
import { addMonths } from './dates';
import { wholeId } from './split';
import { squash } from './text';

export interface Different {
  /** The biggest first. */
  rows: Txn[];
  /** What they come to together. */
  total: number;
}

/** Someone that you pay in this many of the six months before is there in every month. */
const OFTEN = 3;
const BACK = 6;
/** Unless it is this many times as much as the most of those months. */
const FAR_MORE = 2;
/** Less than this didn't make a month different. */
const LITTLE = 20;

/** The first two words, because numbers and branches change from one time to the next. */
const payeeOf = (t: Txn) => `${t.kind} ${squash(t.who.toUpperCase().replace(/[^A-Z& ]+/g, ' ')).split(' ').slice(0, 2).join(' ')}`;

/** The biggest payments of a month. `withUsual` has those that are there in every month as well. */
export function different(book: Book, month: string, withUsual = false, most = 5): Different {
  const from = addMonths(month, -BACK);
  const here: Txn[] = [];
  const before = new Map<string, { months: Set<string>; most: number }>();
  // Money between your own accounts has no category that counts.
  for (const r of book.rows) {
    const [m, n] = [rowMonth(r), spent(r)];
    if (n <= 0 || r.category === '' || m > month || m < from) continue;
    if (m === month) here.push(r);
    else {
      const its = before.get(payeeOf(r)) ?? { months: new Set(), most: 0 };
      its.months.add(m);
      its.most = Math.max(its.most, n);
      before.set(payeeOf(r), its);
    }
  }
  const bills = withUsual ? new Set<string>() : new Set(findBills(book).flatMap((f) => [...f.rows]));
  const isUsual = (r: Txn) => {
    const its = before.get(payeeOf(r));
    return bills.has(wholeId(r)) || (!!its && its.months.size >= OFTEN && spent(r) <= its.most * FAR_MORE);
  };
  const rows = here.filter((r) => spent(r) >= LITTLE && (withUsual || !isUsual(r))).sort((a, b) => spent(b) - spent(a)).slice(0, most);
  return { rows, total: rows.reduce((n, r) => n + spent(r), 0) };
}
