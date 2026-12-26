/** What goes beside the tab with the app's settings: what is wrong with them, and what the row that is selected means and finds. */
import { Fragment, useId, useMemo, useState } from 'react';
import { CONFIG_TAB } from '../../../src/config/appConfig';
import type { Book } from '../model/book';
import type { AppPart } from '../model/forApp';
import { monthLabel } from '../model/dates';
import { addToApp, notInApp } from '../model/settingsAdd';
import { columnsToChoose, columnsUsed, entryFor, findsIn, tabsFor, toColumn, troublesIn, viewOf, type Finds, type SettingsView, type Trouble } from '../model/settingsCheck';
import { KIND_HELP, settingHelp } from '../model/settingsHelp';
import type { Calc } from '../model/sheetCalc';
import { enterCells, type TabEntry } from '../model/tabEdit';
import type { Tab } from '../model/tabs';
import { dollars, list, plural } from './format';
import type { Session } from './session';
import type { Mark } from './thingWords';

/** How many of them there are before the others are asked for. */
const LISTED = 6;
const titled = (column: string) => `${column[0].toUpperCase()}${column.slice(1)}`;

/** The settings, and everything about them that isn't right. Null for any other tab. */
export function useAppSettings(book: Book, part: AppPart | null, tab: Tab) {
  const view = useMemo(() => (part && tab.name === CONFIG_TAB ? viewOf(part) : null), [part, tab.name]);
  const troubles = useMemo(() => (view ? troublesIn(book, view) : []), [book, view]);
  const marks = useMemo(() => view && { col: view.at.key || undefined, by: new Map(troubles.map((t): [number, Mark] => [t.row, { className: t.isNote ? 'unknown' : 'over', title: t.says }])) }, [view, troubles]);
  return view && { view, troubles, marks };
}

interface Props {
  book: Book;
  view: SettingsView;
  troubles: Trouble[];
  calc: Calc;
  session: Session;
  /** The row that is selected. */
  row: number;
  onGo: (row: number) => void;
}

export function AppSettings({ book, view, troubles, calc, session, row, onGo }: Props) {
  const type = (entries: TabEntry[], what: string) => session.plan((b) => enterCells(b, CONFIG_TAB, entries), `changing ${what} in ${CONFIG_TAB}`);
  const all = <Overview key="all" {...{ book, view, troubles, session, onGo }} onFix={type} />;
  const one = <OneRow key={row} {...{ book, view, calc, row }} troubles={troubles.filter((t) => t.row === row)} onType={type} />;
  // Whoever selects a row wants to know about that one first.
  return <>{row === 1 ? [all, one] : [one, all]}</>;
}

/** Those that say the same, such as for every list of a workbook, are said once. */
function together(troubles: Trouble[]): [Trouble, ...Trouble[]][] {
  const by = new Map<string, [Trouble, ...Trouble[]]>();
  for (const t of troubles) {
    const key = t.fixes ? `${t.row} ${t.says}` : t.says;
    const same = by.get(key);
    if (same) same.push(t);
    else by.set(key, [t]);
  }
  return [...by.values()];
}

