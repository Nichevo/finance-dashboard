import { describe, expect, it } from 'vitest';
import { effectWords, shortNames } from './effectWords';

const AGES = { at: 80, end: 90 };

describe('what a little more of a variable does', () => {
  it('has the step the way that it is written, and what comes of it', () => {
    expect(effectWords({ by: 0.005, more: 120_400 }, '0.0%', AGES)).toEqual({ step: '+0.5%', text: '+$120k', isGood: true, says: 'With 0.5% more, there is $120k more at 80.' });
    expect(effectWords({ by: 1, more: -34_000 }, undefined, AGES)).toMatchObject({ step: '+1', text: '−$34k', isGood: false });
    expect(effectWords({ by: 500, more: 9000 }, '"$"#,##0', AGES).step).toBe('+$500');
    expect(effectWords({ to: 'N', more: -200_000 }, undefined, AGES)).toMatchObject({ step: 'No', says: 'With No, there is $200k less at 80.' });
  });

  it('says how long the money lasts when that is what changes', () => {
    expect(effectWords({ by: 1, more: -80_000, gone: 71 }, undefined, AGES)).toMatchObject({ text: 'gone at 71', isGood: false });
    expect(effectWords({ by: 1, more: 80_000, gone: null }, undefined, AGES)).toMatchObject({ text: 'lasts to 90', isGood: true });
    // It can matter later on only.
    expect(effectWords({ by: 1, more: 0 }, undefined, AGES)).toMatchObject({ text: 'little', says: 'With 1 more, there is about the same at 80.' });
  });
});

describe('names that fit', () => {
  it('leave out what is in it, unless two would be the same then', () => {
    const names = ['Car 1 - (Petrol + Insurance) growth', 'Income (After Tax)', 'Home (Rates + Repairs)', 'Home (Power + Internet)'];
    expect([...shortNames(names).values()]).toEqual(['Car 1 growth', 'Income (After Tax)', 'Home (Rates + Repairs)', 'Home (Power + Internet)']);
  });
});
