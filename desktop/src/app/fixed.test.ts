import { describe, expect, it } from 'vitest';
import { dropFixed, pinFor, withKept } from './fixed';

describe('the columns that stay beside the months', () => {
  it('come behind each other, or in front of the one that they are dropped on', () => {
    expect(withKept(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(withKept(['a', 'b'], 'c', 'b')).toEqual(['a', 'c', 'b']);
    expect(withKept(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(withKept(['a', 'b', 'c'], 'a')).toEqual(['b', 'c', 'a']);
    expect(withKept(['a', 'b'], 'a', 'a')).toEqual(['a', 'b']);
  });

  it('are pinned and let go with one button', () => {
    let kept = ['a'];
    const press = (key: string) => {
      const pin = pinFor(kept, key, (next) => (kept = next));
      pin.onKeep(!pin.isKept);
      return kept;
    };
    expect([press('b'), press('a'), press('b')]).toEqual([['a', 'b'], ['b'], []]);
  });

  it('take a heading that is dropped on them, also when some stand there with several figures', () => {
    const columns = ['a', 'b', 'b', 'c', 'd'].map((key) => ({ key, name: key.toUpperCase() }));
    const drop = (from: number, col: number, right: boolean) => {
      let kept = ['a', 'b'];
      const place = dropFixed(columns, 3, from, col, right, kept, (next) => (kept = next));
      place.drop();
      return [place.line, kept.join()];
    };
    expect([drop(4, 0, false), drop(4, 0, true), drop(4, 1, true), drop(4, 2, false)]).toEqual([[0, 'd,a,b'], [1, 'a,d,b'], [1, 'a,d,b'], [3, 'a,b,d']]);
    expect([drop(0, 2, true), drop(1, 0, false), drop(0, 0, true)]).toEqual([[3, 'b,a'], [0, 'b,a'], [1, 'a,b']]);
  });
});
