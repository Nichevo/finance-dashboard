import { useEffect, useMemo, useRef, useState } from 'react';
import { bookWith, notInStatements, withGuesses } from '../model/akahu';
import { checkAccount, checkWise, rowMonth, spent, type Book, type Gap, type Txn } from '../model/book';
import { leadsOf } from '../model/leads';
import { addMonths, dayLabel, monthLabel } from '../model/dates';
import { readyForGoogle, waiting } from '../model/googleSync';
import type { Part } from '../model/split';
import { KINDS, TABLE_NAMES, type Kind } from '../model/statements';
import { matcherFor, type Matcher } from '../model/suggest';
import { catKey } from '../model/text';
import { monthSpan, type TableNews } from '../model/work';
import { allNames, categoryLabel, type CategoryName } from './categories';
import { CategoryInput } from './CategoryInput';
import { Different } from './Different';
import { dayRange, money, plural } from './format';
import { MonthPanel } from './MonthPanel';
import { Amount, Dialog, Mark, Payee, placeOf, RowTable } from './parts';
import { RowsDialog } from './RowsDialog';
import { NotFinal } from './NotFinal';
import type { Session, State } from './session';
import { SplitDialog } from './SplitDialog';

const byDate = (a: Txn, b: Txn) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/** Gaps this old are listed, but they don't count as something to fix now. */
const RECENT_GAPS = 12;

const gapText = (g: Gap) => {
  const years = g.from.slice(0, 4) === g.to.slice(0, 4) ? [`${dayLabel(g.from)}`, `${dayLabel(g.to)} ${g.to.slice(0, 4)}`] : [`${dayLabel(g.from)} ${g.from.slice(0, 4)}`, `${dayLabel(g.to)} ${g.to.slice(0, 4)}`];
  return `between ${years[0]} and ${years[1]}`;
};

