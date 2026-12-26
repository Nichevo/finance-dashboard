import { describe, expect, it, vi } from 'vitest';
import { demoComputer } from '../files/demo';
import { NewVersions, noNewVersions, type VersionState } from './newVersions';

const HOUR = 3_600_000;

async function begun() {
  const pc = demoComputer();
  let time = Date.now();
  const is = { state: noNewVersions() as VersionState };
  const v = new NewVersions(pc, () => new Date(time), (state) => (is.state = state));
  await v.start();
  return { pc, v, is, later: (ms: number) => (time += ms) };
}

describe('new versions', () => {
  it('are only shown with a key that GitHub takes', async () => {
    const { v, is } = await begun();
    expect(is.state.known).toMatchObject({ key: false, checked: null });
    expect(await v.useKey('github_pat_WRONG')).toBe(false);
    expect(is.state).toMatchObject({ known: { key: false }, why: expect.stringMatching(/^The key isn’t right/) });
    expect(is.state.badKey).toBe(false);
    expect(await v.useKey('github_pat_EXAMPLE')).toBe(true);
    expect(is.state.why).toBeNull();
    expect(is.state.known!.ready.map((r) => r.version)).toEqual(['1.5.0', '1.4.1']);
  });

  it('are looked for a few times a day, and sooner when GitHub didn’t answer', async () => {
    const { pc, v, is, later } = await begun();
    const look = vi.spyOn(pc, 'lookForVersions');
    await v.lookIfDue();
    expect(look).not.toHaveBeenCalled();
    await v.useKey('github_pat_EXAMPLE');
    later(5 * HOUR);
    await v.lookIfDue();
    expect(look).not.toHaveBeenCalled();
    later(2 * HOUR);
    look.mockRejectedValueOnce(new Error('The key isn’t right, or it has run out.'));
    await v.lookIfDue();
    await v.lookIfDue();
    expect(look).toHaveBeenCalledTimes(1);
    expect(is.state.badKey).toBe(true);
    later(HOUR);
    await v.lookIfDue();
    expect(look).toHaveBeenCalledTimes(2);
    expect(is.state.badKey).toBe(false);
    await v.setAuto(false);
    later(20 * HOUR);
    await v.lookIfDue();
    expect(look).toHaveBeenCalledTimes(2);
  });

  it('say so the first time that one runs', async () => {
    const pc = demoComputer();
    const known = await pc.versions();
    pc.versions = async () => ({ ...known, since: Date.now() - 1000 });
    expect(await new NewVersions(pc, () => new Date(), () => {}).start()).toMatch(/^This is now version 1\.4\.0/);
  });

  it('are installed after everything is saved, and not when that fails', async () => {
    const { pc, v, is } = await begun();
    await v.useKey('github_pat_EXAMPLE');
    await v.install(() => Promise.reject(new Error('not saved')));
    expect(pc.installed).toBe(false);
    expect(is.state).toMatchObject({ coming: null, closing: false, why: 'not saved' });
    const steps: string[] = [];
    pc.fetchVersion = async () => void steps.push('fetched');
    pc.installVersion = async () => void steps.push('installed');
    await v.install(async () => void steps.push('saved'));
    expect(steps).toEqual(['fetched', 'saved', 'installed']);
  });
});
