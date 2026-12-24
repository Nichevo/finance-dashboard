/** Dates are ISO text ("2026-12-01") and months are "2026-12" all through the tool. */

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const pad = (n: number) => String(n).padStart(2, '0');

function iso(y: number, m: number, d: number): string | null {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** "2026/12/01", "2026-12-01" or "20261201". */
export function fromYmd(s: string): string | null {
  const m = s.trim().match(/^(\d{4})([/-]?)(\d{1,2})\2(\d{1,2})$/);
  return m ? iso(Number(m[1]), Number(m[3]), Number(m[4])) : null;
}

/** "01-12-2026" or "1/12/2026", with or without a time after it. */
export function fromDmy(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s|$)/);
  return m ? iso(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

/** A spreadsheet's day number: 1 is 31 December 1899, as in Google Sheets and Excel after February 1900. */
export function fromSerial(n: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(n + 1e-9) * 86400000).toISOString().slice(0, 10);
}

/** The day number of an ISO date. */
export const toSerial = (isoDate: string) => Math.round((Date.parse(`${isoDate}T00:00:00Z`) - Date.UTC(1899, 11, 30)) / 86400000);

export const monthOf = (isoDate: string) => isoDate.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const i = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
}

/** How many months the second one comes after the first. Between years, it is twelve for each. */
export const monthsApart = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

/** Every month from the first to the last, both included. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to && out.length < 1200; m = addMonths(m, 1)) out.push(m);
  return out;
}

/** "December 2026" */
export const monthLabel = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
/** "Dec 26" */
export const monthShort = (month: string) => `${MONTH_NAMES[Number(month.slice(5, 7)) - 1].slice(0, 3)} ${month.slice(2, 4)}`;
/** "5 Dec" */
export const dayLabel = (isoDate: string) => `${Number(isoDate.slice(8, 10))} ${MONTH_NAMES[Number(isoDate.slice(5, 7)) - 1].slice(0, 3)}`;
/** "5 December 2026" */
export const dateLabel = (isoDate: string) => `${Number(isoDate.slice(8, 10))} ${monthLabel(isoDate.slice(0, 7))}`;

export const addDays = (isoDate: string, n: number) => new Date(Date.parse(`${isoDate}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** The Tuesday of the date's Sunday-to-Saturday week: date - weekday (Sunday = 1) + 3, as the sheet works it out. */
export function weekStart(isoDate: string): string {
  const day = new Date(`${isoDate}T00:00:00Z`).getUTCDay() + 1;
  return addDays(isoDate, 3 - day);
}
