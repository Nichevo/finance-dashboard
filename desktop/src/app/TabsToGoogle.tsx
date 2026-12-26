/** The other tabs on the Google screen: what was changed in them here, and what a fresh copy turned up. */
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { asShown } from '../model/asShown';
import { colourName } from '../model/colours';
import type { TabComparison } from '../model/tabCalc';
import { kindOf, spans, type TabClash, type TabPaste, type TabToDo } from '../model/tabEdit';
import type { Dress, OwnLooks } from '../model/tabLooks';
import type { LineStep } from '../model/rowSteps';
import type { One } from '../model/sheetFormula';
import { valueOf, type Typed } from '../model/tabs';
import { colLetters } from '../model/xlsx';
import { list, plural } from './format';
import { Mark } from './parts';
import { NotThereYet, PasteTable, UntilThere } from './Paste';
import type { Session } from './session';

export function TabChanges({ paste, session }: { paste: TabPaste; session: Session }) {
  const count = (cols: boolean) => paste.lines.flatMap((l) => l.steps).reduce((n, s) => n + (!!s.cols === cols ? s.n : 0), 0);
  const cells = paste.blocks.reduce((n, b) => n + b.cells, 0) + paste.empty.reduce((n, e) => n + e.cells.length, 0);
  const names = [...new Set([...paste.tabs.map((t) => (t.is === 'rename' ? t.to : t.tab)), ...[...paste.lines, ...paste.blocks, ...paste.empty].map((x) => x.tab)])];
  return (
    <section className="card plan-changes">
      <NotThereYet cells={cells} more={[[paste.tabs.length, 'tab'], [count(false), 'row'], [count(true), 'column']]} screen={paste.tabs.length === names.length ? undefined : names.length > 3 ? `${names.length} tabs` : list(names)} />
      {paste.tabs.length > 0 && (
        <div className="row-steps">
          <p>Do this first, with the names of the tabs at the bottom of the window{paste.tabs.length > 1 ? ', in this order' : ''}:</p>
          <ol>
            {paste.tabs.map((t) => (
              <li key={`${t.is} ${t.tab}`}>
                <TabStep step={t} />
              </li>
            ))}
          </ol>
        </div>
      )}
      {paste.lines.map(({ tab, steps }) => (
        <div key={tab} className="row-steps">
          <p>
            In <strong>{tab}</strong>, {paste.tabs.length ? 'then do this' : 'do this first'}
            {steps.length > 1 ? ', in this order' : ''}:
          </p>
          <ol>
            {steps.map((s, i) => (
              <li key={i}>
                <Step step={s} />
              </li>
            ))}
          </ol>
        </div>
      ))}
      <PasteTable
        blocks={paste.blocks.map(({ tab, from, to, text, cells: n }) => ({ tab, cell: from, text, cells: n, what: `${tab}, ${from === to ? from : `${from} to ${to}`}${tab === CONFIG_TAB && (paste.lines.length || paste.tabs.length) ? ', where the app looks for things' : ''}` }))}
        session={session}
      />
      {paste.empty.map((e) => (
        <p key={e.tab}>
          You emptied {e.cells.length === 1 ? 'a cell' : plural(e.cells.length, 'cell')} of <strong>{e.tab}</strong> here, so empty {e.cells.length === 1 ? 'it' : 'them'} there as well: {list(spans(e.cells))}.
        </p>
      ))}
      <UntilThere />
    </section>
  );
}

/** What to do in Google with a whole tab, in the words of its own menu. */
function TabStep({ step }: { step: TabToDo }) {
  const { is, tab } = step;
  if (is === 'rename') {
    return (
      <>
        Right-click <strong>{tab}</strong>, choose <strong>Rename</strong> and call it <strong>{step.to}</strong>.
      </>
    );
  }
  if (is === 'remove') {
    return (
      <>
        Right-click <strong>{tab}</strong> and choose <strong>Delete</strong>.
      </>
    );
  }
  return step.like === undefined ? (
    <>
      Click <strong>+</strong> on the left, double-click the name of the new tab and call it <strong>{tab}</strong>.
    </>
  ) : (
    <>
      Right-click <strong>{step.like}</strong>, choose <strong>Duplicate</strong>, and rename the copy to <strong>{tab}</strong>.
    </>
  );
}

/** What to do in Google for it, in the words of its own menu. */
function Step({ step: { at, n, cols, isOut, had } }: { step: LineStep }) {
  const name = cols ? colLetters : String;
  const [one, some, side] = cols ? ['column', 'columns', 'left'] : ['row', 'rows', 'above'];
  const [first, last] = [name(at), name(at + n - 1)];
  const about = had && ` (${n > 1 ? 'from ' : ''}${had})`;
  return (
    <>
      {n > 1 ? (
        <>
          Select {some} <strong>{first}</strong> to <strong>{last}</strong>
          {about}, right-click one of their {cols ? 'letters' : 'numbers'}
        </>
      ) : (
        <>
          Right-click the {cols ? 'letter' : 'number'} of {one} <strong>{first}</strong>
          {about}
        </>
      )}{' '}
      and choose <strong>{isOut ? (n > 1 ? `Delete ${some} ${first} - ${last}` : `Delete ${one}`) : `Insert ${plural(n, one)} ${side}`}</strong>.
    </>
  );
}

