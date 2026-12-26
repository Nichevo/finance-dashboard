/** What the list of what you bought asks about: a new thing, a job done for one, a month in the plan for it, and one that is gone. */
import { useId, useMemo, useState } from 'react';
import { costNow } from '../../../src/model/assetGroups';
import type { AssetRow } from '../../../src/model/extras';
import type { Book } from '../model/book';
import { addMonths, fromDmy, monthLabel, monthOf } from '../model/dates';
import type { Figures } from '../model/figures';
import { takeLeave } from '../model/lifespans';
import { costColumns, plannedAs, putInPlan } from '../model/planAhead';
import type { Tab } from '../model/tabs';
import { toAmount } from '../model/text';
import { addThing, PRICE_RISE, type Things } from '../model/things';
import { addJob, isLast, jobsFor, type Job, type NewJob, type ToSetUp, type Upkeep } from '../model/upkeep';
import { dollars, list, percent } from './format';
import { Dialog } from './parts';
import type { Session } from './session';
import { GoneDialog, PurchaseDialog } from './Things';
import { dayOf, namedThing } from './thingWords';

/**
 * What was clicked, and for which thing. `like` is the job that is due, and `setUp` is what it usually needs. Without a
 * thing, it can be any of them.
 */
export type Asked = { is: 'add'; thing?: AssetRow } | { is: 'gone' | 'plan'; thing: AssetRow } | { is: 'job'; thing?: AssetRow; like?: Job; setUp?: ToSetUp };

interface Props {
  asked: Asked;
  book: Book;
  tab: Tab;
  things: Things;
  upkeep: Upkeep | null;
  figures: Figures;
  session: Session;
  /** Goes to a row, and shows the whole list for that. */
  onShow: (row: number) => void;
  onClose: () => void;
}

export function ThingDialogs({ asked, book, tab, things, upkeep, figures, session, onShow, onClose }: Props) {
  const today = session.today();
  const { is, thing } = asked;
  if (is === 'add') {
    return (
      <PurchaseDialog
        things={things}
        tab={tab}
        from={thing}
        today={today}
        onClose={onClose}
        onAdd={(typed, name) => {
          const { book: next, row } = addThing(session.get().book, tab, things, typed, thing);
          session.plan(() => next, `adding ${name} to ${tab.name}`, `${name} is in row ${row} now.`);
          onClose();
          onShow(row);
        }}
      />
    );
  }
  if (is === 'gone') {
    return (
      <GoneDialog
        things={things}
        thing={thing}
        today={today}
        onClose={onClose}
        onGone={(day, why) => {
          session.plan((b) => takeLeave(b, tab, things, thing.row, day, why), `writing down that ${thing.item} is gone`, `${thing.item} is gone, and stays in the list.`);
          onClose();
        }}
      />
    );
  }
  if (is === 'job') {
    return (
      <UpkeepDialog
        first={thing}
        things={things}
        like={asked.like}
        setUp={asked.setUp}
        upkeep={upkeep}
        today={today}
        onClose={onClose}
        onAdd={(typed, its) => {
          const { book: next, row } = addJob(session.get().book, tab, things, upkeep, its, typed, isLast(asked.setUp?.last, typed.day) ? asked.setUp!.last : undefined);
          session.plan(() => next, `writing down upkeep for ${its.item}`, `${its.item} is in row ${row} of the upkeep.`);
          onClose();
        }}
      />
    );
  }
  return (
    <PlanItDialog
      thing={thing}
      things={things}
      book={book}
      figures={figures}
      today={today}
      onClose={onClose}
      onPlan={(how, label, toast) => {
        session.plan(how, label, toast);
        onClose();
      }}
    />
  );
}

const typedDay = (iso: string) => iso.split('-').reverse().map(Number).join('/');

interface UpkeepProps {
  /** Missing when someone still has to say which thing it is about. */
  first?: AssetRow;
  things: Things;
  like?: Job;
  setUp?: ToSetUp;
  upkeep: Upkeep | null;
  today: string;
  onAdd: (typed: NewJob, thing: AssetRow) => void;
  onClose: () => void;
}

/** How many of the jobs before this one it shows. */
const BEFORE = 5;

