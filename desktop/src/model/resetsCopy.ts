/** The plans that were kept in the spreadsheet copy: what each of them had by age, side by side. */
import { toSerial } from './dates';
import type { OutCell, OutTab } from './makeXlsx';
import type { PlanReset } from './resets';

export const KEPT = 'Kept plans';

export function resetsTab(resets: PlanReset[]): OutTab | null {
  if (!resets.length) return null;
  const ages = [...new Set(resets.flatMap((r) => r.path.map((p) => p[0])))].sort((a, b) => a - b);
  const fill = 'E6F2F6';
  return {
    name: KEPT,
    widths: [22, ...resets.map(() => 24)],
    freeze: { rows: 3, columns: 1 },
    rows: [
      [{ v: 'Why it was reset' }, ...resets.map((r) => ({ v: r.why }))],
      [{ v: 'It started from' }, ...resets.map((r): OutCell => ({ v: r.from.worth, look: 'total' }))],
      [{ v: 'Age', look: 'head', fill }, ...resets.map((r): OutCell => ({ v: toSerial(r.on), look: 'head', format: 'd mmm yyyy', fill }))],
      ...ages.map((age): OutCell[] => [{ v: age }, ...resets.map((r): OutCell => ({ v: r.path.find((p) => p[0] === age)?.[1], look: 'total' }))]),
    ],
  };
}
