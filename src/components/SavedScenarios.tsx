import { useEffect, useState } from 'react';
import type { SavedScenario, ScenarioKind } from '../model/saved';
import { addScenario, differences, parseSaved, removeScenario, toAfterTax } from '../model/saved';
import type { AssumptionDef, Assumptions } from '../model/scenario';
import { sanitise } from '../model/scenario';
import { formatValue } from './AssumptionControls';
import { Table } from './investUi';
import { LineChart } from './LineChart';

const KEY = 'dashboard.scenarios.v1';

function load(drag: number): SavedScenario[] {
  try {
    return toAfterTax(parseSaved(localStorage.getItem(KEY)), drag);
  } catch {
    return [];
  }
}

export interface Summary {
  /** Headline figures, shown side by side. */
  metrics: { label: string; value: string; bad?: boolean }[];
  /** Balance by age, for the chart. */
  path: number[];
}

/** Save the current settings under a name, and compare any two side by side. */
export function SavedScenarios({ kind, defs, values, onUse, summarise, ages, fmtY, drag }: {
  kind: ScenarioKind;
  defs: AssumptionDef[];
  values: Assumptions;
  onUse: (v: Assumptions) => void;
  summarise: (v: Assumptions) => Summary;
  ages: string[];
  fmtY: (n: number) => string;
  /** What tax takes off a return, for scenarios that were saved with the one before tax. */
  drag: number;
}) {
  const [all, setAll] = useState<SavedScenario[]>(() => load(drag));
  const [name, setName] = useState('');
  const mine = all.filter((s) => s.kind === kind);
  const [left, setLeft] = useState('current');
  const [right, setRight] = useState(mine[0]?.id ?? '');
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      /* private mode: kept for this visit only */
    }
  }, [all]);

  const pick = (id: string) => (id === 'current' ? { name: 'Current settings', values } : (() => {
    const s = mine.find((x) => x.id === id);
    return s ? { name: s.name, values: sanitise(defs, s.values) } : null;
  })());
  const a = pick(left), b = pick(right);
  const save = () => {
    if (!name.trim()) return;
    const next = addScenario(all, { name, kind, values, afterTax: true, savedAt: new Date().toISOString() });
    setAll(next);
    const saved = next.find((x) => x.kind === kind && x.name.toLowerCase() === name.trim().toLowerCase());
    if (saved && (!right || right === 'current')) setRight(saved.id);
    setName('');
  };
  const sa = a ? summarise(a.values) : null, sb = b ? summarise(b.values) : null;
  const diffs = a && b ? differences(defs, a.values, b.values) : [];
  const options = [{ id: 'current', name: 'Current settings' }, ...mine];

  return (
    <div className="saved">
      <h3>Saved scenarios</h3>
      <form className="row" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input aria-label="Scenario name" placeholder="Name these settings" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={!name.trim()}>Save</button>
      </form>
      {mine.length > 0 ? (
        <ul className="saved-list">
          {mine.map((s) => (
            <li key={s.id}>
              <span>{s.name}</span>
              <button className="ghost small" onClick={() => onUse(sanitise(defs, s.values))}>Use</button>
              <button className="ghost small" aria-label={`Delete ${s.name}`} onClick={() => { setAll(removeScenario(all, s.id)); if (right === s.id) setRight(''); if (left === s.id) setLeft('current'); }}>✕</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted small">Saved on this device only.</p>}

      {mine.length > 0 && (
        <>
          <div className="compare-pick">
            <label className="control"><span className="control-label">Compare</span>
              <select value={left} onChange={(e) => setLeft(e.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            </label>
            <label className="control"><span className="control-label">with</span>
              <select value={right} onChange={(e) => setRight(e.target.value)}>
                <option value="">Choose…</option>
                {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
          </div>
          {a && b && sa && sb && (
            <>
              <Table
                head={['', a.name, b.name]}
                rows={[
                  ...sa.metrics.map((m, i) => ({ key: m.label, cells: [m.label, m.value, sb.metrics[i]?.value ?? '–'], tones: [undefined, m.bad ? 'bad' : undefined, sb.metrics[i]?.bad ? 'bad' : undefined] })),
                  ...diffs.map((d) => {
                    const def = defs.find((x) => x.key === d.key)!;
                    return { key: `d-${d.key}`, cells: [<span key="l" className="muted">{d.label}</span>, formatValue(def, d.a), formatValue(def, d.b)] };
                  }),
                ]}
              />
              {!diffs.length && <p className="muted small">These two have the same settings.</p>}
              <LineChart
                dates={ages}
                lines={[
                  { key: 'a', label: a.name, values: sa.path, colour: 'var(--accent)', bold: true },
                  { key: 'b', label: b.name, values: sb.path, colour: 'var(--want)', dashed: true },
                ]}
                fmtY={fmtY}
                zero={0}
                xEvery={5}
                xFormat={(x) => `Age ${x}`}
                label="Investments by age for the two scenarios"
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
