import { describe, expect, it, vi } from 'vitest';
import { demoComputer } from '../files/demo';
import { TOKENS } from '../sample/akahu';
import { AkahuRows, akahuUnknown, type AkahuState } from './akahu';

const HOUR = 3_600_000;

async function begun() {
  const pc = demoComputer();
  let time = Date.now();
  const now = { state: akahuUnknown() as AkahuState };
  const a = new AkahuRows(pc, () => new Date(time), (state) => (now.state = state));
  await a.start();
  const asked = vi.spyOn(pc, 'akahu');
  return { pc, a, now, asked, times: (what: string) => asked.mock.calls.filter(([c]) => c === what).length, later: (ms: number) => (time += ms) };
}

describe('using Akahu', () => {
  it('is off until it gets tokens, and then gets nothing until an account is chosen', async () => {
    const { a, now, times } = await begun();
    expect(now.state.is).toMatchObject({ key: false, rows: [] });
    await a.getIfDue();
    expect(await a.useKeys('app_token_x', 'user_token_x')).toBe(false);
    expect(now.state).toMatchObject({ busy: false, is: { key: false }, why: expect.stringMatching(/^Akahu doesn’t take/) });
    expect(await a.useKeys(TOKENS.app, TOKENS.user)).toBe(true);
    expect([now.state.why, now.state.is!.accounts.length, now.state.is!.rows.length, times('get')]).toEqual([null, 4, 0, 0]);
    await a.choose({ accounts: { acc_card: 'card' } });
    expect(times('get')).toBe(1);
    expect(new Set(now.state.is!.rows.map((r) => r.account))).toEqual(new Set(['acc_card']));
    await a.choose({ accounts: {} });
    expect([now.state.is!.rows.length, times('get')]).toEqual([0, 1]);
    await a.forget();
    expect(now.state.is).toMatchObject({ key: false, accounts: [], at: null });
  });

  it('only gets rows by itself when you want that, once a day', async () => {
    const { a, now, asked, times, later } = await begun();
    await a.useKeys(TOKENS.app, TOKENS.user);
    await a.choose({ accounts: { acc_card: 'card' } });
    later(48 * HOUR);
    await a.getIfDue();
    expect(times('get')).toBe(1);
    await a.choose({ daily: true });
    expect(times('get')).toBe(1);
    asked.mockRejectedValueOnce(new Error('Akahu couldn’t be reached'));
    await a.getIfDue();
    expect([times('get'), now.state.why, now.state.is!.rows.length > 0]).toEqual([2, 'Akahu couldn’t be reached', true]);
    await a.getIfDue();
    expect(times('get')).toBe(2);
    later(2 * HOUR);
    await a.getIfDue();
    expect([times('get'), now.state.why]).toEqual([3, null]);
  });

  it('puts a choice back that couldn’t be kept', async () => {
    const { a, now, asked } = await begun();
    await a.useKeys(TOKENS.app, TOKENS.user);
    asked.mockRejectedValueOnce(new Error('no room'));
    await a.choose({ accounts: { acc_card: 'card' } });
    expect([now.state.is!.choices.accounts, now.state.why]).toEqual([{}, 'no room']);
  });
});
