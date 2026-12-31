import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { FileInfo } from '../files/computer';
import type { Book } from '../model/book';
import type { Difference } from '../model/compare';
import { dayLabel, monthLabel } from '../model/dates';
import { readyForGoogle, roomAt, waiting } from '../model/googleSync';
import { holdingsForGoogle } from '../model/holdingsToGoogle';
import { namesOf } from '../model/names';
import type { Clash } from '../model/planEdit';
import { planForGoogle, planNews } from '../model/planToGoogle';
import { KINDS, TABLE_NAMES, type Kind } from '../model/statements';
import { tabsForGoogle } from '../model/tabEdit';
import { ownLooks } from '../model/tabLooks';
import { inside, plainName, titlesOf, workbookIn } from '../model/workbooks';
import { colLetters } from '../model/xlsx';
import { workbookWords } from './AppCopyCard';
import { categoryLabel } from './categories';
import { apart, inDigits, plural, when } from './format';
import { typedAs } from './formulaWords';
import { HoldingChanges } from './HoldingsToGoogle';
import { Mark } from './parts';
import { span } from './Paste';
import { PlanChanges, PlanDifferences } from './PlanToGoogle';
import { ApartList, NotesThere, TabsApart, UseGoogles } from './GoogleApart';
import { countApart, isOnlyCompared, leadsOf } from '../model/leads';
import type { Session, SheetCheck, State } from './session';
import { LooksHere, TabChanges, TabResult } from './TabsToGoogle';

/** One bank table's new rows, and the three steps that take them to the sheet. */
function CopyCard({ book, kind, session, toStatements }: { book: Book; kind: Kind; session: Session; toStatements: () => void }) {
  const block = book.google?.blocks[kind];
  const [row, setRow] = useState('');
  const [copied, setCopied] = useState<number | null>(null);
  const ready = readyForGoogle(book, kind).length;
  const left = waiting(book, kind).length;
  // The clipboard is out of date once the rows or the place change.
  useEffect(() => setCopied(null), [book]);
  if (!block) return null;
  const start = /^\d+$/.test(row) && Number(row) > 1 ? Number(row) : block.nextRow;
  const cell = `${colLetters(block.first)}${start}`;
  const room = roomAt(block, start);
  const copy = async () => {
    if (await session.copyRows(kind, start)) setCopied(start);
  };
  return (
    <section className="card copy-card" aria-label={TABLE_NAMES[kind]}>
      <h2>{TABLE_NAMES[kind]}</h2>
      {!ready && !left ? (
        <Mark ok>Every row is in Google.</Mark>
      ) : (
        <>
          <p>
            <strong>{plural(ready, 'row')}</strong> ready to copy
          </p>
          {left > 0 && (
            <p className="mark warn">
              <span aria-hidden="true">!</span>
              <span>
                {plural(left, 'more row')} {left === 1 ? 'needs' : 'need'} a category first, so that the rows stay in order.
              </span>
            </p>
          )}
          {ready > room && (
            <p className="mark warn">
              <span aria-hidden="true">!</span>
              <span>
                Row {block.below} has something else in it, so there’s only room for {plural(room, 'row')}. Move it further down in the sheet first.
              </span>
            </p>
          )}
          <ol className="steps">
            <li className={copied === null ? 'now' : undefined}>
              {left > 0 ? (
                <>
                  <button className="primary" onClick={toStatements}>
                    Finish the categories
                  </button>
                  {ready > 0 && (
                    <button className="link small" onClick={() => void copy()}>
                      Copy these anyway
                    </button>
                  )}
                </>
              ) : (
                <button className={copied === null ? 'primary' : ''} onClick={() => void copy()}>
                  {copied === null ? `Copy ${plural(ready, 'row')}` : 'Copy again'}
                </button>
              )}
            </li>
            <li className={copied === null ? 'later' : 'now'}>
              In the <strong>{book.google!.tab}</strong> tab, click cell <strong className="address">{cell}</strong> and press <kbd>Ctrl</kbd> <kbd>V</kbd>.
              <label className="small">
                First empty row
                <input
                  className="row-number"
                  inputMode="numeric"
                  value={row}
                  placeholder={String(block.nextRow)}
                  onChange={(e) => {
                    setRow(e.target.value.trim());
                    setCopied(null);
                  }}
                />
              </label>
            </li>
            <li className={copied === null ? 'later' : 'now'}>
              <button
                className={copied === null ? '' : 'primary'}
                disabled={copied === null}
                onClick={() => {
                  session.pasted(kind, start);
                  setRow('');
                }}
              >
                They’re in the sheet
              </button>
            </li>
          </ol>
        </>
      )}
    </section>
  );
}

