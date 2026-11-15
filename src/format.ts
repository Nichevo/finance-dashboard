/** Number formatting, using the currency and locale from the AppConfig tab. */
import type { AppConfig } from './config/appConfig';

export interface Fmt {
  money(n: number): string;
  short(n: number): string;
  pct(fraction: number, signed?: boolean): string;
}

export function makeFmt(cfg: AppConfig): Fmt {
  const locale = cfg.settings.locale || undefined;
  const currency = cfg.settings.currency || 'USD';
  let nf: Intl.NumberFormat;
  try {
    nf = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0 });
  } catch {
    nf = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  }
  const money = (n: number) => nf.format(Math.round(n) || 0).replace('-', '−');
  return {
    money,
    short(n) {
      const a = Math.abs(n);
      if (a < 1000) return money(n);
      const sym = nf.formatToParts(0).find((p) => p.type === 'currency')?.value ?? '$';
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
