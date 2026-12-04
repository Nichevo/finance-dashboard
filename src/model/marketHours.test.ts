import { describe, expect, it } from 'vitest';
import { EXCHANGES, exchangeOf, isOpen, localTime, marketStatus, whenText } from './marketHours';
import { INDEX_MEMBERS } from './indexMembers';
import { readMarkets } from './markets';

const at = (iso: string) => new Date(iso);

describe('market hours', () => {
  it('knows which exchange each symbol trades on', () => {
    expect(exchangeOf('^NZ50').name).toBe('NZX');
    expect(exchangeOf('FPH.NZ').name).toBe('NZX');
    expect(exchangeOf('^GSPC').name).toBe('New York');
    expect(exchangeOf('NVDA').name).toBe('New York');
    expect(exchangeOf('0700.HK').name).toBe('Hong Kong');
    expect(exchangeOf('NZDUSD=X')).toBe(EXCHANGES.fx);
    expect(exchangeOf('GC=F')).toBe(EXCHANGES.futures);
    // Every default index and every built-in member gets a real time zone.
    const symbols = [...readMarkets('').map((m) => m.symbol), ...Object.values(INDEX_MEMBERS).flat().map((m) => m.ticker)];
    for (const s of symbols) expect(() => localTime(new Date(), exchangeOf(s).tz)).not.toThrow();
  });

  it('reads local time in the exchange time zone, daylight saving included', () => {
    // 2026-11-27 21:00 UTC = Saturday 10:00 in Auckland (NZDT, UTC+13).
    expect(localTime(at('2026-11-27T21:00:00Z'), 'Pacific/Auckland')).toEqual({ day: 6, minutes: 600, date: '2026-11-28' });
    // Friday 2026-11-27 14:30 UTC = 9:30 in New York (EST, UTC−5).
    expect(localTime(at('2026-11-27T14:30:00Z'), 'America/New_York')).toEqual({ day: 5, minutes: 570, date: '2026-11-27' });
  });

  it('opens and closes on the right local times', () => {
    expect(isOpen(EXCHANGES.us, at('2026-11-27T14:29:00Z'))).toBe(false);
    expect(isOpen(EXCHANGES.us, at('2026-11-27T14:30:00Z'))).toBe(true);
    expect(isOpen(EXCHANGES.us, at('2026-11-27T21:00:00Z'))).toBe(false);
    // Tokyo's lunch break.
    expect(isOpen(EXCHANGES.tokyo, at('2026-11-27T02:45:00Z'))).toBe(false);
    expect(isOpen(EXCHANGES.tokyo, at('2026-11-27T03:45:00Z'))).toBe(true);
    // Currencies trade overnight on weekdays but not on Saturday; futures pause 5–6 pm New York.
    expect(isOpen(EXCHANGES.fx, at('2026-11-25T23:30:00Z'))).toBe(true);
    expect(isOpen(EXCHANGES.futures, at('2026-11-25T22:30:00Z'))).toBe(false);
    expect(isOpen(EXCHANGES.fx, at('2026-11-28T15:00:00Z'))).toBe(false);
  });

  it('finds the next open after a weekend and the next close during a session', () => {
    // Saturday afternoon in NZ: the NZX next opens Monday 10:00 NZDT = Sunday 21:00 UTC.
    const sat = at('2026-11-28T03:00:00Z');
    expect(marketStatus('^NZ50', sat)).toEqual({ exchange: 'NZX', open: false, next: at('2026-11-29T21:00:00Z') });
    // New York at 15:00 local on a Wednesday: closes at 16:00 = 21:00 UTC.
    const wed = at('2026-11-25T20:00:00Z');
    expect(marketStatus('^GSPC', wed)).toEqual({ exchange: 'New York', open: true, next: at('2026-11-25T21:00:00Z') });
  });

  it('says when in words', () => {
    const now = at('2026-11-25T20:00:00Z');
    expect(whenText(at('2026-11-25T20:40:00Z'), now)).toBe('in 40m');
    expect(whenText(at('2026-11-25T23:20:00Z'), now)).toBe('in 3h 20m');
    expect(whenText(at('2026-11-26T22:00:00Z'), now, 'en-NZ', 'Pacific/Auckland')).toMatch(/^Fri.*11:00/);
  });
});