function BalanceLine({ book, kind, newest }: { book: Book; kind: Kind; newest: string }) {
  const [open, setOpen] = useState(false);
  if (kind === 'card') return <span className="muted">Card files don’t have a balance to check.</span>;
  const checks = kind === 'account' ? [checkAccount(book)].filter((c) => c !== null) : checkWise(book);
  if (!checks.length) return <span className="muted">No balance to check yet.</span>;
  const since = addMonths(newest.slice(0, 7) || '2000-01', -RECENT_GAPS);
  const gaps = checks.flatMap((c) => c.gaps.map((g) => ({ ...g, currency: c.currency })));
  const now = gaps.filter((g) => g.to.slice(0, 7) >= since);
  const older = gaps.filter((g) => g.to.slice(0, 7) < since);
  const [first] = checks;
  return (
    <>
      {now.map((g) => (
        <Mark key={`${g.currency}${g.from}`} ok={false}>
          {kind === 'wise' ? `${g.currency} rows` : 'Rows'} are missing, or in twice, {gapText(g)}
          {g.moved !== null && ` (${money(Math.abs(g.moved))})`}.
        </Mark>
      ))}
      {!now.length &&
        (kind === 'wise' ? (
          <Mark ok>Every balance follows on from the one before.</Mark>
        ) : first.compared ? (
          <Mark ok>
            Matches the bank: {money(first.balance)} on {dayLabel(first.asOf)}.
          </Mark>
        ) : (
          <span className="muted">The balance can be checked from the second statement on.</span>
        ))}
      {older.length > 0 && (
        <>
          <button className="link small" onClick={() => setOpen(!open)} aria-expanded={open}>
            {plural(older.length, 'older gap')}
          </button>
          {open && (
            <ul className="gaps">
              {older.map((g) => (
                <li key={`${g.currency}${g.from}`}>
                  {g.currency} {gapText(g)}
                  {g.moved !== null && `: ${money(Math.abs(g.moved))}`}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function TableCard({ book, kind, news }: { book: Book; kind: Kind; news?: TableNews }) {
  const newest = useMemo(() => book.rows.reduce((d, r) => (r.kind === kind && r.date > d ? r.date : d), ''), [book.rows, kind]);
  const account = kind === 'wise' ? '' : ([...book.statements].reverse().find((s) => s.kind === kind)?.account ?? '');
  return (
    <section className={news?.fresh ? 'card table-card new' : 'card table-card'} aria-label={TABLE_NAMES[kind]}>
      <h2>
        {TABLE_NAMES[kind]} {account && <small className="muted">ends {account}</small>}
      </h2>
      {news?.fresh ? (
        <p>
          <strong>{plural(news.fresh, 'new row')}</strong>, {dayRange(news.from, news.to)}
          {news.known > 0 && <small className="muted">{plural(news.known, 'other')} in the {news.files.length > 1 ? 'files' : 'file'} {news.known === 1 ? 'is' : 'are'} here already</small>}
        </p>
      ) : (
        <p>
          {newest ? (
            <>
              Up to <strong>{dayLabel(newest)} {newest.slice(0, 4)}</strong>
            </>
          ) : (
            'No rows yet'
          )}
        </p>
      )}
      <div className="balance">
        <BalanceLine book={book} kind={kind} newest={newest} />
      </div>
    </section>
  );
}

/** The rows that need you: up to three guesses each, and a box to find another. */
function ToSettle({ book, rows, matcher, names, onChoose, onSplit }: { book: Book; rows: Txn[]; matcher: Matcher; names: CategoryName[]; onChoose: (id: string, category: string) => void; onSplit: (id: string, parts: Part[]) => void }) {
  const [splitting, setSplitting] = useState<Txn | null>(null);
  const boxes = useRef(new Map<string, HTMLInputElement>());
  const upNext = useRef<string[]>([]);
  const suggestions = useMemo(() => new Map(rows.map((r) => [r.id, matcher.suggest(r)])), [rows, matcher]);
  // After a choice the row goes away, so go on to the next one that is still here.
  useEffect(() => {
    const id = upNext.current.find((x) => boxes.current.has(x));
    if (id) boxes.current.get(id)!.focus();
    upNext.current = [];
  }, [rows]);
  const pick = (i: number, category: string) => {
    upNext.current = [...rows.slice(i + 1), ...rows.slice(0, i).reverse()].map((r) => r.id);
    onChoose(rows[i].id, category);
  };
  return (
    <ol className="to-settle">
      {rows.map((r, i) => {
        const s = suggestions.get(r.id)!;
        return (
          <li key={r.id}>
            <span className="date">{dayLabel(r.date)}</span>
            <Payee row={r}>{[TABLE_NAMES[r.kind], r.note, s.why].filter(Boolean).join(' · ')}</Payee>
            <Amount row={r} />
            <span className="choices">
              {s.guesses.map((g, n) => (
                <button key={g} className={n ? 'chip' : 'chip first'} tabIndex={-1} onClick={() => pick(i, g)}>
                  {categoryLabel(g)}
                  {!n && <kbd aria-hidden="true">↵</kbd>}
                </button>
              ))}
              <CategoryInput
                inputRef={(el) => {
                  if (el) boxes.current.set(r.id, el);
                  else boxes.current.delete(r.id);
                }}
                autoFocus={i === 0}
                guesses={s.guesses}
                names={names}
                label={`Category for ${r.who}, ${dayLabel(r.date)}`}
                placeholder={s.guesses.length ? 'Something else' : 'Type a category'}
                onPick={(c) => pick(i, c)}
              />
              <button className="link small" tabIndex={-1} onClick={() => setSplitting(r)}>
                Split
              </button>
            </span>
          </li>
        );
      })}
      {splitting && <SplitDialog book={book} row={splitting} names={names} onSplit={onSplit} onClose={() => setSplitting(null)} />}
    </ol>
  );
}

function PasteDialog({ onAdd, onClose }: { onAdd: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  return (
    <Dialog title="Paste statement rows" onClose={onClose}>
      <p>Paste the whole download here, with the row of column names. Rows that are here already are skipped.</p>
      <textarea autoFocus rows={10} value={text} onChange={(e) => setText(e.target.value)} aria-label="Statement text" spellCheck={false} />
      <footer>
        <button
          className="primary"
          disabled={!text.trim()}
          onClick={() => {
            onAdd(text);
            onClose();
          }}
        >
          Read the rows
        </button>
      </footer>
    </Dialog>
  );
}

type Tab = 'todo' | 'filled' | 'all' | 'akahu';
const MOST_ROWS = 400;

export function Statements({ state, session, month, setMonth, toGoogle }: { state: State; session: Session; month: string; setMonth: (m: string) => void; toGoogle: () => void }) {
  const { book, news } = state;
  const names = useMemo(() => allNames(book), [book]);
  const matcher = useMemo(() => matcherFor(book), [book]);
  const todo = useMemo(() => waiting(book).sort(byDate), [book]);
  const leads = leadsOf(book);
  // Nothing goes to Google any more once the tool is on its own, so then they are only new for a while.
  const recent = `${addMonths(session.today().slice(0, 7), -1)}-01`;
  const filled = useMemo(() => book.rows.filter((r) => r.by === 'tool' && !r.sheetRow && (leads !== 'alone' || r.date >= recent)).sort(byDate), [book, leads, recent]);
  const ready = KINDS.reduce((n, k) => n + readyForGoogle(book, k).length, 0);
  const span = useMemo(() => monthSpan(book), [book]);
  const [chosen, setTab] = useState<Tab | null>(null);
  const [find, setFind] = useState('');
  const [pasting, setPasting] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const { is: akahu } = state.akahu;
  const isShown = !!akahu?.key && akahu.choices.rows && Object.keys(akahu.choices.accounts).length > 0;
  const notFinal = useMemo(() => (akahu && isShown ? withGuesses(notInStatements(book, akahu), akahu, matcher) : []), [akahu, isShown, book, matcher]);
  const tab = chosen && (chosen !== 'akahu' || isShown) ? chosen : todo.length ? 'todo' : filled.length ? 'filled' : 'all';
  /** With the rows that aren't final, a month can be added up before its statements are there. */
  const soFar = useMemo(() => (tab === 'akahu' ? bookWith(book, notFinal) : book), [tab, book, notFinal]);
  const lastMonth = notFinal[0] ? rowMonth(notFinal[0]) : month;

  const all = useMemo(() => {
    const words = catKey(find).split(' ').filter(Boolean);
    const list = words.length
      ? book.rows.filter((r) => {
          const text = catKey(`${r.who} ${r.note} ${r.category ?? ''} ${Math.abs(spent(r)).toFixed(2)} ${r.date}`);
          return words.every((w) => text.includes(w));
        })
      : book.rows.filter((r) => rowMonth(r) === month);
    return list.sort((a, b) => byDate(b, a));
  }, [book.rows, find, month]);

  const choose = (id: string, category: string) => session.choose(id, category);
  const splitUp = (id: string, parts: Part[]) => session.split(id, parts);
  const waitingHere = todo.filter((r) => rowMonth(r) === month).length;
  const tabs: [Tab, string, number][] = [
    ['todo', 'Needs a category', todo.length],
    ['filled', 'Filled in for you', filled.length],
    ['all', 'All rows', all.length],
    ...(isShown ? [['akahu', 'Not final', notFinal.length] as [Tab, string, number]] : []),
  ];

  return (
    <div className="screen statements">
      <header className="screen-head">
        <div className="month-switch">
          <button className="plain" onClick={() => setMonth(addMonths(month, -1))} disabled={!span || month <= span.first} aria-label="Month before">
            ‹
          </button>
          <h1>{monthLabel(month)}</h1>
          <button className="plain" onClick={() => setMonth(addMonths(month, 1))} disabled={!span || month >= span.last} aria-label="Month after">
            ›
          </button>
        </div>
        <div className="actions">
          <button onClick={() => void session.addFile()}>Choose a file</button>
          <button onClick={() => setPasting(true)}>Paste rows</button>
          <button onClick={() => void session.look()} disabled={state.looking}>
            {state.looking ? 'Looking…' : 'Look for new files'}
          </button>
        </div>
      </header>

      {state.trouble.length > 0 && (
        <div className="notice warn" role="alert">
          <strong>Some statements couldn’t be read.</strong>
          <ul>
            {state.trouble.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}
      {news && (
        <div className="notice news">
          <span>
            <strong>{plural(news.fresh, 'new row')}</strong> in your statement files.
            {news.problems.length > 0 && <small>{news.problems.map((p) => `${p.file}: ${p.text}`).join(' ')}</small>}
          </span>
          <button className="primary" onClick={() => session.add()} autoFocus>
            Add {plural(news.fresh, 'row')}
          </button>
        </div>
      )}

      <div className="table-cards">
        {KINDS.map((k) => (
          <TableCard key={k} book={book} kind={k} news={news?.tables.find((t) => t.kind === k)} />
        ))}
      </div>

      <div className="columns">
        <section className="card work">
          <nav className="tabs" role="tablist">
            {tabs.map(([id, label, n]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                {label} <span className={id === 'todo' && n ? 'count hot' : 'count'}>{n.toLocaleString('en-NZ')}</span>
              </button>
            ))}
            {tab === 'all' && <input type="search" className="find" placeholder="Find in every month" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find rows in every month" />}
          </nav>

          {tab === 'todo' &&
            (todo.length ? (
              <>
                <p className="hint">
                  <kbd>↵</kbd> takes the first guess. Or type a few letters to find another category.
                </p>
                <ToSettle book={book} rows={todo} matcher={matcher} names={names} onChoose={choose} onSplit={splitUp} />
              </>
            ) : (
              <div className="done">
                <p>
                  <strong>Every row has a category.</strong>
                  {filled.length > 0 && ` ${plural(filled.length, 'was', 'were')} filled in for you, so have a quick look at those${leads === 'alone' ? '' : ' before they go to Google'}.`}
                </p>
                <div className="actions">
                  {filled.length > 0 && <button onClick={() => setTab('filled')}>Look them over</button>}
                  {ready > 0 && leads !== 'alone' && (
                    <button className="primary" onClick={toGoogle}>
                      Copy {plural(ready, 'row')} for Google
                    </button>
                  )}
                </div>
              </div>
            ))}

          {tab === 'filled' &&
            (filled.length ? (
              <RowTable book={book} rows={filled} names={names} onChoose={choose} onSplit={splitUp} last="Why" lastFor={(r) => <small>{matcher.suggest(r).why}</small>} />
            ) : (
              <p className="done">Nothing to look over. New rows that were filled in for you show up here {leads === 'alone' ? 'for a month or two' : 'until they’re in Google'}.</p>
            ))}

          {tab === 'akahu' && <NotFinal rows={notFinal} state={state} session={session} />}

          {tab === 'all' &&
            (all.length ? (
              <>
                <RowTable book={book} rows={all.slice(0, MOST_ROWS)} names={names} onChoose={choose} onSplit={splitUp} last="Where" lastFor={(r) => <small>{placeOf(r)}</small>} years={!!find} />
                {all.length > MOST_ROWS && <p className="hint">The newest {MOST_ROWS} of {all.length.toLocaleString('en-NZ')} rows. Type more to narrow it down.</p>}
              </>
            ) : (
              <p className="done">{find ? 'No rows match that.' : `No rows in ${monthLabel(month)} yet.`}</p>
            ))}
        </section>

        <div className="beside-rows">
          <Different book={soFar} month={tab === 'akahu' ? lastMonth : month} />
          {tab === 'akahu' ? (
            <MonthPanel book={soFar} month={lastMonth} waiting={soFar.rows.filter((r) => r.category === undefined && rowMonth(r) === lastMonth).length} note="With the rows that aren’t final" />
          ) : (
            <MonthPanel book={book} month={month} waiting={waitingHere} onOpen={setOpen} />
          )}
        </div>
      </div>

      {pasting && <PasteDialog onAdd={(t) => session.addText(t)} onClose={() => setPasting(false)} />}
      {open && <RowsDialog book={book} column={{ key: catKey(open), name: open }} when={month} names={names} onChoose={choose} onSplit={splitUp} onClose={() => setOpen(null)} />}
    </div>
  );
}