/** A figure in Google, and the tool's own. */
function both(d: Difference): [string, string] {
  const how = d.detail ?? { sign: '$', digits: 2 };
  return d.google === null ? ['Empty', inDigits(d.tool, how)] : apart(d.google, d.tool, how);
}

function whyDifferent(d: Difference): string {
  if (d.google === null) return 'The cell is empty. Copy the formula from the month above it down.';
  if (d.odd) return `Its formula isn’t like the others in its column. Copy cell ${d.odd} and paste it there.`;
  if (d.doubledRows) return `Google has ${d.doubledRows.length === 1 ? 'a row' : 'rows'} twice: ${d.doubledRows.join(', ')}`;
  if (d.paidByCard) return `It was paid with ${TABLE_NAMES.card}, and the formula counts that as money in. The ${TABLE_NAMES.card} part needs a minus.`;
  return 'Check the formula in that cell, and the rows behind it.';
}

function CheckResult({ book, check, session }: { book: Book; check: SheetCheck; session: Session }) {
  const { months, unread } = check.comparison;
  const all = months.reduce((n, m) => n + m.checked, 0).toLocaleString('en-NZ');
  const differences = months.flatMap((m) => m.differences);
  const off = differences.filter((d) => !d.follows);
  const after = differences.length - off.length;
  const names = useMemo(() => namesOf(book), [book]);
  const had = (c: Clash, e: Clash['mine']) => typedAs(book, names, c, e) || 'nothing';
  return (
    <div className="check">
      {check.apart && <ApartList book={book} apart={check.apart} />}
      {check.notes && <NotesThere notes={check.notes} session={session} />}
      {check.apart && <p className="muted">And this is how the sums in Google’s copy compare with the tool’s own way of working them out:</p>}
      <p>
        {off.length ? (
          <Mark ok={false}>
            {plural(off.length, 'figure')} of {all} {off.length === 1 ? 'is' : 'are'} different in Google.
          </Mark>
        ) : (
          <Mark ok>
            All {all} figures are the same as in Google: every category, total and forecast, {book.plan.some((c) => c.detail) && 'what is behind them, '}and what everything is worth.
          </Mark>
        )}
      </p>
      {off.length > 0 && (
        <table className="rows">
          <thead>
            <tr>
              <th>Month</th>
              <th>Category</th>
              <th className="number">Google</th>
              <th className="number">This tool</th>
              <th>Why</th>
            </tr>
          </thead>
          <tbody>
            {off.map((d) => {
              const [google, tool] = both(d);
              return (
                <tr key={d.cell}>
                  <td>{monthLabel(d.month)}</td>
                  <td>
                    {d.name} <small className="muted">cell {d.cell}</small>
                  </td>
                  <td className="number">{google}</td>
                  <td className="number">{tool}</td>
                  <td>{whyDifferent(d)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {after > 0 && <p className="muted">{plural(after, 'total')} and forecasts that build on {off.length === 1 ? 'it' : 'them'} are different for the same reason.</p>}
      {unread.length > 0 && (
        <p>
          <Mark ok={false}>
            The tool can’t follow the {unread.length === 1 ? 'formula' : 'formulas'} in {plural(unread.length, 'cell')}, so {unread.length === 1 ? 'that figure wasn’t' : 'those figures weren’t'} compared: {unread.slice(0, 20).join(', ')}
            {unread.length > 20 && ' and more'}.
          </Mark>
        </p>
      )}
      <TabResult tabs={check.tabs} clashes={check.tabClashes} />
      {check.doubles.length > 0 && !off.length && <p className="muted">{plural(check.doubles.length, 'row')} in the sheet {check.doubles.length === 1 ? 'is' : 'are'} there twice, but no total counts them twice: {check.doubles.map((d) => d.row).join(', ')}.</p>}
      {check.gone > 0 && (
        <p>
          <Mark ok={false}>{plural(check.gone, 'row')} that you marked as pasted {check.gone === 1 ? 'isn’t' : 'aren’t'} in this copy, so {check.gone === 1 ? 'it is' : 'they are'} ready to copy again.</Mark>
        </p>
      )}
      {check.clashes.length > 0 && (
        <>
          <p>{plural(check.clashes.length, 'cell')} of Planning, Breakdowns or Holdings {check.clashes.length === 1 ? 'was' : 'were'} changed here and in Google. The tool uses Google’s now.</p>
          <ul className="changes">
            {check.clashes.slice(0, 100).map((c) => (
              <li key={`${c.when} ${c.key}`}>
                {c.name}, {span(c.when)}: you had {had(c, c.mine)} here, and Google has <strong>{had(c, c.google)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      {!check.apart && check.changed.length > 0 && (
        <>
          <p>{plural(check.changed.length, 'row')} had another category in Google. The tool uses Google’s now.</p>
          <ul className="changes">
            {check.changed.slice(0, 100).map(({ row, was }) => (
              <li key={row.id}>
                {dayLabel(row.date)} {row.date.slice(0, 4)}, {row.who}: {categoryLabel(was)} is now <strong>{categoryLabel(row.category)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      {!check.apart && check.added > 0 && <p className="muted">{plural(check.added, 'row')} in Google {check.added === 1 ? 'was' : 'were'} new to the tool.</p>}
    </div>
  );
}

const sameName = (a: string, b: string) => plainName(a).toLowerCase() === plainName(b).toLowerCase();

/** How long ago a file can have been downloaded to be offered for a workbook whose name the tool doesn't know yet. */
const A_DAY = 86_400_000;

/**
 * One of the workbooks to load a copy of. The newest one in Downloads is offered when it is newer than the one in use.
 * `file` is what its last copy was called. Without one, it can be any but these `others`.
 */
function FreshCopy({ state, session, file, made, question, about, others, isCompared }: { state: State; session: Session; isCompared: boolean; file?: string; made: number; question: string; about: ReactNode; others: string[] }) {
  const [newest, setNewest] = useState<FileInfo | null>(null);
  useEffect(() => {
    // Another sheet can have been downloaded since.
    const isIt = (f: FileInfo) => (file ? sameName(f.name, file) : f.modified > Date.now() - A_DAY && !others.some((o) => sameName(f.name, o)));
    const find = () => session.computer.downloads().then((all) => setNewest(all.find(isIt) ?? null), () => setNewest(null));
    void find();
    window.addEventListener('focus', find);
    return () => window.removeEventListener('focus', find);
  }, [session, file, others]);
  const isNew = newest && newest.modified > made;
  return (
    <>
      <p>{about}</p>
      <div className="actions">
        {isNew && (
          <button className="primary" disabled={!!state.busy} onClick={() => void session.loadSheet(newest)}>
            {isCompared ? 'Compare' : 'Load'} {newest.name}, saved {when(newest.modified)}
          </button>
        )}
        <button
          disabled={!!state.busy}
          onClick={async () => {
            const f = await session.computer.chooseFile(question, 'spreadsheet');
            if (f) await session.loadSheet(f);
          }}
        >
          {isNew ? 'Choose another file' : 'Choose the file'}
        </button>
      </div>
    </>
  );
}

export function Google({ state, session, toStatements, toSettings }: { state: State; session: Session; toStatements: () => void; toSettings: () => void }) {
  const { book, check, busy, looked } = state;
  const leads = leadsOf(book);
  const isCompared = isOnlyCompared(book);
  const loaded = book.google ? Date.parse(book.google.loaded) : 0;
  const paste = useMemo(() => planForGoogle(book), [book]);
  const worth = useMemo(() => holdingsForGoogle(book), [book]);
  const tabs = useMemo(() => tabsForGoogle(book), [book]);
  const news = useMemo(() => planNews(book), [book]);
  const titles = useMemo(() => titlesOf(book.workbooks), [book.workbooks]);
  const others = useMemo(() => book.workbooks.flatMap((w) => {
    const changes = tabsForGoogle(inside(book, w.key)!);
    return changes ? [{ key: w.key, changes }] : [];
  }), [book]);
  const looks = useMemo(() => [...ownLooks(book), ...book.workbooks.flatMap((w) => ownLooks(w).map((l) => ({ ...l, tab: `${l.tab} in ${titles.get(w.key)}` })))], [book, titles]);
  const files = useMemo(() => [book.google?.file, ...book.workbooks.map((w) => w.file)].filter((f) => f !== undefined), [book.google?.file, book.workbooks]);
  const numberOf = (is: 'worth' | 'tabs' | 'others' | 'fresh') => 2 + (paste ? 1 : 0) + (is !== 'worth' && worth ? 1 : 0) + ((is === 'others' || is === 'fresh') && tabs ? 1 : 0) + (is === 'fresh' ? others.length : 0);

  return (
    <div className="screen google">
      <header className="screen-head">
        <h1>Google</h1>
      </header>
      <p className="muted">
        {leads === 'google'
          ? 'Google leads. New rows go there, and a fresh copy that comes back replaces what is here.'
          : leads === 'tool'
            ? 'The tool leads, and Google is a backup. What is new here can be pasted there, and a copy of it is only compared: nothing here changes by it.'
            : 'The tool is on its own, so none of this has to be done. It is here for when you want to go back.'}{' '}
        <button className="link small" onClick={toSettings}>
          Change which one leads
        </button>
      </p>

      <h2 className="section">1. Copy the new rows into your sheet</h2>
      {book.google ? (
        <div className="table-cards">
          {KINDS.map((k) => (
            <CopyCard key={k} book={book} kind={k} session={session} toStatements={toStatements} />
          ))}
        </div>
      ) : (
        <p>Load a copy of your sheet first, so the tool knows its columns.</p>
      )}

      {paste && (
        <>
          <h2 className="section">2. Copy your planning changes</h2>
          <PlanChanges book={book} paste={paste} session={session} />
        </>
      )}
      {news && <PlanDifferences news={news} />}
      {worth && (
        <>
          <h2 className="section">{numberOf('worth')}. Copy your holdings</h2>
          <HoldingChanges paste={worth} session={session} />
        </>
      )}

      {tabs && (
        <>
          <h2 className="section">{numberOf('tabs')}. Copy your changes in other tabs</h2>
          <TabChanges paste={tabs} session={session} />
        </>
      )}

      {others.map(({ key, changes }, i) => (
        <Fragment key={key}>
          <h2 className="section">
            {numberOf('others') + i}. Copy your changes in {titles.get(key)}
          </h2>
          <TabChanges paste={changes} session={session} />
        </Fragment>
      ))}

      {looks.length > 0 && <LooksHere all={looks} />}

      <h2 className="section">{numberOf('fresh')}. {isCompared ? 'Compare with a fresh copy' : 'Load a fresh copy and compare'}</h2>
      <section className="card">
        <FreshCopy
          state={state}
          session={session}
          isCompared={isCompared}
          file={book.google?.file}
          made={loaded}
          question="Choose a copy of your Google sheet"
          others={files}
          about={
            <>
              In Google Sheets, choose <strong>File</strong>, <strong>Download</strong>, <strong>Microsoft Excel (.xlsx)</strong>.
              {book.google && <span className="muted"> The last one was {book.google.file}, {isCompared ? 'seen' : 'loaded'} {when(loaded)}.</span>}
            </>
          }
        />
        {busy && <p className="muted">{busy}</p>}
        {check && <CheckResult book={book} check={check} session={session} />}
        {check?.apart && looked[''] && <UseGoogles key={check.file} file={looked['']} n={countApart(check.apart)} busy={!!busy} session={session} />}
      </section>
      {state.app.workbooks.filter((w) => w.key).map((w) => {
        const its = workbookIn(book, w.key);
        const result = state.checks[w.key];
        const title = titles.get(w.key) ?? 'Another workbook';
        return (
          <section key={w.key} className="card" aria-label={title}>
            <h2>{title}</h2>
            <FreshCopy
              state={state}
              session={session}
              isCompared={isCompared && !!its}
              file={its?.file ?? w.from?.file}
              made={its ? Date.parse(its.made) : 0}
              question="Choose a copy of the workbook"
              others={files}
              about={
                its ? (
                  <>
                    Your app reads this workbook too. <span className="muted">The copy in use is {its.file}, saved {when(Date.parse(its.made))}.</span>
                  </>
                ) : (
                  <>
                    Your app also reads {workbookWords(w)}. Load a copy of it, and it gets its own button in the menu, with all of its tabs.
                  </>
                )
              }
            />
            {result && (
              <div className="check">
                {result.apart && (result.apart.length ? <TabsApart tabs={result.apart} where={title} /> : <Mark ok>Google has nothing that is different here.</Mark>)}
                <TabResult tabs={result.tabs} clashes={result.clashes} where={title} />
                {result.apart && looked[w.key] && <UseGoogles key={result.file} file={looked[w.key]} n={result.apart.length} where={title} busy={!!busy} session={session} />}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
