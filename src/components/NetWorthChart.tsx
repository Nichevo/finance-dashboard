import { useMemo, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Table } from '../data/types';
import { actualNetWorth, NET_WORTH_ASSUMPTIONS, projectNetWorth } from '../model/netWorth';
import type { Assumptions, Scenario } from '../model/scenario';
import { defaultsOf, overridesFromTable, sanitise } from '../model/scenario';
import { AssumptionControls } from './AssumptionControls';

const COLOURS = ['#f59e0b', '#a78bfa', '#34d399', '#f472b6'];

interface Props {
  accounts: Table | undefined;
  assumptionsTab: Table | undefined;
  saved: Scenario[];
  onSave: (s: Scenario) => void;
  onDelete: (name: string) => void;
}

export function NetWorthChart({ accounts, assumptionsTab, saved, onSave, onDelete }: Props) {
  const defaults = useMemo(
    () => sanitise(NET_WORTH_ASSUMPTIONS, { ...defaultsOf(NET_WORTH_ASSUMPTIONS), ...overridesFromTable(assumptionsTab) }),
    [assumptionsTab],
  );
  const [values, setValues] = useState<Assumptions>(defaults);
  const [shown, setShown] = useState<string[]>([]);

  const actual = useMemo(() => actualNetWorth(accounts), [accounts]);
  const current = useMemo(() => projectNetWorth(actual, values), [actual, values]);
  const compared = saved.filter((s) => shown.includes(s.name));

  const data = useMemo(() => {
    const rows = new Map<string, Record<string, number | string>>();
    const put = (month: string, key: string, v: number) => {
      const r = rows.get(month) ?? { month };
      r[key] = Math.round(v);
      rows.set(month, r);
    };
    actual.forEach((p) => put(p.month, 'Actual', p.value));
    current.forEach((p) => put(p.month, 'This scenario', p.value));
    compared.forEach((s) =>
      projectNetWorth(actual, sanitise(NET_WORTH_ASSUMPTIONS, s.values)).forEach((p) => put(p.month, s.name, p.value)),
    );
    return [...rows.values()].sort((a, b) => String(a.month).localeCompare(String(b.month)));
  }, [actual, current, compared]);

  if (actual.length === 0) {
    return <p className="muted">No "Accounts" tab with Month and balance columns was found.</p>;
  }

  const save = () => {
    const name = window.prompt('Name this scenario')?.trim();
    if (name) onSave({ name, values });
  };

  return (
    <section className="card">
      <h2>Net worth: actual and projected</h2>
      <p className="muted">Solid line is real data; dashed lines are projections in today's money.</p>
      <div className="chart">
        <ResponsiveContainer width="100%" height={320}>
          <LineChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 8 }}>
            <CartesianGrid stroke="var(--grid)" vertical={false} />
            <XAxis dataKey="month" tick={{ fill: 'var(--muted)', fontSize: 12 }} minTickGap={32} />
            <YAxis
              tick={{ fill: 'var(--muted)', fontSize: 12 }}
              tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
              width={48}
            />
            <Tooltip formatter={(v) => Number(v).toLocaleString()} contentStyle={{ background: 'var(--card)', border: '1px solid var(--grid)' }} />
            <Legend />
            <Line type="monotone" dataKey="Actual" stroke="#38bdf8" strokeWidth={2.5} dot={false} />
            <Line type="monotone" dataKey="This scenario" stroke="#38bdf8" strokeDasharray="6 4" strokeWidth={2} dot={false} />
            {compared.map((s, i) => (
              <Line key={s.name} type="monotone" dataKey={s.name} stroke={COLOURS[i % COLOURS.length]} strokeDasharray="6 4" strokeWidth={2} dot={false} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <AssumptionControls defs={NET_WORTH_ASSUMPTIONS} values={values} onChange={(k, v) => setValues({ ...values, [k]: v })} />
      <div className="row">
        <button onClick={save}>Save as scenario</button>
        <button className="ghost" onClick={() => setValues(defaults)}>Reset</button>
      </div>
      {saved.length > 0 && (
        <div className="scenarios">
          <h3>Saved scenarios</h3>
          {saved.map((s) => (
            <div key={s.name} className="scenario">
              <label>
                <input
                  type="checkbox"
                  checked={shown.includes(s.name)}
                  onChange={(e) => setShown(e.target.checked ? [...shown, s.name] : shown.filter((n) => n !== s.name))}
                />
                Compare "{s.name}"
              </label>
              <button className="ghost" onClick={() => setValues(sanitise(NET_WORTH_ASSUMPTIONS, s.values))}>Load</button>
              <button className="ghost" onClick={() => onDelete(s.name)}>Delete</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