const SIDES = { left: 'to the left', center: 'in the middle', right: 'to the right' };
/** The same number in every format, or a day in those for days. */
const example = (format: string) => asShown(kindOf(format) === 'date' ? 46357 : kindOf(format) === 'percent' ? 0.125 : 1234.5, format);
/** "bold, light yellow 3 behind it" */
const lookWords = ({ bold, italic, fill, ink, side, format }: Dress) => list([
  bold === undefined ? '' : bold ? 'bold' : 'not bold',
  italic === undefined ? '' : italic ? 'italic' : 'not italic',
  fill === undefined ? '' : fill ? `${colourName(fill)} behind it` : 'no colour behind it',
  ink === undefined ? '' : `${ink ? colourName(ink) : 'black'} text`,
  side === undefined ? '' : side ? SIDES[side] : 'on its usual side',
  format === undefined ? '' : format ? `written like ${example(format)}` : 'numbers as they come',
].filter(Boolean));

/** The most places of a tab that are named for one look. */
const MOST = 12;

/** What looks another way here than in Google. Nobody has to do anything about it. */
export function LooksHere({ all }: { all: OwnLooks[] }) {
  return (
    <details className="card looks-here">
      <summary>
        <strong>Bold, colours and headings that stay in view are only for the tool</strong> <span className="muted">You changed some in {all.length > 3 ? `${all.length} tabs` : list(all.map((t) => t.tab))}.</span>
      </summary>
      <p>They stay when you load a fresh copy, so there is nothing to do in Google. When you want your sheet to look the same, this is what is different here. A cell that gets another look in Google has that one here too, after the next copy.</p>
      {all.map(({ tab, cells, stays }) => (
        <div key={tab}>
          <strong>{tab}</strong>
          <ul className="changes">
            {cells.map(({ spans: where, is }) => (
              <li key={where[0]}>
                {list(where.length > MOST ? [...where.slice(0, MOST), `${where.length - MOST} more`] : where)}: {lookWords(is)}
              </li>
            ))}
            {stays?.rows !== undefined && <li>{stays.rows ? <>{stays.rows === 1 ? 'Row 1 stays' : `Rows 1 to ${stays.rows} stay`} in view. In Google, that is View, Freeze, Up to row {stays.rows}.</> : 'No rows stay in view. In Google, that is View, Freeze, No rows.'}</li>}
            {stays?.cols !== undefined && <li>{stays.cols ? <>{stays.cols === 1 ? 'Column A stays' : `Columns A to ${colLetters(stays.cols)} stay`} in view. In Google, that is View, Freeze, Up to column {colLetters(stays.cols)}.</> : 'No columns stay in view. In Google, that is View, Freeze, No columns.'}</li>}
          </ul>
        </div>
      ))}
    </details>
  );
}

const shown = (v: One) => asShown(valueOf(v)) || 'Empty';
const typed = (t: Typed) => (t?.f !== undefined ? `=${t.f}` : asShown(t?.v) || 'nothing');

/** Whether the formulas come to the same as in Google. `where` is what they are in. */
export function TabResult({ tabs, clashes, where = 'your other tabs' }: { tabs: TabComparison; clashes: TabClash[]; where?: string }) {
  const { checked, kept, differences } = tabs;
  if (!checked && !kept && !clashes.length) return null;
  const all = checked.toLocaleString('en-NZ');
  return (
    <>
      <p>
        {differences.length ? (
          <Mark ok={false}>
            {plural(differences.length, 'formula')} of {all} in {where} {differences.length === 1 ? 'comes' : 'come'} to something else in Google.
          </Mark>
        ) : (
          <Mark ok>All {all} formulas in {where} come to the same as in Google.</Mark>
        )}
        {kept > 0 && <small className="muted"> {kept.toLocaleString('en-NZ')} more only Google can work out, such as live prices, so {kept === 1 ? 'that has' : 'those have'} what this copy has.</small>}
      </p>
      {differences.length > 0 && (
        <table className="rows">
          <thead>
            <tr>
              <th>Tab</th>
              <th>Cell</th>
              <th className="number">Google</th>
              <th className="number">This tool</th>
            </tr>
          </thead>
          <tbody>
            {differences.slice(0, 50).map((d) => (
              <tr key={`${d.tab}!${d.cell}`}>
                <td>{d.tab}</td>
                <td>{d.cell}</td>
                <td className="number">{shown(d.google)}</td>
                <td className="number">{shown(d.tool)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {differences.length > 50 && <p className="muted">Those are the first 50.</p>}
      {clashes.length > 0 && (
        <>
          <p>{plural(clashes.length, 'cell')} of {where} {clashes.length === 1 ? 'was' : 'were'} changed here and in Google. The tool uses Google’s now.</p>
          <ul className="changes">
            {clashes.slice(0, 100).map((c) => (
              <li key={`${c.tab}!${c.cell}`}>
                {c.tab}, {c.cell}: you had {typed(c.mine)} here, and Google has <strong>{typed(c.google)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
