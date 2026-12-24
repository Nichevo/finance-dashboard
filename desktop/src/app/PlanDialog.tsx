import { useState } from 'react';
import type { Book, PlanColumn } from '../model/book';
import { monthLabel } from '../model/dates';
import type { Figures } from '../model/figures';
import { mainOf, moneyIn } from '../model/planColumns';
import { lastUsed, type Hidden, type Why } from '../model/planHide';
import { countedIn, familyOf, keyAfter, keyFor, nameProblem, NO_GROUP, notesOf, placesFor, planWith, type Change } from '../model/shape';
import { list } from './format';
import { Dialog } from './parts';

/** What the dialog is about: a column of the plan, a category without one, or a new category. */
export interface Subject {
  key: string | null;
  name: string;
  /** Where a new one goes at first. */
  under?: string;
  after?: string;
  income?: boolean;
}

const NEW_GROUP = 'new';

/** What hiding a column, or showing it again, is called in Undo and in the message about it. */
export const hiding = (name: string, isShown: boolean): [label: string, toast: string] =>
  isShown ? [`showing ${name}`, `${name} is always in the table now.`] : [`hiding ${name}`, `Hid ${name}. Tick “Hidden columns” to see it again.`];

/** The totals that count it now and didn't before, or the other way round, in a sentence for each. */
export function countNews(before: PlanColumn[], after: PlanColumn[], key: string, was = key): string {
  const income = moneyIn(after).has(key);
  const had = new Map((before.some((c) => c.key === was) ? countedIn(before, was, income) : []).map((t) => [t.key, t.counts]));
  const said = (counts: boolean) => countedIn(after, key, income).filter((t) => had.has(t.key) && had.get(t.key) !== t.counts && t.counts === counts).map((t) => t.name);
  const [more, less] = [said(true), said(false)];
  const them = (names: string[], one: string, many: string) => (names.length ? ` ${list(names)} ${names.length > 1 ? many : one}` : '');
  return `${them(more, 'counts it now.', 'count it now.')}${them(less, 'doesn’t count it any more.', 'don’t count it any more.')}`;
}

/** Why a column is hidden, in a sentence. */
export function whyHidden(book: Book, f: Figures, key: string, why: Why): string {
  if (why === 'you') return 'You hid this one.';
  if (why === 'apart') return 'Your plan has no column for it, so no total counts it.';
  const last = lastUsed(book, f, key);
  return last ? `Nothing in it since ${monthLabel(last)}.` : 'Nothing in it yet.';
}

interface Props {
  book: Book;
  figures: Figures;
  hidden: Hidden;
  subject: Subject;
  /** `key` is what the column is known by after the changes. `isShown` is only given when it should be another way. */
  onDo: (changes: Change[], label: string, toast: string, key: string, isShown?: boolean) => void;
  onClose: () => void;
}

