import { describe, expect, it } from 'vitest';
import type { SavedScenario } from './saved';
import { MAX_SAVED, addScenario, differences, parseSaved, removeScenario, toAfterTax } from './saved';
import type { AssumptionDef } from './scenario';

const defs: AssumptionDef[] = [
  { key: 'ret', label: 'Return', min: 0, max: 1, step: 0.01, default: 0.08, format: 'percent' },
  { key: 'age', label: 'Retire at', min: 50, max: 70, step: 1, default: 60, format: 'number' },
];
const at = '2026-11-16T00:00:00Z';

describe('saved scenarios', () => {
  it('adds newest first and replaces one with the same name and kind', () => {
    let l: SavedScenario[] = [];
    l = addScenario(l, { name: 'Early', kind: 'whatif', values: { ret: 0.08, age: 55 }, savedAt: at });
    l = addScenario(l, { name: 'Late', kind: 'whatif', values: { ret: 0.08, age: 65 }, savedAt: at });
    l = addScenario(l, { name: 'early ', kind: 'whatif', values: { ret: 0.1, age: 55 }, savedAt: at });
    l = addScenario(l, { name: 'Early', kind: 'jobloss', values: { ret: 0.08 }, savedAt: at });
    expect(l.filter((s) => s.kind === 'whatif').map((s) => [s.name, s.values.ret])).toEqual([['early', 0.1], ['Late', 0.08]]);
    expect(l.filter((s) => s.kind === 'jobloss')).toHaveLength(1);
    expect(new Set(l.map((s) => s.id)).size).toBe(l.length);
    expect(addScenario(l, { name: '  ', kind: 'whatif', values: {}, savedAt: at })).toBe(l);
  });

  it('keeps at most MAX_SAVED of a kind, and removes by id', () => {
    let l: SavedScenario[] = [];
    for (let i = 0; i < MAX_SAVED + 3; i++) l = addScenario(l, { name: `S${i}`, kind: 'whatif', values: {}, savedAt: at });
    expect(l).toHaveLength(MAX_SAVED);
    expect(new Set(l.map((s) => s.id)).size).toBe(MAX_SAVED);
    expect(l[0].name).toBe(`S${MAX_SAVED + 2}`);
    expect(removeScenario(l, l[0].id)).toHaveLength(MAX_SAVED - 1);
  });

  it('reads stored lists safely', () => {
    expect(parseSaved('not json')).toEqual([]);
    expect(parseSaved('{"a":1}')).toEqual([]);
    expect(parseSaved(JSON.stringify([{ id: 'x', name: 'A', kind: 'whatif', values: {} }, { id: 1 }]))).toHaveLength(1);
  });

  it('keeps scenarios from before the return was after tax as they were', () => {
    const old: SavedScenario = { id: 'x', name: 'A', kind: 'whatif', values: { ret: 0.08, inflation: 0.03 }, savedAt: at };
    const [now] = toAfterTax([old], 0.014);
    expect(now.values.ret).toBeCloseTo(0.066, 9);
    expect(now.values.inflation).toBe(0.03);
    expect(toAfterTax([now], 0.014)).toEqual([now]);
  });

  it('lists the settings that differ', () => {
    expect(differences(defs, { ret: 0.08, age: 55 }, { ret: 0.1, age: 55 })).toEqual([{ key: 'ret', label: 'Return', a: 0.08, b: 0.1 }]);
    expect(differences(defs, { ret: 0.08 }, {})).toEqual([]);
  });
});
