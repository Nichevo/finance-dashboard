/** The other tabs on the Google screen: what was changed in them here, and what a fresh copy turned up. */
import { asShown } from '../model/asShown';
import type { TabComparison } from '../model/tabCalc';
import type { TabClash, TabPaste } from '../model/tabEdit';
import type { One } from '../model/sheetFormula';
import { valueOf, type Typed } from '../model/tabs';
import { list, plural } from './format';
import { Mark } from './parts';
import { NotThereYet, PasteTable, UntilThere } from './Paste';
import type { Session } from './session';

export function TabChanges({ paste, session }: { paste: TabPaste; session: Session }) {
  const cells = paste.blocks.reduce((n, b) => n + b.cells, 0) + paste.empty.reduce((n, e) => n + e.cells.length, 0);
  return (
    <section className="card plan-changes">
      <NotThereYet cells={cells} screen="Other tabs" />
      <PasteTable blocks={paste.blocks.map(({ tab, from, to, text, cells: n }) => ({ tab, cell: from, text, cells: n, what: `${tab}, ${from === to ? from : `${from} to ${to}`}` }))} session={session} />
      {paste.empty.map((e) => (
        <p key={e.tab}>
          You emptied {e.cells.length === 1 ? 'a cell' : plural(e.cells.length, 'cell')} of <strong>{e.tab}</strong> here, so empty {e.cells.length === 1 ? 'it' : 'them'} there as well: {list(e.cells)}.
        </p>
      ))}
      <UntilThere />
    </section>
  );
}

const shown = (v: One) => asShown(valueOf(v)) || 'Empty';
const typed = (t: Typed) => (t?.f !== undefined ? `=${t.f}` : asShown(t?.v) || 'nothing');

/** Whether the formulas come to the same as in Google. */
export function TabResult({ tabs, clashes }: { tabs: TabComparison; clashes: TabClash[] }) {
  const { checked, kept, differences } = tabs;
  if (!checked && !kept && !clashes.length) return null;
  const all = checked.toLocaleString('en-NZ');
  return (
    <>
      <p>
        {differences.length ? (
          <Mark ok={false}>
            {plural(differences.length, 'formula')} of {all} in your other tabs {differences.length === 1 ? 'comes' : 'come'} to something else in Google.
          </Mark>
        ) : (
          <Mark ok>All {all} formulas in your other tabs come to the same as in Google.</Mark>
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
          <p>{plural(clashes.length, 'cell')} of your other tabs {clashes.length === 1 ? 'was' : 'were'} changed here and in Google. The tool uses Google’s now.</p>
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
