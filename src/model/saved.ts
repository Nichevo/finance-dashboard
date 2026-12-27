/**
 * Saved scenarios: named sets of what-if or job-loss settings, kept on the
 * device, and the differences between two of them. Pure functions; the UI
 * does the storing.
 */
import type { AssumptionDef, Assumptions } from './scenario';

export type ScenarioKind = 'whatif' | 'jobloss';

export interface SavedScenario {
  id: string;
  name: string;
  kind: ScenarioKind;
  values: Assumptions;
  savedAt: string;
  /** Whether the return is after tax, as the plan has it. Before that, it was the one before tax. */
  afterTax?: boolean;
}

export const MAX_SAVED = 20;

/** Adds a scenario, replacing one of the same kind and name; newest first, at most MAX_SAVED of each kind. */
export function addScenario(list: SavedScenario[], s: Omit<SavedScenario, 'id'> & { id?: string }): SavedScenario[] {
  const name = s.name.trim();
  if (!name) return list;
  const same = (x: SavedScenario) => x.kind === s.kind && x.name.toLowerCase() === name.toLowerCase();
  const id = s.id ?? list.find(same)?.id ?? `${s.kind}-${Math.random().toString(36).slice(2, 10)}`;
  const rest = list.filter((x) => !same(x) && x.id !== id);
  const mine = [{ ...s, id, name }, ...rest.filter((x) => x.kind === s.kind)].slice(0, MAX_SAVED);
  return [...mine, ...rest.filter((x) => x.kind !== s.kind)];
}

export function removeScenario(list: SavedScenario[], id: string): SavedScenario[] {
  return list.filter((x) => x.id !== id);
}

/** Scenarios from before the what-if started from the plan: what tax takes comes off their return, so that they stay what they were. */
export function toAfterTax(list: SavedScenario[], drag: number): SavedScenario[] {
  return list.map((s) => (s.afterTax || !Number.isFinite(s.values.ret) ? s : { ...s, afterTax: true, values: { ...s.values, ret: s.values.ret - drag } }));
}

/** Reads a stored list, dropping anything malformed. */
export function parseSaved(text: string | null): SavedScenario[] {
  try {
    const raw = JSON.parse(text ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter((x): x is SavedScenario =>
      !!x && typeof x === 'object' && typeof (x as SavedScenario).id === 'string' && typeof (x as SavedScenario).name === 'string'
      && ((x as SavedScenario).kind === 'whatif' || (x as SavedScenario).kind === 'jobloss') && typeof (x as SavedScenario).values === 'object');
  } catch {
    return [];
  }
}

export interface Difference {
  key: string;
  label: string;
  a: number;
  b: number;
}

/** The settings that differ between two scenarios, in the order of the definitions. */
export function differences(defs: AssumptionDef[], a: Assumptions, b: Assumptions): Difference[] {
  return defs
    .filter((d) => Math.abs((a[d.key] ?? d.default) - (b[d.key] ?? d.default)) > 1e-9)
    .map((d) => ({ key: d.key, label: d.label, a: a[d.key] ?? d.default, b: b[d.key] ?? d.default }));
}
