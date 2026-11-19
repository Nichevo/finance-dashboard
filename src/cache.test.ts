import { describe, expect, it } from 'vitest';
import { reviveCopy, type Cached } from './cache';
import type { SheetData } from './data/load';

const grid = [
  ['Type', 'Key', 'Label', 'Tab', 'Header'],
  ['field', 'month', 'Month', 'Plan', 'Month'],
];
const data = (withGrid: boolean): SheetData => ({
  loadedAt: '2026-01-01T00:00:00.000Z',
  config: { fields: {} } as unknown as SheetData['config'],
  configGrid: withGrid ? grid : undefined,
  columns: { month: ['Month', 'Jan'] },
  found: {},
  missing: [],
  datasets: {},
});
const copy = (build: string, withGrid = true): Cached => ({ sheetId: 's1', build, data: data(withGrid) });

describe('reviveCopy', () => {
  it('returns a copy from this build as it is', () => {
    const c = copy('b2');
    expect(reviveCopy(c, 's1', 'b2')).toEqual({ data: c.data, olderVersion: false });
  });

  it('never shows another sheet’s copy', () => {
    expect(reviveCopy(copy('b2'), 's2', 'b2')).toBeNull();
    expect(reviveCopy(undefined, 's1', 'b2')).toBeNull();
  });

  it('keeps a copy from an earlier build, re-reading its settings tab', () => {
    const r = reviveCopy(copy('b1'), 's1', 'b2');
    expect(r?.olderVersion).toBe(true);
    expect(r?.data.columns.month).toEqual(['Month', 'Jan']);
    expect(Object.keys(r!.data.config.fields)).toContain('month');
  });

  it('drops an old copy saved without its settings tab', () => {
    expect(reviveCopy(copy('b1', false), 's1', 'b2')).toBeNull();
  });
});
