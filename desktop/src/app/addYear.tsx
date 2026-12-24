/** Adding a year behind the last one, and taking it off again. Every big table goes as far as the plan does. */
import type { Book } from '../model/book';
import type { Figures } from '../model/figures';
import type { TableRow } from '../model/planTable';
import { addYear, dropYear, lastAdded, nextYear } from '../model/planYears';
import type { Session } from './session';
import type { Add } from './TableTools';

interface Options {
  book: Book;
  figures: Figures;
  session: Session;
  hint: string;
  /** Goes to the first row of the new year: its first month, or the year itself. */
  goTo: (row: TableRow) => void;
  byYear: boolean;
}

/** The way to add the next year in the menu, and the buttons for it below the table. */
export function yearAfter({ book, figures, session, hint, goTo, byYear }: Options) {
  const next = nextYear(figures);
  const added = lastAdded(book, figures);
  const add = () => {
    session.plan(addYear, `adding ${next}`, `Added ${next}. Its forecasts go on like those of the year before.`);
    goTo(byYear ? { is: 'year', when: next } : { is: 'month', when: `${next}-01`, ahead: true });
  };
  const inMenu: Add = { is: 'year', name: `The year ${next}`, hint, add };
  const below = (
    <>
      <button onClick={add} title={hint}>
        + Add {next}
      </button>
      {added && (
        <button className="plain" onClick={() => session.plan(dropYear, `removing ${added}`, `Removed ${added}.`)}>
          Remove {added}
        </button>
      )}
    </>
  );
  return { inMenu, below };
}
