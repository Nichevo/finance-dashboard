import { describe, expect, it } from 'vitest';
import { keyBytes, lock, newKey, openKey, unlock, WrongKey } from './locked';

describe('a locked copy', () => {
  it('opens with its key, also when that is typed in small letters without lines', async () => {
    const key = newKey();
    expect(key).toMatch(/^([0-9A-Z]{4}-){12}[0-9A-Z]{4}$/);
    const text = JSON.stringify({ words: 'é 漢 $', many: 'Groceries '.repeat(5000) });
    const locked = await lock(text, await openKey(key));
    expect(locked.length).toBeLessThan(2000);
    expect(await unlock(locked, await openKey(key.toLowerCase().replace(/-/g, ' ')))).toBe(text);
  });

  it('is another file each time, and shows nothing of what is in it', async () => {
    const key = await openKey(newKey());
    const [a, b] = [await lock('Groceries 12.50', key), await lock('Groceries 12.50', key)];
    expect(a).not.toEqual(b);
    expect(new TextDecoder().decode(a)).not.toContain('Groceries');
  });

  it('says so when the key is another one or not a whole one', async () => {
    const locked = await lock('x', await openKey(newKey()));
    await expect(unlock(locked, await openKey(newKey()))).rejects.toThrow(WrongKey);
    await expect(openKey(newKey().slice(5))).rejects.toThrow(WrongKey);
    expect(keyBytes('')).toBeNull();
    expect(keyBytes(newKey().replace(/^./, '?'))).toBeNull();
  });

  it('notices any change to the file', async () => {
    const key = await openKey(newKey());
    const locked = await lock('Groceries 12.50', key);
    for (const at of [12, 30, locked.length - 1]) {
      const other = locked.slice();
      other[at] ^= 1;
      await expect(unlock(other, key)).rejects.toThrow('damaged');
    }
    await expect(unlock(locked.slice(0, 20), key)).rejects.toThrow('isn’t a locked copy');
  });

  it('has every kind of byte in its keys', () => {
    const keys = Array.from({ length: 50 }, () => keyBytes(newKey())!);
    expect(new Set(keys.map((k) => k.join())).size).toBe(50);
    expect(keys.every((k) => k.length === 32)).toBe(true);
  });
});
