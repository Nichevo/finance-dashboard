/** How the list of what you bought says how old things are, and which of them it shows. */
import type { Things, Which } from '../model/things';
import { plural } from './format';

/** "5 months" or "3 years". Less than a month is "" */
function span(years: number): string {
  const months = Math.round(Math.abs(years) * 12);
  return months < 1 ? '' : months < 12 ? plural(months, 'month') : plural(Math.round(months / 12), 'year');
}

/** "3 years over", "in 5 months" or "now", for a thing that has this many years to go. */
export function whenDue(years: number): string {
  const how = span(years);
  return !how ? 'now' : years < 0 ? `${how} over` : `in ${how}`;
}

export const WHICH: Record<Which, string> = { all: 'Everything', use: 'What you have now', due: 'Due or past its life', undated: 'No purchase date', unpriced: 'No price', gone: 'Sold, broken or gone' };

export interface Mark {
  className: string;
  title: string;
}

/** What there is to say about the ages in the list, by row: which things are past their life, and which ages mean nothing. */
export function ageMarks({ inUse }: Things): Map<number, Mark> {
  return new Map(inUse.flatMap(({ row, age, life }): [number, Mark][] => {
    if (!Number.isFinite(age)) return [[row, { className: 'unknown', title: 'It has no purchase date, so this says nothing about its age' }]];
    if (age < life) return [];
    const over = span(age - life);
    return [[row, { className: 'over', title: `${over ? `${over} past` : 'At'} the ${plural(life, 'year')} that it usually lasts` }]];
  }));
}
