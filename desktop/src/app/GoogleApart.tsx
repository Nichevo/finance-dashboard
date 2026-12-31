/** Who has the last word, and what is otherwise in a copy of Google that was only looked at. */
import { useMemo, useState, type ReactNode } from 'react';
import type { FileInfo } from '../files/computer';
import type { Book } from '../model/book';
import { dayLabel } from '../model/dates';
import { countApart, leadsOf, type Apart, type CellApart, type Leads, type TabApart } from '../model/leads';
import { namesOf } from '../model/names';
import { companiesOf, countNotes, type Notes } from '../model/notes';
import type { TabCell } from '../model/tabs';
import { asShown } from '../model/asShown';
import { categoryLabel } from './categories';
import { plural } from './format';
import { typedAs } from './formulaWords';
import { Mark } from './parts';
import { span } from './Paste';
import type { Session, State } from './session';

const WAYS: { is: Leads; title: string; about: string }[] = [
  { is: 'google', title: 'Google leads', about: 'A fresh copy of your sheet replaces what is here. This is how it used to be.' },
  { is: 'tool', title: 'The tool leads, and Google is a backup', about: 'A copy of your sheet is only compared, and nothing here changes by it. This month still lists what to paste into Google.' },
  { is: 'alone', title: 'The tool on its own', about: 'Nothing asks for Google any more, and it leaves the menu. Your sheet stays as it is, and you can still open the Google screen from here.' },
];

export function LeadCard({ book, session, toGoogle }: { book: Book; session: Session; toGoogle?: () => void }) {
  const leads = leadsOf(book);
  return (
    <section className="card leads" aria-label="Which one leads">
      <h2>The tool and Google</h2>
      {WAYS.map(({ is, title, about }) => (
        <label key={is}>
          <input type="radio" name="leads" checked={leads === is} onChange={() => session.lead(is)} />
          <span>
            {title}
            <small>{about}</small>
          </span>
        </label>
      ))}
      <p className="muted">You can change this at any time, and no figure changes by it. It counts on every PC that opens this master file.</p>
      {toGoogle && (
        <div className="actions">
          <button onClick={toGoogle}>Open the Google screen</button>
        </div>
      )}
    </section>
  );
}

/** Asks once more before Google's version replaces what is here. */
export function UseGoogles({ file, n, where = 'your sheet', busy, session }: { file: FileInfo; n: number; where?: string; busy: boolean; session: Session }) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <div className="actions">
        <button className="link small" onClick={() => setAsking(true)}>
          Use Google’s version instead
        </button>
      </div>
    );
  }
  return (
    <div className="notice warn" role="alert">
      <p>
        This replaces {n ? `the ${plural(n, 'thing')} above` : 'what is here'} with what {file.name} has for {where}. Changes of yours that aren’t in Google yet stay, unless Google changed the same cell. You can undo it.
      </p>
      <div className="actions">
        <button autoFocus onClick={() => setAsking(false)}>
          Keep the tool’s
        </button>
        <button disabled={busy} onClick={() => void session.loadSheet(file, true)}>
          Replace it with Google’s
        </button>
      </div>
    </div>
  );
}

const MOST = 50;
const inCell = (c: TabCell | null | undefined) => (c?.f !== undefined ? `=${c.f}` : asShown(c?.v) || 'nothing');

function List<T>({ all, title, row }: { all: T[]; title: string; row: (one: T) => ReactNode }) {
  if (!all.length) return null;
  return (
    <>
      <p>{title}</p>
      <ul className="changes">{all.slice(0, MOST).map(row)}</ul>
      {all.length > MOST && <p className="muted">Those are the first {MOST}.</p>}
    </>
  );
}

