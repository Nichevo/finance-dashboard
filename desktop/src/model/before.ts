/** The plan as it was before what was changed here, to put the two side by side. */
import type { Book } from './book';
import { lastOver, withForecasts } from './figures';
import { putEntry } from './planEdit';
import { asBefore } from './tabEdit';

/** Without the changes that aren't in Google yet. Null when there are none that a plan for later can look at. */
export function beforeChanges(book: Book): Book | null {
  const over = lastOver(book);
  const tabs = book.tabs.map(asBefore);
  let before = tabs.some((t, i) => t !== book.tabs[i]) ? { ...book, tabs } : book;
  const columns = new Map(book.plan.map((c) => [c.key, c]));
  /** Some forecasts are worked out in the sheet, in a way of its own. What was typed over such a one can't be taken back. */
  const isOwn = (key: string) => Object.entries(book.forecast).some(([m, list]) => m > over && list[key] && book.entered[m]?.[key] === undefined);
  for (const [when, cells] of Object.entries(book.changed)) {
    for (const [key, { was, added }] of Object.entries(cells)) {
      const c = columns.get(key);
      if (!c || added || c.holds === 'words' || (when.length !== 4 && when <= over) || (was === null && isOwn(key))) continue;
      before = putEntry(before, c, when, over, was);
    }
  }
  return before === book ? null : withForecasts(before);
}
