import type { AssumptionDef, Assumptions } from '../model/scenario';

export function formatValue(def: AssumptionDef, v: number): string {
  if (def.format === 'percent') return `${(v * 100).toFixed(1)}%`;
  if (def.format === 'toggle') return v ? 'On' : 'Off';
  if (def.format === 'money') return v.toLocaleString(undefined, { maximumFractionDigits: 0 });
  return String(v);
}

interface Props {
  defs: AssumptionDef[];
  values: Assumptions;
  onChange: (key: string, value: number) => void;
}

export function AssumptionControls({ defs, values, onChange }: Props) {
  return (
    <div className="controls">
      {defs.map((d) => d.format === 'toggle' ? (
        <label key={d.key} className="control check">
          <span className="control-label">
            <span><input type="checkbox" checked={!!values[d.key]} onChange={(e) => onChange(d.key, e.target.checked ? 1 : 0)} /> {d.label}</span>
          </span>
        </label>
      ) : (
        <label key={d.key} className="control">
          <span className="control-label">
            {d.label}
            <strong>{formatValue(d, values[d.key])}</strong>
          </span>
          <input
            type="range"
            min={d.min}
            max={d.max}
            step={d.step}
            value={values[d.key]}
            onChange={(e) => onChange(d.key, Number(e.target.value))}
          />
        </label>
      ))}
    </div>
  );
}
