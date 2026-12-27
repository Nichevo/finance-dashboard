import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readEntries } from '../data/entries';
import { openKey, unlock } from '../data/locked';

const sent = vi.hoisted(() => ({ files: new Map<string, Uint8Array<ArrayBuffer>>(), isOn: true, key: null as unknown }));
vi.mock('./dropbox', () => ({
  isConnected: () => true,
  writeFile: async (name: string, bytes: Uint8Array<ArrayBuffer>) => {
    if (!sent.isOn) throw new Error('No connection.');
    sent.files.set(name, bytes);
  },
}));
vi.mock('./toolKey', () => ({ readKey: async () => sent.key }));

const { addTyped, clearTyped, dropTyped, forgetDone, readTyped, sendTyped } = await import('./entries');

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });

const groceries = { is: 'plan', month: '2027-03', key: 'groceries', name: 'Groceries', amount: '50', how: 'more' } as const;

describe('what is typed on a phone', () => {
  beforeEach(async () => {
    store.clear();
    sent.files.clear();
    sent.isOn = true;
    sent.key = await openKey('0000-1111-2222-3333-4444-5555-6666');
  });
  const inDropbox = async () => {
    expect(sent.files.size).toBe(1);
    const [[name, bytes]] = [...sent.files];
    expect(name).toMatch(/^From a phone [0-9a-f]{16}\.locked$/);
    return readEntries(await unlock(bytes, sent.key as Awaited<ReturnType<typeof openKey>>));
  };

  it('is kept without a connection, and goes under lock once there is one', async () => {
    sent.isOn = false;
    addTyped(groceries);
    await expect(sendTyped()).rejects.toThrow('No connection');
    expect(readTyped()).toMatchObject({ isSent: false, entries: [groceries] });
    sent.isOn = true;
    addTyped({ is: 'note', note: 'Ask about the roof' });
    await sendTyped();
    expect(readTyped().isSent).toBe(true);
    expect(await inDropbox()).toEqual(readTyped().entries);
  });

  it('leaves once the tool has dealt with it, or when you take it away', async () => {
    const [a, b, c] = [addTyped(groceries), addTyped(groceries), addTyped(groceries)].at(-1)!.entries.map((e) => e.id);
    await sendTyped();
    expect(forgetDone(['something else']).isSent).toBe(true);
    expect(forgetDone([a]).entries.map((e) => e.id)).toEqual([b, c]);
    dropTyped(c);
    await sendTyped();
    expect((await inDropbox()).map((e) => e.id)).toEqual([b]);
    clearTyped();
    expect(readTyped().entries).toEqual([]);
  });

  it('needs the key of the tool', async () => {
    sent.key = null;
    addTyped(groceries);
    await expect(sendTyped()).rejects.toThrow('no key');
  });
});
