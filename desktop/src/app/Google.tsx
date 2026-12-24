import { useEffect, useMemo, useState } from 'react';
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
import { colLetters } from '../model/xlsx';
import { categoryLabel } from './categories';
import { apart, inDigits, plural, when } from './format';
import { typedAs } from './formulaWords';
import { HoldingChanges } from './HoldingsToGoogle';
import { Mark } from './parts';
import { span } from './Paste';
import { PlanChanges, PlanDifferences } from './PlanToGoogle';
import type { Session, SheetCheck, State } from './session';
import { TabChanges, TabResult } from './TabsToGoogle';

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

function CheckResult({ book, check }: { book: Book; check: SheetCheck }) {
  const { months, unread } = check.comparison;
  const all = months.reduce((n, m) => n + m.checked, 0).toLocaleString('en-NZ');
  const differences = months.flatMap((m) => m.differences);
  const off = differences.filter((d) => !d.follows);
  const after = differences.length - off.length;
  const names = useMemo(() => namesOf(book), [book]);
  const had = (c: Clash, e: Clash['mine']) => typedAs(book, names, c, e) || 'nothing';
  return (
    <div className="check">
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
      {check.changed.length > 0 && (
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
      {check.added > 0 && <p className="muted">{plural(check.added, 'row')} in Google {check.added === 1 ? 'was' : 'were'} new to the tool.</p>}
    </div>
  );
}

/** A name without the number that a browser puts behind it when there is a file with that name already. */
const plainName = (file: string) => file.replace(/( ?\(\d+\))?\.xlsx$/i, '').toLowerCase();

export function Google({ state, session, toStatements }: { state: State; session: Session; toStatements: () => void }) {
  const { book, check, busy } = state;
  const [newest, setNewest] = useState<FileInfo | null>(null);
  const last = book.google?.file;
  useEffect(() => {
    // Another sheet can have been downloaded since, such as the one with your shares.
    const find = () => session.computer.downloads().then((all) => setNewest((last ? all.find((f) => plainName(f.name) === plainName(last)) : all[0]) ?? null), () => setNewest(null));
    void find();
    window.addEventListener('focus', find);
    return () => window.removeEventListener('focus', find);
  }, [session, last]);
  const loaded = book.google ? Date.parse(book.google.loaded) : 0;
  const isNew = newest && newest.modified > loaded;
  const paste = useMemo(() => planForGoogle(book), [book]);
  const worth = useMemo(() => holdingsForGoogle(book), [book]);
  const tabs = useMemo(() => tabsForGoogle(book), [book]);
  const news = useMemo(() => planNews(book), [book]);
  const numberOf = (is: 'worth' | 'tabs' | 'fresh') => 2 + (paste ? 1 : 0) + (is !== 'worth' && worth ? 1 : 0) + (is === 'fresh' && tabs ? 1 : 0);

  return (
    <div className="screen google">
      <header className="screen-head">
        <h1>Google</h1>
      </header>
      <p className="muted">Google Sheets is still your master. New rows go there, and a fresh copy comes back so the two can be compared.</p>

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

      <h2 className="section">{numberOf('fresh')}. Load a fresh copy and compare</h2>
      <section className="card">
        <p>
          In Google Sheets, choose <strong>File</strong>, <strong>Download</strong>, <strong>Microsoft Excel (.xlsx)</strong>.
          {book.google && <span className="muted"> The copy in use is {book.google.file}, loaded {when(loaded)}.</span>}
        </p>
        <div className="actions">
          {isNew && (
            <button className="primary" disabled={!!busy} onClick={() => void session.loadSheet(newest)}>
              Load {newest.name}, saved {when(newest.modified)}
            </button>
          )}
          <button
            disabled={!!busy}
            onClick={async () => {
              const f = await session.computer.chooseFile('Choose a copy of your Google sheet', 'spreadsheet');
              if (f) await session.loadSheet(f);
            }}
          >
            {isNew ? 'Choose another file' : 'Choose the file'}
          </button>
          {busy && <span className="muted">{busy}</span>}
        </div>
        {check && <CheckResult book={book} check={check} />}
      </section>
    </div>
  );
}
