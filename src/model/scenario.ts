/**
 * Scenario engine.
 *
 * Every calculation is a pure function of (data, assumptions). A scenario is
 * just a named set of assumption values, so changing a slider re-runs the
 * function and redraws the chart. No calculation reads the UI or storage.
 */
import type { Table } from '../data/types';
import { toNumber } from '../data/types';

export interface AssumptionDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  /** How to show the value: plain number, money, percentage (stored as a fraction), or an on/off switch (1/0). */
  format: 'number' | 'money' | 'percent' | 'toggle' | 'choice';
  /** For 'choice': the label of each value from 0. */
  options?: string[];
}

export type Assumptions = Record<string, number>;

export interface Scenario {
  name: string;
  values: Assumptions;
}

export function defaultsOf(defs: AssumptionDef[]): Assumptions {
  return Object.fromEntries(defs.map((d) => [d.key, d.default]));
}

/** Clamps every value to its definition's range; unknown keys are dropped. */
export function sanitise(defs: AssumptionDef[], values: Partial<Assumptions>): Assumptions {
  return Object.fromEntries(
    defs.map((d) => {
      const v = values[d.key];
      const n = typeof v === 'number' && Number.isFinite(v) ? v : d.default;
      return [d.key, Math.min(d.max, Math.max(d.min, n))];
    }),
  );
}

/**
 * Reads optional default overrides from an "Assumptions" tab with columns
 * Key and Value, so defaults can be changed in the sheet itself.
 */
export function overridesFromTable(table: Table | undefined): Partial<Assumptions> {
  if (!table) return {};
  const out: Partial<Assumptions> = {};
  for (const row of table.rows) {
    const key = (row['Key'] ?? '').trim();
    const value = toNumber(row['Value']);
    if (key && Number.isFinite(value)) out[key] = value;
  }
  return out;
}
