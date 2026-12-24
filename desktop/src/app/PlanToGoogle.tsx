import type { Book } from '../model/book';
import { monthLabel } from '../model/dates';
import { lastOver } from '../model/figures';
import type { NewYear, PlanNews, PlanPaste } from '../model/planToGoogle';
import { list, plural } from './format';
import { NotThereYet, PasteTable, span, ToEmpty, UntilThere } from './Paste';
import type { Session } from './session';

/** How a year that was added here gets into the sheet. */
function YearToGoogle({ year, tab }: { year: NewYear; tab: string }) {
  const { copy, insert, once, then } = year;
  if (year.unsure) {
    return (
      <p>
        <strong>{year.year}</strong> is new here, and the tool keeps it. To have it in your sheet too, load a fresh copy below first. This list then says which rows to copy.
      </p>
    );
  }
  if (!copy) {
    return (
      <p>
        <strong>{year.year}</strong> is new here, and the tool keeps it. Once you add it to your sheet and load a fresh copy, the forecasts from your sheet count.
      </p>
    );
  }
  return (
    <>
      <p>
        <strong>{year.year}</strong> is new here, and the tool keeps it. To have it in your sheet too, copy your own rows there:
      </p>
      <ol className="steps">
        {insert && (
          <li>
            Insert {plural(insert.rows, 'row')} above row <strong className="address">{insert.above}</strong> of the <strong>{tab}</strong> tab, to make room.
          </li>
        )}
        <li>
          Copy rows <strong className="address">{copy[0]}</strong> to <strong className="address">{copy[1]}</strong>
          {!insert && (
            <>
              {' '}
              of the <strong>{tab}</strong> tab
            </>
          )}
          , click <strong className="address">A{year.into}</strong> and press <kbd>Ctrl</kbd> <kbd>V</kbd>.
        </li>
        {once.length > 0 && <li>Empty {list(once.map((c) => `${c.cell} (${c.name}, ${span(c.when)})`))}, because {once.length === 1 ? 'that only comes' : 'those only come'} once.</li>}
        <li>Load a fresh copy below. After that, this list has what you typed into {year.year} yourself.</li>
      </ol>
      {then.length > 0 && <p>Then {list(then)} can go there the same way.</p>}
    </>
  );
}

/** What was changed in the planning table and isn't in the sheet yet, in blocks to copy and paste. */
export function PlanChanges({ book, paste, session }: { book: Book; paste: PlanPaste; session: Session }) {
  const cells = paste.blocks.reduce((n, b) => n + b.cells, 0) + paste.empty.length;
  const over = lastOver(book);
  const { rows, over: there } = book.google!.plan!;
  return (
    <section className="card plan-changes">
      {cells > 0 && <NotThereYet cells={cells} screen="Planning" />}
      {over > there && rows[over] && (
        <p className="muted">
          Your sheet still has forecasts for {monthLabel(over)}, in row {rows[over]}. Fill in that month there the way you always do.
        </p>
      )}
      <PasteTable tab={paste.tab} blocks={paste.blocks} session={session} />
      <ToEmpty cells={paste.empty} />
      {paste.noRow.length > 0 && <p>Your sheet has no row for {list(paste.noRow.map((w) => `the ${span(w)}`))}, so that only stays here until it has one.</p>}
      {cells > 0 && <UntilThere />}
      {paste.newYear && <YearToGoogle year={paste.newYear} tab={paste.tab} />}
    </section>
  );
}

/** How the plan here differs from the sheet's, and what that means there. */
export function PlanDifferences({ news }: { news: PlanNews }) {
  const lines: string[] = [];
  for (const g of news.added.filter((a) => a.is === 'group')) lines.push(`${g.name} is a new group here.`);
  for (const c of news.added.filter((a) => a.is === 'category')) {
    const rows = c.rows ? ` Its ${plural(c.rows, 'bank row')} can go into your sheet, but no total there counts ${c.rows === 1 ? 'it' : 'them'} until you add a column called ${c.name}.` : ' Your sheet has no column for it.';
    lines.push(`${c.name} is a new category here${c.group ? `, in ${c.group}` : ''}.${rows}`);
  }
  for (const c of news.added.filter((a) => a.is === 'notes')) lines.push(`${c.name} is a new column for notes here.`);
  for (const c of news.added.filter((a) => a.is === 'type')) lines.push(`${c.name} is a new expense type here.`);
  for (const c of news.renamed) lines.push(`${c.name} is still called ${c.was} in your sheet. The tool uses that name for the rows it copies there.`);
  for (const c of news.moved) lines.push(`${c.name} is ${c.to ? `in ${c.to}` : 'in no group'} here, and ${c.from ? `in ${c.from}` : 'in no group'} in your sheet.${c.to || c.from ? ` So ${list([c.from, c.to].filter((x) => x !== undefined))} ${c.to && c.from ? 'have other totals' : 'has another total'} there.` : ''}`);
  for (const c of news.removed) lines.push(`${c.name} isn’t in the plan here any more${c.is === 'category' ? ', so no total here counts it' : ''}.`);
  for (const c of news.counts) {
    if (c.more.length) lines.push(`${c.total} also counts ${list(c.more)} here.`);
    if (c.less.length) lines.push(`${c.total} doesn’t count ${list(c.less)} here.`);
  }
  // Only the order of the columns is different, which changes nothing.
  if (!lines.length) return null;
  return (
    <section className="card plan-news">
      <h2>Your plan is set up differently here</h2>
      <p className="muted">Your sheet can stay as it is, and so can this. A fresh copy of the sheet doesn’t undo it.</p>
      <ul className="changes">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </section>
  );
}
