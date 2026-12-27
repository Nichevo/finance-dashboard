import { useMemo } from 'react';
import type { PhoneEntry } from '../../../src/data/entries';
import type { Book } from '../model/book';
import { monthLabel } from '../model/dates';
import { figuresOf } from '../model/figures';
import { offerOf, putIn, settle, type Offer } from '../model/fromPhone';
import { fullName } from '../model/planColumns';
import { toAmount } from '../model/text';
import { dollars, plural, when } from './format';
import type { Session } from './session';

const amountText = (v: number | string | null | undefined) => (v === null || v === undefined ? 'nothing' : typeof v === 'number' ? dollars(v) : v);

/** "Travel, March 2027: $250 more" */
function titleOf(book: Book, { entry, now }: Offer): string {
  const { is, month, key, name, amount, how, note } = entry;
  if (is === 'note') return note!;
  const c = is === 'plan' ? book.plan.find((x) => x.key === key) : undefined;
  const n = is === 'plan' ? toAmount(amount ?? '') : null;
  const typed = n !== null ? dollars(how === 'instead' ? n : Math.abs(n)) : amountText(is === 'worth' && now !== undefined ? now : amount);
  const what = is === 'worth' ? typed : how === 'instead' ? `${typed} in all` : `${typed} ${(n ?? 0) < 0 ? 'less' : 'more'}`;
  return `${c ? fullName(book.plan, c) : (book.holdings.find((h) => h.key === key)?.name ?? name)}, ${monthLabel(month!)}: ${what}`;
}

/** What putting it in changes. */
function changeOf({ entry, was, now, figure, why }: Offer): string {
  if (why) return why;
  if (entry.is === 'note') return '';
  if (entry.is === 'worth') return was === null ? 'Nothing is there yet.' : `${amountText(was)} is there now.`;
  return `${figure ? dollars(figure) : 'Nothing'} is planned now${typeof now === 'number' ? `, and ${dollars(now)} after this` : ''}.`;
}

/** What you typed on your phone. It goes in when you say so. */
export function FromPhone({ book, entries, session }: { book: Book; entries: PhoneEntry[]; session: Session }) {
  const today = session.today();
  const offers = useMemo(() => {
    const f = figuresOf(book);
    return entries.map((e) => offerOf(book, e, today, f));
  }, [book, entries, today]);
  if (!offers.length) return null;
  const good = offers.filter((o) => !o.why && o.entry.is !== 'note').map((o) => o.entry);
  const put = (some: PhoneEntry[]) => session.plan((b) => putIn(b, some, today), 'putting in what you typed on your phone', `Put in ${plural(some.length, 'entry', 'entries')} from your phone.`);
  const leave = (e: PhoneEntry) => session.plan((b) => settle(b, [e]), e.is === 'note' ? 'taking away a note from your phone' : 'leaving out an entry from your phone', e.is === 'note' ? 'Took the note away.' : 'Left it out.');
  return (
    <section className="card from-phone" aria-label="From your phone">
      <header>
        <h2>From your phone</h2>
        {good.length > 1 && (
          <button className="primary" onClick={() => put(good)}>
            Put all {good.length} in
          </button>
        )}
      </header>
      <ul>
        {offers.map((o) => (
          <li key={o.entry.id}>
            <span>
              {titleOf(book, o)}
              <small>
                {[changeOf(o), o.entry.is !== 'note' && o.entry.note ? `“${o.entry.note}”` : '', `Typed ${when(Date.parse(o.entry.at))}.`].filter(Boolean).join(' ')}
              </small>
            </span>
            {o.entry.is === 'note' ? (
              <button onClick={() => leave(o.entry)}>Done</button>
            ) : (
              <span className="choices">
                <button onClick={() => leave(o.entry)}>Leave out</button>
                {!o.why && (
                  <button className={good.length > 1 ? undefined : 'primary'} onClick={() => put([o.entry])}>
                    Put in
                  </button>
                )}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
