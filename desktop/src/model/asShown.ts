/** Writes a cell of a spreadsheet the way that it shows it, from its value and its number format. */
import { fromSerial, MONTH_NAMES } from './dates';
import type { CellValue } from './xlsx';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A format in pieces: a letter that is repeated, or text that stands there as it is. */
interface Piece {
  letter?: string;
  text: string;
}

function pieces(format: string): Piece[] {
  const out: Piece[] = [];
  // Colours, conditions and currencies are in square brackets. The time that has gone by is too, such as [h].
  for (const m of format.matchAll(/"([^"]*)"|\\(.)|\[\$([^\]-]*)[^\]]*\]|\[(h+|m+|s+)\]|\[[^\]]*\]|(AM\/PM|A\/P)|_.|\*.|([a-zA-Z])\6*|([\s\S])/gi)) {
    if (m[4]) out.push({ letter: m[4][0].toLowerCase(), text: m[4] });
    else if (m[5]) out.push({ letter: 'a', text: m[5] });
    else if (m[6]) out.push({ letter: m[6].toLowerCase(), text: m[0] });
    else out.push({ text: m[1] ?? m[2] ?? m[3] ?? m[7] ?? '' });
  }
  return out;
}

/**
 * Days go first, also in a format that has the month first, such as mm/dd/yyyy. Google gives that to a cell by itself at
 * times, and nobody can tell then which of the two 1/10 means. With the month in letters it stays the way that it is.
 */
function dayFirst(all: Piece[]): Piece[] {
  const letters = all.flatMap((p, i) => (p.letter ? [{ ...p, i }] : []));
  const [m, d] = letters;
  if (m?.letter !== 'm' || d?.letter !== 'd' || m.text.length > 2 || d.text.length > 2) return all;
  return all.map((p, i) => (i === m.i ? all[d.i] : i === d.i ? all[m.i] : p));
}

const pad = (n: number, width: number) => String(n).padStart(width, '0');

function asDate(value: number, all: Piece[]): string {
  const seconds = Math.round((value - Math.floor(value)) * 86400);
  // A time just before midnight can round to the next day.
  const iso = fromSerial(Math.floor(value) + (seconds === 86400 ? 1 : 0));
  const [y, m, d] = iso.split('-').map(Number);
  const [h, min, s] = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
  const isHalfDay = all.some((p) => p.letter === 'a');
  const time = all.filter((p) => 'hs'.includes(p.letter ?? '-'));
  return all.map((p, i) => {
    const n = p.text.length;
    switch (p.letter) {
      case 'y':
        return n > 2 ? String(y) : pad(y % 100, 2);
      case 'm': {
        // Beside hours or seconds it is minutes.
        const before = all.slice(0, i).findLast((x) => x.letter);
        const after = all.slice(i + 1).find((x) => x.letter);
        if (time.length && (before?.letter === 'h' || after?.letter === 's')) return pad(min, n);
        return n > 4 ? MONTH_NAMES[m - 1][0] : n === 4 ? MONTH_NAMES[m - 1] : n === 3 ? MONTH_NAMES[m - 1].slice(0, 3) : pad(m, n);
      }
      case 'd': {
        const day = DAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
        return n > 3 ? day : n === 3 ? day.slice(0, 3) : pad(d, n);
      }
      case 'h':
        return pad(isHalfDay ? h % 12 || 12 : h, n);
      case 's':
        return pad(s, n);
      case 'a':
        return h < 12 ? 'AM' : 'PM';
      default:
        return p.text;
    }
  }).join('');
}

/** Up to ten digits, without zeros at the end, as a cell without a format has it. */
const plain = (n: number) => String(Number(n.toPrecision(10)));

function asNumber(value: number, format: string): string {
  const parts = format.split(';');
  const isOwnMinus = value < 0 && parts.length > 1 && parts[1] !== '';
  const part = isOwnMinus ? parts[1] : value === 0 && parts.length > 2 ? parts[2] : parts[0];
  const all = pieces(part);
  const shape = all.filter((p) => !p.letter && /^[#0?.,%]$/.test(p.text)).map((p) => p.text).join('');
  if (!/[#0?]/.test(shape)) return all.map((p) => p.text).join('') || plain(value);
  const isPart = shape.includes('%');
  const [whole, behind = ''] = shape.replace(/%/g, '').split('.');
  const most = behind.replace(/,/g, '').length;
  const least = behind.replace(/[^0]/g, '').length;
  let [int, dec = ''] = (Math.abs(value) * (isPart ? 100 : 1)).toFixed(most).split('.');
  while (dec.length > least && dec.endsWith('0')) dec = dec.slice(0, -1);
  int = int.padStart(whole.replace(/[^0]/g, '').length, '0');
  if (/,[#0?]/.test(whole)) int = int.replace(/\B(?=(\d{3})+$)/g, ',');
  const number = dec ? `${int}.${dec}` : int;
  // The digits stand where the format has them, with what is around them as it is.
  const first = all.findIndex((p) => !p.letter && /^[#0?.]$/.test(p.text));
  const last = all.findLastIndex((p) => !p.letter && /^[#0?.,]$/.test(p.text));
  const shown = [...all.slice(0, first).map((p) => p.text), number, ...all.slice(last + 1).map((p) => p.text)].join('');
  const isNothing = !/[1-9]/.test(number);
  return value < 0 && !isOwnMinus && !isNothing ? `-${shown}` : shown;
}

export function asShown(value: CellValue | undefined, format = 'General'): string {
  if (value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;
  if (!Number.isFinite(value)) return '';
  if (/^general$/i.test(format) || format === '@' || !format) return plain(value);
  const first = pieces(format.split(';')[0]);
  if (first.some((p) => 'ymdhs'.includes(p.letter ?? '-'))) return asDate(value, dayFirst(first));
  return asNumber(value, format);
}
