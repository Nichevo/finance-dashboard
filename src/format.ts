/** Number formatting, using the currency and locale from the AppConfig tab. */
import type { AppConfig } from './config/appConfig';

export interface Fmt {
  money(n: number): string;
  short(n: number): string;
  pct(fraction: number, signed?: boolean): string;
  /** Privacy mode is on: dollar amounts are hidden, percentages stay. */
  hidden: boolean;
}

export const HIDDEN = '•••';
/** Dollar amounts in running text: "$1,234", "−$12k", "NZ$1.2m". */
const MONEY_IN_TEXT = /[−-]?(?:[A-Z]{1,3})?\$\s?\d(?:[\d,]*\d)?(?:\.\d+)?(?:[km]\b)?/g;

export function hideMoney(s: string): string {
  return s.replace(MONEY_IN_TEXT, '$' + HIDDEN);
}

export function makeFmt(cfg: AppConfig, opts: { hidden?: boolean } = {}): Fmt {
  const locale = cfg.settings.locale || undefined;
  const currency = cfg.settings.currency || 'USD';
  let nf: Intl.NumberFormat;
  try {
    nf = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0 });
  } catch {
    nf = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  }
  const sym = nf.formatToParts(0).find((p) => p.type === 'currency')?.value ?? '$';
  const hidden = !!opts.hidden;
  const money = hidden ? () => `${sym}${HIDDEN}` : (n: number) => nf.format(Math.round(n) || 0).replace('-', '−');
  return {
    hidden,
    money,
    short(n) {
      if (hidden) return money(n);
      const a = Math.abs(n);
      if (a < 1000) return money(n);
      const v = a >= 1e6 ? `${(a / 1e6).toFixed(a >= 1e7 ? 0 : 1)}m` : `${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}k`;
      return `${n < 0 ? '−' : ''}${sym}${v.replace('.0', '')}`;
    },
    pct(f, signed = false) {
      const p = Math.round(f * 100);
      const sign = signed ? (p > 0 ? '+' : p < 0 ? '−' : '±') : p < 0 ? '−' : '';
      return `${sign}${Math.abs(p)}%`;
    },
  };
}

/** Relative change, or null when there is nothing to compare with. */
export function change(now: number, was: number | null | undefined): number | null {
  if (was == null || was === 0) return null;
  return (now - was) / Math.abs(was);
}
