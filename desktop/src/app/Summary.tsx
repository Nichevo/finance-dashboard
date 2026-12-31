/** The key figures of the month that is over and of its year so far, beside the budget. */
import { useMemo, type ReactNode } from 'react';
import type { Book } from '../model/book';
import { monthLabel } from '../model/dates';
import { figuresOf } from '../model/figures';
import { worthsOf } from '../model/holdings';
import { summaryOf, wealthIn, type Against, type SummaryRow } from '../model/summary';
import type { Place } from './chosen';
import { dollars, percent, whole } from './format';
import { Tone } from './Graphs';

const more = ({ came, budget }: Against) => (budget === undefined ? undefined : came - budget);
/** More is good for what comes in, and bad for what is spent. For the rest it is neither. */
const toneOf = (is: SummaryRow['is'], n: number) => (is === 'other' || Math.abs(n) < 0.5 ? undefined : n > 0 === (is === 'in'));

function Tile({ name, n, children }: { name: string; n: number; children: ReactNode }) {
  return (
    <li>
      <span className="muted">{name}</span>
      <strong className="number">{dollars(n)}</strong>
      {children}
    </li>
  );
}

function RowTile({ row, year }: { row: SummaryRow; year: string }) {
  const by = more(row.month);
  return (
    <Tile name={row.name} n={row.month.came}>
      <small>{by === undefined ? 'No budget' : Math.abs(by) < 0.5 ? 'The same as the budget' : <><Tone good={toneOf(row.is, by)}>{dollars(Math.abs(by))} {by > 0 ? 'over' : 'under'}</Tone> budget</>}</small>
      {row.share?.month !== undefined && <small>{percent(row.share.month)} of income{row.share.soFar !== undefined && `, ${percent(row.share.soFar)} in ${year}`}</small>}
    </Tile>
  );
}

/** Three cells: what it came to, its budget, and the difference. */
function Cells({ of, is }: { of: Against; is: SummaryRow['is'] }) {
  const by = more(of);
  const tone = by === undefined ? undefined : toneOf(is, by);
  return (
    <>
      <td className="number first">{whole(of.came)}</td>
      <td className="number muted">{of.budget === undefined ? '–' : whole(of.budget)}</td>
      <td className={`number ${tone === undefined ? '' : tone ? 'good' : 'bad'}`}>{by === undefined ? '' : `${by >= 0.5 ? '+' : ''}${whole(by)}`}</td>
    </>
  );
}

/** `month` is the one that the statements are about. While it isn't over yet, the last one that is stands here. */
export function SummaryCard({ book, month, toPlanning }: { book: Book; month: string; toPlanning: (at: Place) => void }) {
  const figures = useMemo(() => figuresOf(book), [book]);
  const its = useMemo(() => summaryOf(book, figures, month), [book, figures, month]);
  const wealth = useMemo(() => its && book.holdings.length > 0 ? wealthIn(book, worthsOf(book, figures), its.month) : undefined, [book, figures, its]);
  if (!its) return null;
  const { rows, year, hasBudget } = its;
  const isDecember = its.month.endsWith('-12');
  const spans = [
    { key: 'month' as const, name: monthLabel(its.month) },
    { key: 'soFar' as const, name: isDecember ? `All of ${year}` : `${year} so far` },
    ...(isDecember ? [] : [{ key: 'year' as const, name: `All of ${year}, with forecasts` }]),
  ];
  return (
    <section className="card summary" aria-label="Summary">
      <header>
        <h2>How {monthLabel(its.month)} went</h2>
        {its.month < month && <span className="muted">The statements of {monthLabel(month)} aren’t all in yet, so this is the month before.</span>}
      </header>
      <ul>
        {rows.filter((r) => !r.isPart).map((r) => <RowTile key={r.key} row={r} year={year} />)}
        {wealth && (
          <Tile name="Your wealth" n={wealth.worth}>
            {wealth.more !== undefined && <small><Tone good={Math.abs(wealth.more) < 0.5 ? undefined : wealth.more > 0}>{dollars(Math.abs(wealth.more))} {wealth.more < 0 ? 'less' : 'more'}</Tone> than the month before</small>}
          </Tile>
        )}
      </ul>
      <div className="wide">
        <table>
          <thead>
            <tr>
              <td />
              {spans.map((s) => <th key={s.key} colSpan={3} scope="colgroup" className="first">{s.name}</th>)}
            </tr>
            <tr>
              <td />
              {spans.map((s) => ['Came to', 'Budget', 'Difference'].map((h) => <th key={`${s.key} ${h}`} scope="col" className={h === 'Came to' ? 'number first' : 'number'}>{h}</th>))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.key} ${r.isPart}`} className={r.isPart ? 'part' : undefined}>
                <th scope="row">
                  <button className="link" title={`See ${r.name} in Planning`} onClick={() => toPlanning({ when: its.month, key: r.key })}>{r.name}</button>
                  {r.isOff && <small className="muted"> not counted</small>}
                </th>
                {spans.map((s) => <Cells key={s.key} of={r[s.key]} is={r.is} />)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">{hasBudget ? 'The budget for a month is a twelfth of the one for its year, so a bill that comes once a year is over in its own month.' : `There is no budget for ${year} yet. Type one in the Budget row of Planning.`}</p>
    </section>
  );
}