/** Adding a category or a group, and changing its name, its group, the totals that count it and whether it is in the table. */
export function PlanDialog({ book, figures, hidden, subject, onDo, onClose }: Props) {
  const { plan } = book;
  const main = mainOf(plan);
  const column = main.find((c) => c.key === subject.key);
  const incomes = moneyIn(plan);
  const isGroup = column?.holds === 'total' && !!placesFor(plan).some((p) => p.key === column.key);
  const isTotal = column?.holds === 'total' && !isGroup;
  const isWords = column?.holds === 'words';
  const income = column ? incomes.has(column.key) || column.income : subject.income;
  const own = column ? familyOf(plan, column.key) : new Set<string>();
  const places = placesFor(plan, column ? !!income : undefined).filter((p) => !p.key || !own.has(p.key));

  const placeId = (key: string, isIncome: boolean) => key || (isIncome ? 'income' : 'none');
  const first = placeId(column ? (column.under ?? '') : (subject.under ?? ''), !!income);
  const [name, setName] = useState(subject.name);
  const [place, setPlace] = useState(places.some((p) => placeId(p.key, p.income) === first) ? first : placeId(places[0].key, places[0].income));
  const [groupName, setGroupName] = useState('');
  const notes = column && notesOf(plan, column.key);
  const [withNotes, setWithNotes] = useState(!!notes);
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const why = column && hidden.get(column.key);
  const [isHidden, setHidden] = useState(!!why);
  const [tried, setTried] = useState(false);

  // ---- what saving does ----
  const chosen = places.find((p) => placeId(p.key, p.income) === place);
  const typed = name.trim();
  const isIncome = column ? !!income : (chosen?.income ?? false);
  const key = subject.key === null ? keyFor(plan, typed, 'category') : keyAfter(plan, subject.key, typed);
  const changes: Change[] = [];
  if (subject.key !== null && typed && typed !== subject.name) changes.push({ do: 'rename', key: subject.key, name: typed });
  let under = chosen?.key || undefined;
  if (place === NEW_GROUP) {
    const g = groupName.trim();
    under = keyFor(plan, g, 'group');
    // It goes next to the group that this one was in, and counts in the same totals.
    const like = column ? (column.under ?? column.key) : subject.under;
    let beside = main.find((c) => c.key === like);
    while (beside?.under) beside = main.find((c) => c.key === beside!.under);
    changes.push({ do: 'add', key: under, name: g, is: 'group', income: isIncome, after: (beside ?? main[main.length - 1]).key, ...(like ? { like } : {}) });
  }
  const last = main.filter((c) => c.under === under && c.holds !== 'words' && !own.has(c.key) && (under || (c.holds !== 'total' && c.income === isIncome))).at(-1)?.key;
  const after = !column && subject.after && (subject.under ?? '') === (under ?? '') ? subject.after : last;
  const at = { ...(under ? { under } : {}), ...(after ? { after } : {}) };
  if (!column) changes.push({ do: 'add', key, name: typed, is: 'category', income: isIncome, ...at });
  else if ((column.under ?? '') !== (under ?? '')) changes.push({ do: 'move', key, ...at });
  if (withNotes && !notes) changes.push({ do: 'add', key: keyFor(plan, `${typed} notes`, 'words'), name: `${typed} notes`, is: 'words', income: false, ...(under ? { under } : {}), after: key });
  if (!withNotes && notes) changes.push({ do: 'remove', key: notes.key });
  const draft = changes.reduce(planWith, plan);
  const counts = isTotal || isWords || !typed ? [] : countedIn(draft, key, isIncome);
  for (const t of counts) if (ticked[t.key] !== undefined && ticked[t.key] !== t.counts) changes.push({ do: 'count', key, in: t.key, counts: ticked[t.key] });
  const problem = nameProblem(book, name, subject.key ?? undefined);
  const groupProblem = place === NEW_GROUP ? nameProblem(book, groupName) : null;

  const save = () => {
    if (problem || groupProblem) return setTried(true);
    const isShown = column && isHidden !== !!why ? !isHidden : undefined;
    if (!changes.length && isShown !== undefined) onDo([], ...hiding(column!.name, isShown), column!.key, isShown);
    if (changes.length) {
      const done = changes.reduce(planWith, plan);
      const to = place === NEW_GROUP ? groupName.trim() : chosen?.key ? plan.find((c) => c.key === chosen.key)!.name : chosen?.income ? 'Income' : null;
      const moved = !column || (column.under ?? '') !== (under ?? '');
      const what = !column ? `Added ${typed}${to ? ` to ${to}` : ''}.` : moved ? `Moved ${typed} ${to ? `to ${to}` : 'out of its group'}.` : typed !== subject.name ? `${subject.name} is called ${typed} now.` : `Changed ${typed}.`;
      onDo(changes, !column ? `adding ${typed}` : moved ? `moving ${typed}` : typed !== subject.name ? `renaming ${subject.name}` : `changing ${typed}`, what + (column ? countNews(plan, done, key, column.key) : ''), key, isShown);
    }
    onClose();
  };
  const remove = () => {
    const isBrokenDown = plan.some((c) => c.detail && c.under === column!.key);
    onDo([{ do: 'remove', key: column!.key }], `removing ${column!.name}`, `Took ${column!.name} out of the plan${isBrokenDown ? ', and what is behind it out of Breakdowns' : ''}.`, column!.key);
    onClose();
  };
  const inSheet = column && book.google?.plan?.columns[column.key];

  return (
    <Dialog title={isTotal ? 'Total' : isGroup ? 'Group' : isWords ? 'Notes' : column ? 'Category' : 'New category'} onClose={onClose}>
      <form
        className="plan-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} aria-invalid={tried && !!problem} />
          {(tried || (typed && typed !== subject.name)) && problem && <small className="bad">{problem}</small>}
        </label>
        {!isTotal && !isWords && (
          <label>
            {isGroup ? 'Inside' : 'Group'}
            <select value={place} onChange={(e) => setPlace(e.target.value)}>
              {places.map((p) => (
                <option key={placeId(p.key, p.income)} value={placeId(p.key, p.income)}>
                  {isGroup && p.name === NO_GROUP ? 'Not in another group' : p.name}
                </option>
              ))}
              <option value={NEW_GROUP}>New group…</option>
            </select>
          </label>
        )}
        {place === NEW_GROUP && (
          <label>
            Name of the new group
            <input autoFocus value={groupName} onChange={(e) => setGroupName(e.target.value)} aria-invalid={tried && !!groupProblem} />
            {(tried || groupName) && groupProblem && <small className="bad">{groupProblem}</small>}
          </label>
        )}
        {counts.length > 0 && (
          <fieldset>
            <legend>Counts in</legend>
            {counts.map((t) => (
              <label key={t.key} className="tick">
                <input type="checkbox" checked={ticked[t.key] ?? t.counts} onChange={(e) => setTicked({ ...ticked, [t.key]: e.target.checked })} />
                {t.name}
              </label>
            ))}
          </fieldset>
        )}
        {!isTotal && !isWords && !isGroup && (
          <label className="tick">
            <input type="checkbox" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />
            A column for notes beside it
          </label>
        )}
        {column && (
          <label className="tick">
            <input type="checkbox" checked={isHidden} onChange={(e) => setHidden(e.target.checked)} />
            <span>
              Hide it in the table {why && <small className="muted">{whyHidden(book, figures, column.key, why)}</small>}
            </span>
          </label>
        )}
        {inSheet && <p className="small muted">This changes the plan here. Your Google sheet can stay the way it is.</p>}
        <footer>
          {column && !isTotal && (
            <button type="button" className="remove" onClick={remove} title={isGroup ? 'What is in it stays' : 'Its bank rows stay, but no total counts them'}>
              {isGroup ? 'Remove the group' : 'Remove from the plan'}
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">{column ? 'Save' : 'Add'}</button>
        </footer>
      </form>
    </Dialog>
  );
}