function UpkeepDialog({ first, things, like, setUp, upkeep, today, onAdd, onClose }: UpkeepProps) {
  const known = useId();
  const [thing, setThing] = useState(first);
  const all = useMemo(() => things.all.filter((r) => !r.gone).sort((a, b) => namedThing(a).localeCompare(namedThing(b))), [things]);
  const before = useMemo(() => (upkeep && thing ? jobsFor(upkeep, thing.row) : []), [upkeep, thing]);
  const text = (n: number | undefined) => (n && Number.isFinite(n) ? String(n) : '');
  const [typed, setTyped] = useState<NewJob>(() => {
    if (!setUp) return { what: like?.what ?? '', day: typedDay(today), cost: '', by: like?.by ?? '', every: text(like?.every) };
    const { what, every, last } = setUp;
    return { what, day: last && Number.isFinite(last.day) ? typedDay(new Date(last.day).toISOString().slice(0, 10)) : '', cost: text(last?.cost), by: last?.by ?? '', every: String(every) };
  });
  const [wrong, setWrong] = useState('');
  const set = (part: Partial<NewJob>) => (setTyped({ ...typed, ...part }), setWrong(''));
  const words = (of: (j: Job) => string) => [...new Set([...before, ...(upkeep?.jobs ?? [])].map(of).filter((t) => t && t.length < 60))];
  const last = before.find((j) => j.cost > 0 && (!typed.what || j.what === typed.what));
  /** One that was done before is known by its name, with how often it comes back. */
  const choose = (what: string) => {
    const had = before.find((j) => j.what === what);
    set(had ? { what, by: typed.by || had.by, every: typed.every || text(before.find((j) => j.what === what && j.every > 0)?.every) } : { what });
  };
  // A table that somebody made has only the columns that it was given.
  const has = (field: 'what' | 'by') => !upkeep || !!upkeep.columns[field];
  const add = () => {
    const [cost, every] = [typed.cost.trim() ? toAmount(typed.cost) : 0, typed.every.trim() ? toAmount(typed.every) : 1];
    if (typed.day.trim() && !fromDmy(typed.day.trim())) return setWrong('The date has to be a day, a month and a year, such as 24/12/2026.');
    if (cost === null || cost < 0) return setWrong('What it cost has to be an amount, such as 180.');
    if (every === null || every <= 0) return setWrong('How long until it is due again has to be a number of years, such as 1 or 0.5.');
    if (!typed.day.trim() && !typed.every.trim()) return setWrong('Type the day that it was done, or after how many years it is due.');
    onAdd({ ...typed, cost: cost ? String(cost) : '', every: typed.every.trim() ? String(every) : '' }, thing!);
  };
  return (
    <Dialog title={first ? `Upkeep: ${first.item}` : 'Write down upkeep'} onClose={onClose}>
      <form
        className="plan-form purchase"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div>
          {!first && (
            <label>
              For
              <select value={thing?.row ?? ''} required data-first onChange={(e) => setThing(all.find((r) => r.row === Number(e.target.value)))}>
                <option value="">Choose a thing</option>
                {all.map((r) => (
                  <option key={r.row} value={r.row}>
                    {namedThing(r)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {has('what') && (
            <label>
              {setUp ? 'What it needs' : 'What was done'}
              <input value={typed.what} list={`${known}-what`} placeholder="Such as Service" onChange={(e) => choose(e.target.value)} />
              <datalist id={`${known}-what`}>
                {words((j) => j.what).map((w) => (
                  <option key={w} value={w} />
                ))}
              </datalist>
            </label>
          )}
          <label>
            {setUp ? 'Last done on' : 'Done on'}
            <input value={typed.day} placeholder={setUp ? 'Empty when you don’t know' : 'Not done yet'} onChange={(e) => set({ day: e.target.value })} />
          </label>
          <label>
            Cost
            <input value={typed.cost} placeholder={last ? `${Math.round(last.cost)} the last time` : 'Such as 180'} onChange={(e) => set({ cost: e.target.value })} />
          </label>
          {has('by') && (
            <label>
              By
              <input value={typed.by} list={`${known}-by`} onChange={(e) => set({ by: e.target.value })} />
              <datalist id={`${known}-by`}>
                {words((j) => j.by).map((w) => (
                  <option key={w} value={w} />
                ))}
              </datalist>
            </label>
          )}
          <label>
            Due again after, in years
            <input value={typed.every} placeholder="Empty when it isn’t regular" onChange={(e) => set({ every: e.target.value })} />
          </label>
        </div>
        {before.length > 0 && (
          <ul className="jobs small muted">
            {before.slice(0, BEFORE).map((j) => (
              <li key={j.row}>
                <span>{Number.isFinite(j.day) ? dayOf(j.day) : 'No date'}</span>
                <span>{j.what}</span>
                <span className="amount">{j.cost > 0 ? dollars(j.cost) : '–'}</span>
              </li>
            ))}
          </ul>
        )}
        <p className="small muted">{upkeep ? 'It goes in the list under Upkeep.' : 'It goes in a new list, under Upkeep.'} {setUp ? 'You don’t need what was done before. Without a day it is due now, or later for something that is new.' : 'For a job that still has to be done, leave the day empty.'}</p>
        {wrong && (
          <p role="alert" className="bad">
            {wrong}
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">{setUp ? 'Set it up' : 'Write it down'}</button>
        </footer>
      </form>
    </Dialog>
  );
}

interface PlanItProps {
  thing: AssetRow;
  things: Things;
  book: Book;
  figures: Figures;
  today: string;
  onPlan: (how: (book: Book) => Book, label: string, toast: string) => void;
  onClose: () => void;
}

function PlanItDialog({ thing, things, book, figures, today, onPlan, onClose }: PlanItProps) {
  const columns = useMemo(() => costColumns(book, figures), [book, figures]);
  const months = useMemo(() => figures.months.filter((m) => m > figures.over), [figures]);
  const had = useMemo(() => plannedAs(book, figures, thing.item), [book, figures, thing.item]);
  const asset = things.inUse.find((a) => a.row === thing.row);
  const [now, cost] = [monthOf(today), costNow(thing)];
  // What is over already is for next month, and so is what you mean to buy.
  const ahead = asset && Number.isFinite(asset.age) ? Math.max(1, Math.round((asset.life - asset.age) * 12)) : 1;
  const due = addMonths(now, ahead);
  const until = months[months.length - 1] ?? '';
  const costIn = (m: string) => (Number.isFinite(cost) ? String(Math.round(cost * (1 + PRICE_RISE) ** ((months.indexOf(m) + 1) / 12))) : '');
  const [typed, setTyped] = useState(() => {
    const month = due > until ? until : due < months[0] ? months[0] : due;
    return { what: thing.brand && thing.brand !== thing.item && thing.planned ? `${thing.item} ${thing.brand}` : thing.item, month, amount: costIn(month), column: columns[0]?.key ?? '' };
  });
  const [isOwn, setOwn] = useState(false);
  const [wrong, setWrong] = useState('');
  const set = (part: Partial<typeof typed>) => (setTyped({ ...typed, ...part }), setWrong(''));
  const column = columns.find((c) => c.key === typed.column);
  const there = column ? (figures.at(typed.month, column.key) ?? 0) : 0;
  const said = column?.notes && book.words[typed.month]?.[column.notes];
  if (!column) {
    return (
      <Dialog title={`Plan ${thing.item}`} onClose={onClose}>
        <p>Your plan has no months ahead or no columns yet. It comes with a copy of your Google sheet, under Google.</p>
      </Dialog>
    );
  }
  const plan = () => {
    const amount = toAmount(typed.amount);
    if (!amount || amount < 0) return setWrong('What it costs has to be an amount, such as 1900.');
    const what = typed.what.trim() || thing.item;
    onPlan((b) => putInPlan(b, figures, column, typed.month, amount, what), `planning ${what} for ${monthLabel(typed.month)}`, `${what} is in your plan for ${monthLabel(typed.month)}, under ${column.name}.`);
  };
  return (
    <Dialog title={`Plan ${thing.item}`} onClose={onClose}>
      <form
        className="plan-form purchase"
        onSubmit={(e) => {
          e.preventDefault();
          plan();
        }}
      >
        {had.length > 0 && <p>Your plan has it already: {list(had.map((h) => `${h.cost ? `${dollars(h.cost)} in ` : ''}${monthLabel(h.month)}`))}. This adds another one.</p>}
        <div>
          <label>
            What it is
            <input value={typed.what} disabled={!column.notes} onChange={(e) => set({ what: e.target.value })} />
          </label>
          <label>
            Month
            <select value={typed.month} onChange={(e) => set({ month: e.target.value, ...(isOwn ? {} : { amount: costIn(e.target.value) }) })}>
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Cost
            <input value={typed.amount} placeholder="Such as 1900" onChange={(e) => (setOwn(true), set({ amount: e.target.value }))} />
          </label>
          <label>
            Column in Planning
            <select value={typed.column} onChange={(e) => set({ column: e.target.value })}>
              {columns.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                  {c.notes && ', with a note'}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="small muted">
          {asset && Number.isFinite(asset.age) && (due > until ? `The one that you have should last until ${monthLabel(due)}, and your plan goes to ${monthLabel(until)}. ` : ahead > 1 ? `The one that you have should last until ${monthLabel(due)}. ` : 'The one that you have is past the years that it usually lasts. ')}
          {Number.isFinite(cost) && !isOwn && `It costs ${dollars(cost)} now, and prices rise ${percent(PRICE_RISE)} a year. `}
          {there ? `${column.name} has ${dollars(there)} in ${monthLabel(typed.month)}${said ? ` for ${said}` : ''}, and this comes on top of that.` : `${column.name} has nothing in ${monthLabel(typed.month)} yet.`}
        </p>
        {wrong && (
          <p role="alert" className="bad">
            {wrong}
          </p>
        )}
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Put it in the plan</button>
        </footer>
      </form>
    </Dialog>
  );
}
