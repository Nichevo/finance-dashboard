/** Blocks of changed cells to copy, each with the cell in the sheet that it goes in. */
import { useState } from 'react';
import { monthLabel, MONTH_NAMES } from '../model/dates';
import { GROWTH } from '../model/holdingEdit';
import { isYear } from '../model/planEdit';
import type { PlanBlock, PlanCell } from '../model/planToGoogle';
import { list, plural } from './format';
import type { Session } from './session';

/** "January 2027", "Jan to Mar 2027", "budget for 2027" or "expected growth". */
export function span(from: string, to = from): string {
  if (from === GROWTH) return 'expected growth';
  if (isYear(from)) return from === to ? `budget for ${from}` : `budgets for ${from} to ${to}`;
  if (from === to) return monthLabel(from);
  const short = (m: string) => MONTH_NAMES[Number(m.slice(5)) - 1].slice(0, 3);
  return `${short(from)}${from.slice(0, 4) === to.slice(0, 4) ? '' : ` ${from.slice(0, 4)}`} to ${short(to)} ${to.slice(0, 4)}`;
}

/** Some cells to copy, and where they go. */
export interface ToPaste {
  tab: string;
  /** The first of the cells that it goes in. */
  cell: string;
  text: string;
  /** What it is, such as "Groceries, January 2027". */
  what: string;
  cells: number;
  /** How many of the cells in it are as they were. They only go along because they are in between. */
  same?: number;
}

/** Blocks of the planning tab, with what they are. */
export const planBlocks = (tab: string, blocks: (PlanBlock & { same?: number })[]): ToPaste[] =>
  blocks.map((b) => ({ ...b, tab, what: `${b.names.length > 3 ? `${b.names[0]} to ${b.names[b.names.length - 1]}` : list(b.names)}, ${span(b.from, b.to)}` }));

export function PasteTable({ blocks, session }: { blocks: ToPaste[]; session: Session }) {
  const [copied, setCopied] = useState<string[]>([]);
  const idOf = (b: ToPaste) => `${b.tab}!${b.cell}|${b.text}`;
  const last = copied[copied.length - 1];
  if (!blocks.length) return null;
  return (
    <table className="rows">
      <tbody>
        {blocks.map((b) => {
          const isDone = copied.includes(idOf(b));
          return (
            <tr key={idOf(b)}>
              <td>
                {b.what}
                {(b.cells > 1 || !!b.same) && (
                  <small className="muted">
                    {' '}
                    {plural(b.cells, 'cell')}
                    {b.same ? `, and ${b.same} in between that ${b.same === 1 ? 'stays' : 'stay'} the same` : ''}
                  </small>
                )}
              </td>
              <td>
                <button className={isDone ? undefined : 'primary'} onClick={async () => (await session.copyText(b.text)) && setCopied([...copied.filter((x) => x !== idOf(b)), idOf(b)])}>
                  {isDone ? 'Copy again' : 'Copy'}
                </button>
              </td>
              <td className={isDone ? undefined : 'muted'}>
                {isDone && last !== idOf(b) && '✓ '}
                {last === idOf(b) ? 'Now click' : 'Goes in'} <strong className="address">{b.cell}</strong>
                {last === idOf(b) && (
                  <>
                    {' '}
                    in the <strong>{b.tab}</strong> tab and press <kbd>Ctrl</kbd> <kbd>V</kbd>
                  </>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** What was emptied here, which can't be pasted. */
export function ToEmpty({ cells }: { cells: PlanCell[] }) {
  if (!cells.length) return null;
  const [these, them] = cells.length === 1 ? ['this cell', 'it'] : ['these cells', 'them'];
  return (
    <p>
      You emptied {these} here, so empty {them} there as well: {cells.map((c) => `${c.cell} (${c.name}, ${span(c.when)})`).join(', ')}.
    </p>
  );
}

/** How many cells aren't in the sheet yet, and what else, such as rows, and what to do about that. `screen` is where that was, if that has to be said. */
export function NotThereYet({ cells, more = [], screen }: { cells: number; more?: [n: number, what: string][]; screen?: string }) {
  const all = [...more, [cells, 'cell'] as const].filter(([n]) => n);
  const [isnt, it] = all.reduce((sum, [n]) => sum + n, 0) === 1 ? ['isn’t', 'it'] : ['aren’t', 'them'];
  return (
    <p>
      <strong>{list(all.map(([n, what]) => plural(n, what)))}</strong> that you changed{screen && ` in ${screen}`} {isnt} in your sheet yet. The tool keeps {it} either way, so copy {it} when you want your sheet to have {it} too.
    </p>
  );
}

export const UntilThere = () => <p className="muted small">They leave this list once a fresh copy of your sheet has them.</p>;
