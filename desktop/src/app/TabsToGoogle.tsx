/** The other tabs on the Google screen: what was changed in them here, and what a fresh copy turned up. */
import { CONFIG_TAB } from '../../../src/config/appConfig';
import { asShown } from '../model/asShown';
import type { TabComparison } from '../model/tabCalc';
import { spans, type TabClash, type TabPaste, type TabToDo } from '../model/tabEdit';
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