function Overview({ book, view, troubles, session, onGo, onFix }: Pick<Props, 'book' | 'view' | 'troubles' | 'session' | 'onGo'> & { onFix: (entries: TabEntry[], what: string) => void }) {
  const [isAll, setAll] = useState(false);
  const { config, part } = view;
  const fresh = useMemo(() => notInApp(book, view), [book, view]);
  const [columns, lists] = [Object.keys(config.fields).length, new Set(config.datasets.map((d) => d.key)).size];
  const [found, read] = [Object.keys(part.sheet.found).length, Object.keys(part.sheet.datasets).length];
  const said = together(troubles);
  return (
    <section className="card graph app-settings">
      <h2>What the app finds</h2>
      <p>
        The app goes by these rows. It finds <strong>{found === columns ? `all ${plural(columns, 'column')}` : `${found} of the ${plural(columns, 'column')}`}</strong> and <strong>{read === lists ? `all ${plural(lists, 'list')}` : `${read} of the ${plural(lists, 'list')}`}</strong> that they name{said.length ? '.' : ', and nothing is wrong with them.'}
      </p>
      {said.length > 0 && (
        <ul className="troubles">
          {(isAll ? said : said.slice(0, LISTED)).map((same, i) => (
            <li key={`${same[0].row} ${i}`} className={same[0].isNote ? 'note' : undefined}>
              {same.map((t, n) => (
                <Fragment key={t.row}>
                  {n > 0 && ', '}
                  <button className="name" title={`Go to row ${t.row}`} onClick={() => onGo(t.row)}>
                    {t.name || `Row ${t.row}`}
                    {same.length === 1 && <small className="muted"> row {t.row}</small>}
                  </button>
                </Fragment>
              ))}
              <Says trouble={same[0]} onFix={onFix} />
            </li>
          ))}
        </ul>
      )}
      {said.length > LISTED && (
        <button className="link small" onClick={() => setAll(!isAll)}>
          {isAll ? `Only the first ${LISTED}` : `Show all ${said.length}`}
        </button>
      )}
      {fresh.length > 0 && (
        <>
          <p>New in this tool, and not in the app yet:</p>
          <ul className="fresh">
            {fresh.map((c) => (
              <li key={c.key}>
                <span>{c.name}</span>
                <button className="small" onClick={() => session.plan((b) => addToApp(b, view, c.key), `adding ${c.name} to the app`, `The app shows ${c.name} from its next copy on.`)}>
                  Add it to the app
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Says({ trouble: { says, fixes, name }, onFix }: { trouble: Trouble; onFix: (entries: TabEntry[], what: string) => void }) {
  return (
    <p>
      {says}
      {fixes && (
        <>
          {' '}
          Is it{' '}
          {fixes.map((f, i) => (
            <span key={f.says}>
              {i > 0 && (i === fixes.length - 1 ? ' or ' : ', ')}
              <button className="link" onClick={() => onFix(f.entries, name)}>
                {f.says}
              </button>
            </span>
          ))}
          ?
        </>
      )}
    </p>
  );
}

const amount = (n: number | string) => (typeof n === 'number' ? dollars(n) : `“${n}”`);

/** What a row finds, in words. */
function Finding({ finds, over }: { finds: Finds; over?: string }) {
  if (finds.is === 'column') {
    return (
      <p>
        It finds <strong>{finds.name}</strong> in {finds.tab}
        {finds.letters ? <>, column {finds.letters}</> : ', which isn’t in Google yet'}.{finds.now !== undefined && over && ` In ${monthLabel(over)} that has ${amount(finds.now)}.`}
      </p>
    );
  }
  if (finds.is === 'list') {
    return (
      <p>
        It finds <strong>{plural(finds.rows, 'row')}</strong> in {finds.range} of {finds.tab}
        {finds.heads.length > 0 && <>, under {list(finds.heads.length > 6 ? [...finds.heads.slice(0, 5), `${finds.heads.length - 5} more`] : finds.heads)}</>}.
      </p>
    );
  }
  const text = finds.parts.map((p, i) => `${p.sign < 0 ? (i ? ' − ' : '−') : i ? ' + ' : ''}${p.name}`).join('');
  return (
    <p>
      It is <strong>{text}</strong>.{finds.now !== undefined && over && ` In ${monthLabel(over)} that comes to ${amount(finds.now)}.`}
    </p>
  );
}

function OneRow({ book, view, calc, row, troubles, onType }: Pick<Props, 'book' | 'view' | 'troubles' | 'calc' | 'row'> & { onType: (entries: TabEntry[], what: string) => void }) {
  const r = view.rows.find((x) => x.row === row);
  const finds = useMemo(() => findsIn(book, view, row, calc), [book, view, row, calc]);
  const id = useId();
  if (row === 1) {
    return (
      <section className="card graph app-settings">
        <h2>How these rows work</h2>
        <p>Each row tells the app one thing: where a column or a list is, or how to show it. Type says which kind of row it is. Select a row to see what it means and what it finds.</p>
        <p>What you change here counts in this tool straight away, and in the app from its next copy on.</p>
      </section>
    );
  }
  if (!r) {
    return (
      <section className="card graph app-settings">
        <h2>Row {row}</h2>
        <p>This row says nothing to the app. A row that starts with # is only for you.</p>
        <label className="beside" htmlFor={id}>
          Make it
          <select id={id} value="" onChange={(e) => onType(entryFor(view, row, 'type', e.target.value), `row ${row}`)}>
            <option value="" disabled>
              Choose what it is for
            </option>
            {Object.entries(KIND_HELP).map(([kind, h]) => (
              <option key={kind} value={kind}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
      </section>
    );
  }
  const kind = KIND_HELP[r.type];
  const help = r.type === 'setting' ? settingHelp(r.key) : undefined;
  const what = r.label || r.key || `row ${row}`;
  const isColumn = r.type === 'field';
  const columns = isColumn ? columnsToChoose(book, view.part, r.tab) : [];
  const own = view.config.fields[r.key];
  const its = isColumn && own && view.part.sheet.found[r.key] && finds?.is === 'column' ? columns.find((c) => c.name === finds.name && c.letters === finds.letters) : undefined;
  const tabs = isColumn || r.type === 'dataset' ? tabsFor(book, isColumn ? '' : r.value) : [];
  return (
    <section className="card graph app-settings">
      <h2>{what}</h2>
      <p>
        {kind ? (
          <>
            <strong>{kind.name}.</strong> {help ? `${help.says}.${help.usual ? ` Without this row it is ${help.usual}.` : ''}` : kind.says}
          </>
        ) : (
          'The app has no rows of this type.'
        )}
      </p>
      {troubles.map((t, i) => (
        <div key={i} className={t.isNote ? 'trouble note' : 'trouble'}>
          <Says trouble={t} onFix={onType} />
        </div>
      ))}
      {finds && <Finding finds={finds} over={book.google?.plan?.over} />}
      {tabs.length > 0 && (
        <div className="chosen">
          <label htmlFor={`${id}t`}>Tab</label>
          <select id={`${id}t`} value={tabs.includes(r.tab) ? r.tab : ''} onChange={(e) => onType(entryFor(view, row, 'tab', e.target.value), what)}>
            {!tabs.includes(r.tab) && <option value="">{r.tab || 'Choose a tab'}</option>}
            {tabs.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          {columns.length > 0 && (
            <>
              <label htmlFor={`${id}c`}>Column</label>
              <select id={`${id}c`} value={its?.col ?? ''} onChange={(e) => onType(toColumn(book, view, r, r.tab, Number(e.target.value)), what)}>
                {!its && <option value="">{r.header || 'Choose a column'}</option>}
                {columns.map((c) => (
                  <option key={c.col} value={c.col}>
                    {c.letters ? `${c.letters}  ${c.name}` : `${c.name} (not in Google yet)`}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      )}
      {kind && (
        <dl>
          {columnsUsed(r.type).map((c) => (
            <div key={c}>
              <dt>{titled(c)}</dt>
              <dd>{kind.fill[c]}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
