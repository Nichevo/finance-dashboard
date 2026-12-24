import { useMemo, useState } from 'react';
import type { Book } from '../model/book';
import type { Figures } from '../model/figures';
import { incomeTotal } from '../model/planColumns';
import type { Hidden } from '../model/planHide';
import { lastTwelve, typesWithin } from '../model/planTable';
import { tick, typeChanges, typeLines, typeSums, typeTicks, type TypeTicks } from '../model/planTypes';
import { nameProblem, type Change } from '../model/shape';
import { catKey } from '../model/text';
import { list, percent, plural, whole } from './format';
import { Dialog } from './parts';

let made = 0;
/** A type that is still to be named. */
const empty = (): TypeTicks => ({ key: `new ${++made}`, name: '', counts: new Set() });

/**
 * Choosing which categories count as what: a line for each category, and a column to tick for all spending and for each
 * expense type.
 */
export function TypesDialog({ book, figures, hidden, isNew, onDo, onClose }: { book: Book; figures: Figures; hidden: Hidden; isNew?: boolean; onDo: (changes: Change[], label: string, toast: string) => void; onClose: () => void }) {
  const { plan } = book;
  const [ticks, setTicks] = useState(() => [...typeTicks(plan), ...(isNew ? [empty()] : [])]);
  const [naming, setNaming] = useState(isNew ? ticks[ticks.length - 1].key : null);
  const [all, setAll] = useState(false);
  const [tried, setTried] = useState(false);

  const lines = useMemo(() => {
    const isShown = (key: string) => all || !hidden.has(key);
    return typeLines(plan).map((l) => ({ ...l, categories: l.categories.filter(isShown) })).filter((l) => l.categories.length);
  }, [plan, hidden, all]);
  const away = useMemo(() => typeLines(plan).filter((l) => !l.group && hidden.has(l.key)).length, [plan, hidden]);
  const months = lastTwelve(figures);
  const sums = useMemo(() => typeSums(plan, ticks, (k) => figures.sum(months, k)), [plan, ticks, figures]); // eslint-disable-line react-hooks/exhaustive-deps
  const income = figures.sum(months, incomeTotal(plan)?.key ?? '');

  const [spending, ...types] = ticks;
  const within = typesWithin(types);
  const known = new Set(plan.map((c) => c.key));
  const problemOf = (key: string, name: string) => nameProblem(book, name, known.has(key) ? key : undefined) ?? (ticks.some((t) => t.key !== key && catKey(t.name) === catKey(name)) ? 'Another type has this name.' : null);
  const problems = ticks.map((t) => problemOf(t.key, t.name));
  /** What a category isn't in, or is in twice, when that is something to know. */
  const remark = (category: string) => {
    const its = types.filter((t) => !within.has(t.key) && t.counts.has(category));
    return its.length > 1 ? `in ${list(its.map((t) => t.name))}` : !its.length && types.length && spending.counts.has(category) ? 'in no type' : '';
  };
  const add = () => {
    const t = empty();
    setTicks([...ticks, t]);
    setNaming(t.key);
  };
  const save = () => {
    const bad = problems.findIndex((p) => p);
    if (bad >= 0) return setTried(true), setNaming(ticks[bad].key);
    const changes = typeChanges(plan, ticks.map((t) => ({ ...t, name: t.name.trim() })));
    if (changes.length) onDo(changes, 'changing the expense types', 'Changed the expense types.');
    onClose();
  };

  return (
    <Dialog title="Expense types" onClose={onClose} wide>
      <form
        className="types-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p className="muted">Tick what counts as what. Each type gets a column in the table, with its own total.</p>
        <div className="types">
          <table>
            <thead>
              <tr>
                <th scope="col">Category</th>
                {ticks.map((t, i) => (
                  <th key={t.key} scope="col" className={i ? (within.has(t.key) ? 'part' : undefined) : 'whole'}>
                    {naming === t.key ? (
                      <input
                        autoFocus
                        aria-label="Name of the type"
                        aria-invalid={tried && !!problems[i]}
                        placeholder="Name"
                        value={t.name}
                        onChange={(e) => setTicks(ticks.map((x) => (x === t ? { ...t, name: e.target.value } : x)))}
                        onFocus={(e) => e.target.select()}
                        onBlur={() => t.name.trim() && setNaming(null)}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          if (t.name.trim()) setNaming(null);
                        }}
                      />
                    ) : (
                      <button type="button" className="link" title="Change its name" onClick={() => setNaming(t.key)}>
                        {t.name}
                      </button>
                    )}
                    {i > 0 && (
                      <button type="button" className="plain gone" aria-label={`Remove ${t.name || 'this type'}`} title="Remove this type. Its categories stay." onClick={() => setTicks(ticks.filter((x) => x !== t))}>
                        ✕
                      </button>
                    )}
                  </th>
                ))}
                <th>
                  <button type="button" className="link small" onClick={add}>
                    + New type
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key} className={l.group ? 'group' : hidden.has(l.key) ? 'away' : undefined}>
                  <th scope="row" style={{ paddingLeft: 10 + l.depth * 14 }}>
                    {l.name} {!l.group && <small className="muted">{remark(l.key)}</small>}
                  </th>
                  {ticks.map((t, i) => {
                    const n = l.categories.filter((k) => t.counts.has(k)).length;
                    const isAll = n === l.categories.length;
                    return (
                      <td key={t.key} className={i ? undefined : 'whole'}>
                        <label>
                          <input
                            type="checkbox"
                            aria-label={`${l.name} in ${t.name}`}
                            ref={(el) => {
                              if (el) el.indeterminate = n > 0 && !isAll;
                            }}
                            checked={isAll}
                            onChange={() => setTicks(tick(ticks, t.key, l.categories, !isAll))}
                          />
                        </label>
                      </td>
                    );
                  })}
                  <td />
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">A month, last 12 months</th>
                {sums.map((n, i) => (
                  <td key={ticks[i].key} className="number">
                    {whole(n / (months.length || 1))}
                  </td>
                ))}
                <td />
              </tr>
              {income > 0 && (
                <tr>
                  <th scope="row">% of income</th>
                  {sums.map((n, i) => (
                    <td key={ticks[i].key} className="number">
                      {percent(n / income)}
                    </td>
                  ))}
                  <td />
                </tr>
              )}
            </tfoot>
          </table>
        </div>
        <footer>
          {away > 0 && (
            <label className="tick">
              <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
              Also the {plural(away, 'hidden category', 'hidden categories')}
            </label>
          )}
          {tried && problems.some(Boolean) && <small className="bad">{problems.find(Boolean)}</small>}
          <span className="grow" />
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </footer>
      </form>
    </Dialog>
  );
}
