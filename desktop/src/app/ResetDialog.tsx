/** Resetting the plan by age, and the plans from before that. */
import { useMemo, useState } from 'react';
import { dateLabel } from '../model/dates';
import { planHeadersIn, type AppPart } from '../model/forApp';
import { planIn, runsOut } from '../model/graphs';
import { changesIn, forgetReset, planNow, resetPlan, type InputChange, type PlanReset } from '../model/resets';
import { ownNames } from '../model/variables';
import { dollars, plural, short } from './format';
import { Dialog } from './parts';
import type { Session, State } from './session';

/** How many changes are written out before the rest is only counted. */
const MOST = 12;

const inWords = (says: string) => (says === '' ? 'nothing' : /^\d{5,}(\.\d+)?$/.test(says) ? Number(says).toLocaleString('en-NZ') : says);

function Changes({ all, sameRules, nameOf }: { all: InputChange[]; sameRules: boolean; nameOf: (cell: string, name: string) => string }) {
  return (
    <>
      {all.length > 0 && (
        <ul className="typed-changes">
          {all.slice(0, MOST).map((c) => (
            <li key={c.cell}>
              {nameOf(c.cell, c.name)} <small className="muted">{c.cell}</small>: {inWords(c.was)} → <strong>{inWords(c.now)}</strong>
            </li>
          ))}
          {all.length > MOST && <li className="muted">and {plural(all.length - MOST, 'more cell')}</li>}
        </ul>
      )}
      {!sameRules && <p className="small muted">Some of its formulas are different too.</p>}
    </>
  );
}

const lastsUntil = ({ path }: PlanReset) => {
  const gone = runsOut(path.map((p) => p[0]), path.map((p) => p[1]));
  return gone === null ? `Past ${path.at(-1)?.[0] ?? '?'}` : `Until ${gone}`;
};

/** Every fifth birthday from here on, and every tenth later. */
const birthdays = ({ path }: PlanReset) => path.map((p) => p[0]).filter((age, i, all) => i > 0 && (age % 10 === 0 || (age % 5 === 0 && age < all[0] + 25)));
const worthAt = ({ path }: PlanReset, age: number) => path.find((p) => p[0] === age)?.[1];

export function ResetDialog({ state, part, session, onClose }: { state: State; part: AppPart; session: Session; onClose: () => void }) {
  const { book } = state;
  const { resets } = book;
  const now = useMemo(() => planNow(book, part, session.clock(), session.today()), [book, part, session]);
  const [why, setWhy] = useState('');
  const last = resets.at(-1);
  const nameOf = useMemo(() => {
    const tab = book.tabs.find((t) => t.name === now?.tab);
    const place = tab && planIn(tab, planHeadersIn(part));
    return place ? ownNames(tab, place, book.variables[tab.name]) : (_: string, name: string) => name;
  }, [book, part, now]);
  const changes = useMemo(() => (last && now ? changesIn(last.inputs, now.inputs) : []), [last, now]);
  if (!now) {
    return (
      <Dialog title="Reset the plan" onClose={onClose}>
        <p>The tool needs your plan by age and what your investments are worth this year. One of them isn’t there.</p>
      </Dialog>
    );
  }
  const reset = () => {
    session.plan((b) => resetPlan(b, now, why), 'resetting the plan', `“On track?” goes by the plan of ${dateLabel(now.on)} from here on.`);
    onClose();
  };
  return (
    <Dialog title="Reset the plan" onClose={onClose}>
      <form
        className="plan-form reset-plan"
        onSubmit={(e) => {
          e.preventDefault();
          reset();
        }}
      >
        <p>
          {last ? (
            <>
              “On track?” goes by the plan of <strong>{dateLabel(last.on)}</strong>. Has too much changed since? Reset it, and it goes by the plan as it is now.
            </>
          ) : (
            '“On track?” goes by your plan as it is now, so the plan moves along with everything that you type. Reset it, and the tool keeps it the way that it is today. “On track?” goes by that until you reset it again.'
          )}
        </p>
        <table className="totals-list by-age">
          <thead>
            <tr>
              <th>Investments</th>
              {last && <th className="amount">{dateLabel(last.on)}</th>}
              <th className="amount">Now</th>
              {last && <th className="amount">Difference</th>}
            </tr>
          </thead>
          <tbody>
            {birthdays(now).map((age) => {
              const [was, is] = [last && worthAt(last, age), worthAt(now, age)!];
              return (
                <tr key={age}>
                  <td>At {age}</td>
                  {last && <td className="amount">{was === undefined ? '' : short(was)}</td>}
                  <td className="amount">{short(is)}</td>
                  {last && <td className="amount">{was === undefined ? '' : Math.abs(is - was) < 500 ? 'Same' : `${is > was ? '+' : '−'}${short(Math.abs(is - was))}`}</td>}
                </tr>
              );
            })}
            <tr>
              <td>The money lasts</td>
              {last && <td className="amount">{lastsUntil(last)}</td>}
              <td className="amount">{lastsUntil(now)}</td>
              {last && <td />}
            </tr>
          </tbody>
        </table>
        {last && (
          <section>
            <h3>Typed in differently since then</h3>
            {changes.length === 0 && last.rules === now.rules ? <p className="small muted">Nothing in {now.tab}. What you change in Planning and Holdings counts in the plan as well.</p> : <Changes all={changes} sameRules={last.rules === now.rules} nameOf={nameOf} />}
          </section>
        )}
        <label>
          Why you reset it, to read back later
          <input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Such as: the loan is paid off" />
        </label>
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Reset the plan</button>
        </footer>
        {resets.length > 0 && (
          <section className="kept-plans">
            <h3>Plans that you kept</h3>
            {[...resets].reverse().map((r, i, all) => {
              const before = all[i + 1];
              return (
                <details key={r.on}>
                  <summary>
                    <strong>{dateLabel(r.on)}</strong> {r.why}
                  </summary>
                  <p className="small">
                    It started from {dollars(r.from.worth)}.{' '}
                    {birthdays(r).slice(0, 4).map((age) => `At ${age}: ${short(worthAt(r, age)!)}. `)}
                    The money lasted {lastsUntil(r).toLowerCase()}.
                  </p>
                  {before && (
                    <>
                      <p className="small muted">Typed in differently from the one before{changesIn(before.inputs, r.inputs).length ? ':' : ': nothing.'}</p>
                      <Changes all={changesIn(before.inputs, r.inputs)} sameRules={before.rules === r.rules} nameOf={nameOf} />
                    </>
                  )}
                  <button
                    type="button"
                    className="link small"
                    onClick={() => session.plan((b) => forgetReset(b, r.on), 'removing a kept plan', `Removed the plan of ${dateLabel(r.on)}.`)}
                  >
                    Remove it
                  </button>
                </details>
              );
            })}
          </section>
        )}
      </form>
    </Dialog>
  );
}
