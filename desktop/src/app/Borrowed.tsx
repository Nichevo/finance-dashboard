/** Columns of another table among the ones that stay beside the months: choosing them, and the line above the table for them. */
import { useMemo, useState, type ReactNode } from 'react';
import { columnsIn, isBorrowed, TABLES, type Borrowed, type Table } from '../model/borrowed';
import type { Book } from '../model/book';
import { monthLabel } from '../model/dates';
import type { Figures } from '../model/figures';
import { Bar } from './Bar';
import { borrowedSays, borrowedText, lentIn, withBorrowed } from './borrowedWords';
import type { Place } from './chosen';
import { Dialog } from './parts';
import { Choice, type Add } from './TableTools';
import { widthOfText } from './tableView';

/** What “+ Add” has for it. */
export const borrowing = (into: Table, add: () => void): Add => ({
  is: 'borrowed', name: 'Column from another table…', hint: `Such as one from ${into === 'holdings' ? 'Planning' : 'Holdings'}, to stay beside the months`, add,
});

/** The small table name under a heading, so that two with the same name aren't mixed up. */
export const FromTable = ({ of }: { of: Borrowed }) => <small className="from-table">{TABLES[of.from]}</small>;

/** Its width at least, so that the table's name fits, and how many lines are left above that for its own. */
export const roomFor = (of: Borrowed | undefined, lines = 2) => (of ? { least: widthOfText(TABLES[of.from], false) + 16, lines } : { least: 0 });

/** What a heading of one says when the mouse is on it. */
export const borrowedTitle = (b: Borrowed) => `${b.name}, from ${TABLES[b.from]}. It can be changed there.`;

interface BarProps {
  book: Book;
  figures: Figures;
  row: { is: string; when: string };
  column: Borrowed;
  /** What several chosen cells come to. */
  sum?: ReactNode;
  onColumn: () => void;
  go: (to: Table, at: Place) => void;
}

export function BorrowedBar({ book, figures, row, column, sum, onColumn, go }: BarProps) {
  const said = borrowedSays(book, figures, row, column);
  const isTime = row.is === 'month' || row.is === 'year';
  return (
    <Bar
      name={column.name}
      onColumn={onColumn}
      where={said.where ?? (row.is === 'month' ? monthLabel(row.when) : row.when)}
      text={null}
      onType={() => null}
      onDone={() => undefined}
      figure={said.figure}
      says={said.says}
      more={sum ?? said.more}
      link={isTime ? { text: `Go to it in ${TABLES[column.from]}`, go: () => go(column.from, { when: row.when, key: column.own }) } : undefined}
    />
  );
}

interface DialogProps {
  book: Book;
  figures: Figures;
  /** The table that they come beside. */
  into: Table;
  kept: string[];
  onKeep: (kept: string[]) => void;
  onClose: () => void;
}

/** Choosing columns of the other tables. */
export function BorrowDialog({ book, figures, into, kept, onKeep, onClose }: DialogProps) {
  const others = useMemo(() => (Object.keys(TABLES) as Table[]).filter((t) => t !== into).map((t) => ({ t, columns: columnsIn(t, book, figures) })).sort((a, b) => Number(b.t === 'holdings') - Number(a.t === 'holdings')), [book, figures, into]);
  const [table, setTable] = useState(others.find((o) => o.columns.length)?.t ?? others[0].t);
  const [text, setText] = useState('');
  const [chosen, setChosen] = useState(() => kept.filter(isBorrowed));
  const names = Object.fromEntries(others.map((o) => [o.t, TABLES[o.t]])) as Record<Table, string>;
  const all = others.flatMap((o) => o.columns);
  const blocks = lentIn(others.find((o) => o.t === table)!.columns, text);
  const turn = (key: string) => setChosen(chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key]);
  /** What it is for the last month that is over. */
  const now = (b: Borrowed) => borrowedText(b, b.at({ is: 'month', when: figures.over, ahead: false }));
  const save = () => {
    onKeep(withBorrowed(kept, chosen.filter((k) => all.some((b) => b.key === k))));
    onClose();
  };
  return (
    <Dialog title="Columns from other tables" onClose={onClose}>
      <form
        className="borrow-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p className="muted">What you tick stays in view beside the months in {TABLES[into]}. It is the same figure, so it changes when you change it in its own table.</p>
        <div className="borrow-find">
          <input type="search" aria-label="Find a column" placeholder="Find a column" value={text} onChange={(e) => setText(e.target.value)} />
          <Choice label="Table" all={names} value={table} onChoose={setTable} />
        </div>
        <div className="list">
          {blocks.map((b, i) => (
            <section key={`${b.block} ${i}`}>
              <h3>{b.block}</h3>
              <ul>
                {b.ones.map(({ about, figures: own }) => (
                  <li key={own[0].key}>
                    {own.length > 1 && <span>{about}</span>}
                    {own.map((f) => (
                      <label key={f.key} title={now(f) ? `${now(f)} in ${monthLabel(figures.over)}` : undefined}>
                        <input type="checkbox" aria-label={f.name} checked={chosen.includes(f.key)} onChange={() => turn(f.key)} />
                        {own.length > 1 ? (f.figure ?? 'value') : f.name}
                      </label>
                    ))}
                    <strong className="number">{now(own[0])}</strong>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!blocks.length && <p className="muted">{text.trim() ? `Nothing in ${TABLES[table]} is called that.` : `There is nothing in ${TABLES[table]} yet.`}</p>}
        </div>
        {chosen.length > 0 && <p className="small">Ticked: {chosen.flatMap((k) => all.find((b) => b.key === k)?.name ?? []).join(' · ')}</p>}
        <footer>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary">Save</button>
        </footer>
      </form>
    </Dialog>
  );
}
