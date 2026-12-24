import { describe, expect, it } from 'vitest';
import { nameFrom, withName, type Typing } from './refer';

const at = (text: string): Typing => ({ text: text.replace('|', ''), caret: text.indexOf('|') });
const said = (t: Typing | null) => t && `${t.text.slice(0, t.caret)}|${t.text.slice(t.caret)}`;

describe('clicking on a cell while a formula is typed', () => {
  it('puts its name in where the formula waits for something', () => {
    expect(said(withName(at('=|'), '[Units]'))).toBe('=[Units]|');
    expect(said(withName(at('=[Units]*|'), '[Price] last month'))).toBe('=[Units]*[Price] last month|');
    expect(said(withName(at('=max(| , 3)'), '[Units]'))).toBe('=max([Units]| , 3)');
    expect(said(withName(at('=12 months of |'), '[Units]'))).toBe('=12 months of [Units]|');
    expect(said(withName(at('=if([Units] > |'), '[Days]'))).toBe('=if([Units] > [Days]|');
    expect(said(withName(at('=B4&|'), 'C4'))).toBe('=B4&C4|');
  });

  it('is an ordinary click when it doesn’t', () => {
    for (const text of ['|', '12|', '=12|', '=[Units]|', '=[Units] |*2', '3*|']) expect([text, withName(at(text), '[Days]')]).toEqual([text, null]);
  });

  it('puts another one in place of the last, until something is typed', () => {
    const first = withName(at('=2*|+1'), '[Units]')!;
    const second = withName(first, '[Days] last year')!;
    expect([said(first), said(second)]).toEqual(['=2*[Units]|+1', '=2*[Days] last year|+1']);
    expect(withName({ text: '=2*[Units]3', caret: 11 }, '[Days]')).toBeNull();
  });

  it('calls it by its column, and by how many months ago it is', () => {
    expect([0, 1, 5, 12, 24].map((back) => nameFrom(back, 'Units'))).toEqual(['[Units]', '[Units] last month', '[Units] 5 months ago', '[Units] last year', '[Units] 2 years ago']);
    expect([0, 1, 12].map((back) => nameFrom(back, null))).toEqual([null, 'last month', 'last year']);
    expect(nameFrom(-1, 'Units')).toBeNull();
  });
});
