import { describe, expect, it } from 'vitest';
import { mergeStores, mergeValue } from './merge';

const j = (x: unknown) => JSON.stringify(x);

describe('sync merge', () => {
  it('takes the side that changed', () => {
    expect(mergeValue('1', '2', '1')).toBe('2');
    expect(mergeValue('1', '1', '3')).toBe('3');
    expect(mergeValue(null, null, '3')).toBe('3');
  });

  it('merges saved scenarios from two devices by id, and a deletion sticks', () => {
    const a = { id: 'a', name: 'A' }, b = { id: 'b', name: 'B' }, c = { id: 'c', name: 'C' };
    // Base had a and b. This device deleted a and added c; the other device added... b renamed.
    const out = JSON.parse(mergeValue(j([a, b]), j([b, c]), j([a, { ...b, name: 'B2' }]))!) as { id: string; name: string }[];
    expect(out.map((x) => x.id)).toEqual(['b', 'c']);
    expect(out[0].name).toBe('B2');
  });

  it('first sync joins both lists', () => {
    const out = JSON.parse(mergeValue(null, j([{ id: 'x' }]), j([{ id: 'y' }]))!) as { id: string }[];
    expect(out.map((x) => x.id)).toEqual(['x', 'y']);
  });

  it('merges ticks key by key; this device wins a clash', () => {
    const out = JSON.parse(mergeValue(j({ t1: true }), j({ t1: true, t2: true, t3: false }), j({ t3: true, t4: true }))!) as Record<string, boolean>;
    // t1 removed on the other device and unchanged here: removed.
    expect(out).toEqual({ t2: true, t3: false, t4: true });
  });

  it('reports what has to change where', () => {
    const r = mergeStores({}, { k1: '1', k2: null }, { k1: '1', k2: '2' }, ['k1', 'k2']);
    expect(r.merged).toEqual({ k1: '1', k2: '2' });
    expect(r.localChanged).toEqual(['k2']);
    expect(r.remoteChanged).toBe(false);
  });
});
