import { describe, expect, it } from 'vitest';
import { AUTO_REFRESH_AFTER_MS, NUDGE_AFTER_MS, ageText, planRefresh } from './freshness';

const min = 60_000;
const hour = 60 * min;

describe('planRefresh', () => {
  it('asks for sign-in only when there is no copy and no token', () => {
    expect(planRefresh({ hasCopy: false, ageMs: 0, tokenValid: false })).toBe('needs-signin');
    expect(planRefresh({ hasCopy: false, ageMs: 0, tokenValid: true })).toBe('refresh');
  });

  it('leaves a recent copy alone, token or not', () => {
    expect(planRefresh({ hasCopy: true, ageMs: 10 * min, tokenValid: true })).toBe('none');
    expect(planRefresh({ hasCopy: true, ageMs: 10 * min, tokenValid: false })).toBe('none');
  });

  it('reads an older copy again quietly while the token is valid', () => {
    expect(planRefresh({ hasCopy: true, ageMs: AUTO_REFRESH_AFTER_MS, tokenValid: true })).toBe('refresh');
    expect(planRefresh({ hasCopy: true, ageMs: 5 * min, tokenValid: true, olderVersion: true })).toBe('refresh');
  });

  it('does not nag about sign-in for a copy from earlier today', () => {
    expect(planRefresh({ hasCopy: true, ageMs: 3 * hour, tokenValid: false })).toBe('none');
    expect(planRefresh({ hasCopy: true, ageMs: 5 * min, tokenValid: false, olderVersion: true })).toBe('none');
  });

  it('notes an old copy when there is no token', () => {
    expect(planRefresh({ hasCopy: true, ageMs: NUDGE_AFTER_MS, tokenValid: false })).toBe('stale');
  });
});

describe('ageText', () => {
  it('reads naturally', () => {
    expect(ageText(10_000)).toBe('just now');
    expect(ageText(25 * min)).toBe('25 min ago');
    expect(ageText(hour)).toBe('1 hour ago');
    expect(ageText(3 * hour)).toBe('3 hours ago');
    expect(ageText(30 * hour)).toBe('yesterday');
    expect(ageText(4 * 24 * hour)).toBe('4 days ago');
  });
});
