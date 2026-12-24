import { useMemo, useState } from 'react';
import type { Book, PlanColumn } from '../model/book';
import { monthLabel } from '../model/dates';
import { addHolding, changeHolding, enterWorth, GROWTH, holdingNameProblem, isInSheet, readGrowth, removeHolding, withHoldingShown, writeGrowth, type Setup } from '../model/holdingEdit';
import { VALUE_DAY, worthsOf, type Holding, type Worths } from '../model/holdings';
import { moneyIn } from '../model/planColumns';
import type { Hidden, Why } from '../model/planHide';
import { toAmount } from '../model/text';
import { isRateName } from '../model/worthEntry';
import { Dialog } from './parts';

const KINDS: Record<Holding['is'], { name: string; hint: string }> = {
  investment: { name: 'An investment', hint: 'It counts in your wealth, and has a return.' },
  loan: { name: 'A loan or a card', hint: 'It counts in your wealth. What you owe has a minus in front.' },
  account: { name: 'An account', hint: 'It counts in your wealth. No return is worked out for it.' },
  apart: { name: 'Something that isn’t counted', hint: 'Such as a child’s savings. It stands apart, on the right.' },
  rate: { name: 'An exchange rate', hint: 'What one New Zealand dollar buys. With one called USD, 849/USD is what 849 US dollars are worth.' },
};

/** Why it is hidden, in a sentence. */
export function whyAway(w: Worths, key: string, why: Why): string {
  if (why === 'you') return 'You hid this one.';
  const last = w.months.findLast((m) => m <= w.last && Math.abs(w.at(m, key) ?? 0) >= 0.005);
  return last ? `Nothing in it since ${monthLabel(last)}.` : 'Nothing in it yet.';
}

/** What hiding it, or showing it again, is called in Undo and in the message about it. */
export const hidingIt = (name: string, isShown: boolean): [label: string, toast: string] =>
  isShown ? [`showing ${name}`, `${name} is always in the table now.`] : [`hiding ${name}`, `Hid ${name}. It still counts. Tick “Hidden columns” to see it again.`];

/** The plan's columns that money can go through, by their group. */
function ColumnOptions({ plan }: { plan: PlanColumn[] }) {
  const groups = useMemo(() => {
    const [byKey, incomes] = [new Map(plan.map((c) => [c.key, c])), moneyIn(plan)];
    const all = new Map<string, PlanColumn[]>();
    for (const c of plan) {
      if (c.holds === 'total' || c.holds === 'words') continue;
      let head: PlanColumn | undefined = c;
      while (head?.under) head = byKey.get(head.under);
      const name = head && head !== c ? head.name : incomes.has(c.key) ? 'Income' : 'Other';
      all.set(name, [...(all.get(name) ?? []), c]);
    }
    return [...all];
  }, [plan]);
  return groups.map(([name, columns]) => (
    <optgroup key={name} label={name}>
      {columns.map((c) => (
        <option key={c.key} value={c.key}>
          {c.name}
        </option>
      ))}
    </optgroup>
  ));
}

/** Only what says something, in one order, so that two of them can be compared. */
const tidy = ({ name, is, under, paid, later, plus, interest }: Setup): Setup => ({
  name: name.trim(),
  is,
  ...((is === 'apart' || is === 'rate') && under?.trim() ? { under: under.trim() } : {}),
  ...(is !== 'rate' && paid?.some(Boolean) ? { paid: [...new Set(paid.filter(Boolean))], ...(later ? { later } : {}) } : {}),
  ...(is !== 'rate' && plus ? { plus } : {}),
  ...(is === 'loan' && interest ? { interest } : {}),
});

interface Props {
  book: Book;
  w: Worths;
  hidden: Hidden;
  /** Null for a new one. */
  holding: Holding | null;
  today: string;
  /** `key` is the one to go to afterwards. */
  onDo: (how: (b: Book) => Book, label: string, toast: string, key?: string) => void;
  onClose: () => void;
}