export const TabsApart = ({ tabs, where = 'other tabs' }: { tabs: TabApart[]; where?: string }) => (
  <List
    all={tabs}
    title={`${plural(tabs.length, 'cell or tab', 'cells and tabs')} in ${where} ${tabs.length === 1 ? 'is' : 'are'} different:`}
    row={(t) => (
      <li key={`${t.tab}!${t.cell ?? ''}`}>
        {t.only ? (
          <>
            {t.tab} is only {t.only === 'here' ? 'in the tool' : 'in Google'}
          </>
        ) : (
          <>
            {t.tab}, {t.cell}: <strong>{inCell(t.mine)}</strong> here, and {inCell(t.google)} in Google
          </>
        )}
      </li>
    )}
  />
);

/** What a copy of the sheet has otherwise. */
export function ApartList({ book, apart }: { book: Book; apart: Apart }) {
  const names = useMemo(() => namesOf(book), [book]);
  const typed = (c: CellApart, e: CellApart['mine']) => typedAs(book, names, c, e) || 'nothing';
  const n = countApart(apart);
  return (
    <>
      <p>
        {n ? (
          <Mark ok={false}>{plural(n, 'thing')} {n === 1 ? 'is' : 'are'} different in Google. Nothing here was changed.</Mark>
        ) : (
          <Mark ok>Google has nothing that is different here. Nothing was changed.</Mark>
        )}
      </p>
      {apart.moved && (
        <p>
          <Mark ok={false}>Rows or columns moved in Google’s planning or bank tab. Check the cell before you paste anything there.</Mark>
        </p>
      )}
      {apart.added > 0 && <p>{plural(apart.added, 'bank row')} {apart.added === 1 ? 'is' : 'are'} only in Google.</p>}
      <List
        all={apart.changed}
        title={`${plural(apart.changed.length, 'bank row')} ${apart.changed.length === 1 ? 'has' : 'have'} another category or month:`}
        row={({ row, was }) => (
          <li key={row.id}>
            {dayLabel(row.date)} {row.date.slice(0, 4)}, {row.who}: <strong>{categoryLabel(was)}</strong> here, and {categoryLabel(row.category)} in Google
          </li>
        )}
      />
      <List
        all={apart.cells}
        title={`${plural(apart.cells.length, 'cell')} of Planning, Breakdowns or Holdings ${apart.cells.length === 1 ? 'is' : 'are'} different:`}
        row={(c) => (
          <li key={`${c.when} ${c.key}`}>
            {c.name}, {span(c.when)}: <strong>{typed(c, c.mine)}</strong> here, and {typed(c, c.google)} in Google
          </li>
        )}
      />
      <TabsApart tabs={apart.tabs} />
    </>
  );
}

/** "3 companies" or their names, when they are few. */
const about = (notes: Notes) => {
  const all = companiesOf(notes);
  return all.length > 4 ? plural(all.length, 'company or subject', 'companies and subjects') : all.join(', ');
};

/** New notes about companies, which go in when you say so. */
export function NewNotes({ state, session }: { state: State; session: Session }) {
  const { files } = state.notes;
  if (!files.length) return null;
  const notes: Notes = { notes: files.flatMap((f) => f.notes.notes), figures: files.flatMap((f) => f.notes.figures) };
  const names = files.map((f) => f.name);
  return (
    <section className="card from-phone" aria-label="New notes about companies">
      <header>
        <span>
          <strong>New notes about companies</strong>
          <small>
            {plural(countNotes(notes), 'note')}: {about(notes)}. They go into the two tabs that your app shows them from.
          </small>
        </span>
        <span className="choices">
          <button onClick={() => session.takeNotes(null, names)}>Leave out</button>
          <button className="primary" onClick={() => session.takeNotes(notes, names)}>
            Put in
          </button>
        </span>
      </header>
    </section>
  );
}

/** Notes that were written into Google. */
export function NotesThere({ notes, session }: { notes: Notes; session: Session }) {
  const n = countNotes(notes);
  if (!n) return null;
  return (
    <div className="actions">
      <span>
        {plural(n, 'note')} about companies {n === 1 ? 'is' : 'are'} only in Google: {about(notes)}.
      </span>
      <button onClick={() => session.takeNotes(notes)}>Put {n === 1 ? 'it' : 'them'} in</button>
    </div>
  );
}
