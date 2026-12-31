import { useMemo, useState } from 'react';
import type { PhoneEntry } from '../../../src/data/entries';
import type { Book } from '../model/book';
import { addMonths, dateLabel, dayLabel, monthLabel, monthOf } from '../model/dates';
import { sessionsIn, tablesBefore, tickSteps, type Session as Part, type Step, type StepId } from '../model/monthly';
import { TABLE_NAMES } from '../model/statements';
import type { Place } from './chosen';
import { list, plural } from './format';
import { FromPhone } from './FromPhone';
import type { Session, State } from './session';
import { NewNotes } from './GoogleApart';
import { countApart, leadsOf } from '../model/leads';
import { SummaryCard } from './Summary';

export type StepPlace = 'statements' | 'planning' | 'breakdowns' | 'holdings' | 'google';

/** How many figures were different in the copy of the sheet that was loaded last. */
export const differing = ({ check }: Pick<State, 'check'>) => check?.apart ? countApart(check.apart) : check?.comparison.months.reduce((n, m) => n + m.differences.filter((d) => !d.follows).length, 0) ?? 0;

interface Words {
  title: string;
  /** What there still is to do. */
  todo: string;
  to: StepPlace;
}

/** At most four names, and how many more there are. */
const some = (names: string[]) => (names.length > 5 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : list(names));

function wordsOf({ id, n = 0, names = [] }: Step, { about, from }: Part, book: Book, fresh: number): Words {
  const month = monthLabel(about);
  const isLed = leadsOf(book) === 'google';
  const compared: Words = { title: isLed ? 'Load a fresh copy of the sheet' : 'Compare with a fresh copy of the sheet', todo: n ? `${plural(n, 'thing is', 'things are')} different in Google.` : `The tool then compares every figure${isLed ? '' : ', and changes nothing here'}.`, to: 'google' };
  switch (id) {
    case 'statements': {
      const until = tablesBefore(book, about).map((t) => `${TABLE_NAMES[t.kind]} is up to ${dayLabel(t.newest)}`);
      return {
        title: `Add the statements of ${month}`,
        todo: fresh ? `${plural(fresh, 'new row')} found in your files. Add them on Statements.` : `Download them into your usual folders. ${until.length ? `${list(until)}.` : ''}`,
        to: 'statements',
      };
    }
    case 'categories':
      return { title: 'Give every row a category', todo: n ? `${plural(n, 'row needs', 'rows need')} one.` : 'Once the statements are in.', to: 'statements' };
    case 'balance':
      return { title: 'See that the balances match the bank', todo: n ? `Rows are missing, or in twice, in ${plural(n, 'place')}.` : 'Once the statements are in.', to: 'statements' };
    case 'bills':
      return { title: `Type in the bills of ${month}`, todo: `${some(names)} had figures the month before, and not yet for ${month}.`, to: 'breakdowns' };
    case 'plan':
      return { title: 'Look over the forecasts and the budget', todo: 'Change what will be different in the months ahead, then tick this.', to: 'planning' };
    case 'rows':
      return { title: 'Paste the rows and your changes into Google', todo: n ? `${plural(n, 'row or cell', 'rows and cells')} to copy.` : 'Once every row has a category.', to: 'google' };
    case 'totals':
      return { title: `Fill in ${month} in Google’s planning tab`, todo: 'The way you always do. The tool sees it in the next copy that you load.', to: 'google' };
    case 'compare':
      return compared;
    case 'prices':
      return { title: 'Get prices and exchange rates', todo: `Open MarketMonitor on this PC. ${some(names)} ${names.length === 1 ? 'has' : 'have'} no value yet.`, to: 'holdings' };
    case 'values':
      return { title: 'Type in what the rest is worth', todo: `${some(names)} ${names.length === 1 ? 'has' : 'have'} no value on ${dateLabel(from)} yet.`, to: 'holdings' };
    case 'look':
      return { title: 'Look over the gains and returns', todo: 'On Holdings, tick Gain and Return. Tick this when nothing looks odd.', to: 'holdings' };
    case 'worth':
      return { title: 'Paste your holdings into Google', todo: n ? `${plural(n, 'cell')} to copy.` : 'Once everything has a value.', to: 'google' };
    case 'compareWorth':
      return compared;
  }
}

const PLACES: Record<StepPlace, string> = { statements: 'Statements', planning: 'Planning', breakdowns: 'Breakdowns', holdings: 'Holdings', google: 'Google' };

function PartCard({ part, book, fresh, today, onTick, go }: { part: Part; book: Book; fresh: number; today: string; onTick: (ids: StepId[], isOn: boolean) => void; go: (to: StepPlace) => void }) {
  const left = part.steps.filter((s) => !s.done);
  const title = part.is === 'start' ? 'Statements and budget' : 'What everything is worth';
  const isAhead = part.from > today;
  return (
    <section className={isAhead ? 'card monthly ahead' : 'card monthly'} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <span className="muted">
          {isAhead ? `From ${dateLabel(part.from)}` : left.length ? `${part.steps.length - left.length} of ${part.steps.length} done` : 'All done'}
        </span>
      </header>
      <ol>
        {part.steps.map((s) => {
          const w = wordsOf(s, part, book, fresh);
          const isNext = !isAhead && s === left[0];
          return (
            <li key={s.id} className={s.done ? 'over' : isNext ? 'next' : undefined}>
              <label>
                <input type="checkbox" checked={!!s.done} disabled={s.done === 'tool'} title={s.done === 'tool' ? 'The tool can see that this is done' : undefined} onChange={(e) => onTick([s.id], e.target.checked)} />
                <span>
                  {w.title}
                  {!s.done && <small>{w.todo}</small>}
                </span>
              </label>
              {!s.done && (
                <button className={isNext ? 'primary' : undefined} onClick={() => go(w.to)}>
                  {PLACES[w.to]}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {!isAhead && left.length > 1 && (
        <button className="link small" onClick={() => onTick(left.map((s) => s.id), true)}>
          Tick the rest too
        </button>
      )}
    </section>
  );
}

/** Your two jobs of a month, step by step. What the tool can see for itself is ticked by itself. */
export function Monthly({ state, session, go, phone }: { state: State; session: Session; go: (to: StepPlace, at?: Place) => void; phone: PhoneEntry[] }) {
  const { book, news } = state;
  const today = session.today();
  const [month, setMonth] = useState(monthOf(today));
  const differ = differing(state);
  const parts = useMemo(() => sessionsIn(book, month, differ), [book, month, differ]);
  return (
    <div className="screen">
      <header className="screen-head">
        <div className="month-switch">
          <button className="plain" onClick={() => setMonth(addMonths(month, -1))} aria-label="Month before">
            ‹
          </button>
          <h1>{monthLabel(month)}</h1>
          <button className="plain" onClick={() => setMonth(addMonths(month, 1))} disabled={month > monthOf(today)} aria-label="Month after">
            ›
          </button>
        </div>
      </header>
      <FromPhone book={book} entries={phone} session={session} />
      <NewNotes state={state} session={session} />
      <SummaryCard book={book} month={addMonths(month, -1)} toPlanning={(at) => go('planning', at)} />
      <p className="muted">What there is to do this month. The tool ticks what it can see for itself, and you can tick the rest.</p>
      <div className="monthly-cards">
        {parts.map((p) => (
          <PartCard key={p.is} part={p} book={book} fresh={news?.fresh ?? 0} today={today} go={go} onTick={(ids, isOn) => session.plan((b) => tickSteps(b, month, ids, isOn), 'a tick in the list of the month')} />
        ))}
      </div>
    </div>
  );
}