/** Adding something you own or owe, and changing what it is and what goes into it. */
export function HoldingDialog({ book, w, hidden, holding, today, onDo, onClose }: Props) {
  const [setup, setSetup] = useState<Setup>(() => holding ?? { name: '', is: 'investment' });
  const change = (part: Partial<Setup>) => setSetup({ ...setup, ...part });
  const [plus, setPlus] = useState(holding?.plus ? String(holding.plus) : '');
  const [growth, setGrowth] = useState(writeGrowth(holding?.rate ?? null));
  const why = holding && hidden.get(holding.key);
  const [isHidden, setHidden] = useState(!!why);
  const [tried, setTried] = useState(false);

  const { is, paid = [] } = setup;
  const isLoan = is === 'loan';
  const canGrow = !isLoan && is !== 'rate';
  const next = tidy({ ...setup, plus: toAmount(plus) ?? undefined });
  const rate = canGrow ? readGrowth(growth) : null;
  const nameProblem = holdingNameProblem(book, setup.name, holding?.key) ?? (is === 'rate' && !isRateName(setup.name) ? 'Use the three letters of the currency, such as USD.' : null);
  const plusProblem = plus.trim() && toAmount(plus) === null ? 'Type an amount, such as 120.' : null;
  const growthProblem = rate === undefined ? 'Type a percentage, such as 5%.' : null;

  const save = () => {
    if (nameProblem || plusProblem || growthProblem) return setTried(true);
    const isNew = JSON.stringify(next) !== JSON.stringify(holding && tidy(holding));
    const grows = (rate ?? null) !== (holding?.rate ?? null);
    const isShown = isHidden === !!why ? undefined : !isHidden;
    const key = holding?.key ?? addHolding(book, next).key;
    const how = (b: Book) => {
      let all = !holding ? addHolding(b, next).book : isNew ? changeHolding(b, key, next) : b;
      if (grows) all = enterWorth(all, [{ when: GROWTH, key, entry: rate ?? null }], today);
      return isShown === undefined ? all : withHoldingShown(all, worthsOf(all), key, isShown);
    };
    if (!isNew && !grows && isShown !== undefined) onDo(how, ...hidingIt(next.name, isShown));
    else if (isNew || grows) {
      const was = holding?.name;
      onDo(how, !was ? `adding ${next.name}` : was !== next.name ? `renaming ${was}` : `changing ${was}`, !was ? `Added ${next.name}.` : was !== next.name ? `${was} is called ${next.name} now.` : `Changed ${was}.`, isHidden ? undefined : key);
    }
    onClose();
  };
  const remove = () => {
    onDo((b) => removeHolding(b, holding!.key), `removing ${holding!.name}`, `Removed ${holding!.name}, with its values.`);
    onClose();
  };

  return (
    <Dialog title={holding ? holding.name : 'Something you own or owe'} onClose={onClose}>
      <form
        className="plan-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Name
          <input value={setup.name} onChange={(e) => change({ name: e.target.value })} onFocus={(e) => e.target.select()} aria-invalid={tried && !!nameProblem} />
          {(tried || (setup.name && setup.name !== holding?.name)) && nameProblem && <small className="bad">{nameProblem}</small>}
        </label>
        <label>
          What it is
          <select value={is} onChange={(e) => change({ is: e.target.value as Holding['is'] })}>
            {Object.entries(KINDS).map(([k, { name }]) => (
              <option key={k} value={k}>
                {name}
              </option>
            ))}
          </select>
          <small>{KINDS[is].hint}</small>
        </label>
        {is !== 'rate' && (
          <fieldset className="lines">
            <legend>{isLoan ? 'What pays it off' : 'What goes into it'}</legend>
            {paid.map((key, i) => (
              <span key={i} className="line">
                <select aria-label="A column of your plan" value={key} onChange={(e) => change({ paid: paid.map((k, n) => (n === i ? e.target.value : k)) })}>
                  {!key && <option value="">Choose a column of your plan</option>}
                  {key && !book.plan.some((c) => c.key === key) && <option value={key}>{key}</option>}
                  <ColumnOptions plan={book.plan} />
                </select>
                <button type="button" className="plain" aria-label="Remove this one" title="Remove this one" onClick={() => change({ paid: paid.filter((_, n) => n !== i) })}>
                  ✕
                </button>
              </span>
            ))}
            <button type="button" className="link small" onClick={() => change({ paid: [...paid, ''] })}>
              + Add a column of your plan
            </button>
            {paid.length > 0 && (
              <label className="tick">
                <input type="checkbox" checked={!!setup.later} onChange={(e) => change({ later: e.target.checked || undefined })} />
                That is after the {VALUE_DAY}st, so the value of the month after has it
              </label>
            )}
            <label className="line">
              Every month {paid.length > 0 && 'besides that '}
              <input className="short" inputMode="decimal" placeholder="$0" value={plus} onChange={(e) => setPlus(e.target.value)} aria-invalid={!!plusProblem} />
              {plusProblem && <small className="bad">{plusProblem}</small>}
            </label>
          </fieldset>
        )}
        {isLoan && (
          <label>
            Its interest
            <select value={setup.interest ?? ''} onChange={(e) => change({ interest: e.target.value || undefined })}>
              <option value="">Not in your plan</option>
              <ColumnOptions plan={book.plan} />
            </select>
            <small>With this, the table shows what it costs in a year.</small>
          </label>
        )}
        {canGrow && (
          <label className="line">
            Expected growth in a year
            <input className="short" placeholder="0%" value={growth} onChange={(e) => setGrowth(e.target.value)} aria-invalid={!!growthProblem} />
            {growthProblem && <small className="bad">{growthProblem}</small>}
          </label>
        )}
        {(is === 'apart' || is === 'rate') && (
          <label>
            The heading that it stands under
            <input value={setup.under ?? ''} placeholder={is === 'rate' ? 'Exchange rates' : 'Not in your wealth'} onChange={(e) => change({ under: e.target.value })} />
          </label>
        )}
        {holding && (
          <label className="tick">
            <input type="checkbox" checked={isHidden} onChange={(e) => setHidden(e.target.checked)} />
            <span>
              Hide it in the table {why && <small className="muted">{whyAway(w, holding.key, why)}</small>}
            </span>
          </label>
        )}
        {holding && isInSheet(book, holding.key) && <p className="small muted">This changes it here. Your Google sheet can stay the way it is.</p>}
        <footer>
          {holding && !isInSheet(book, holding.key) && (
            <button type="button" className="remove" onClick={remove} title="Your sheet doesn’t have it, so its values go as well">
              Remove it
            </button>
          )}
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">{holding ? 'Save' : 'Add'}</button>
        </footer>
      </form>
    </Dialog>
  );
}
