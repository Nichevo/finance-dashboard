import { describe, expect, it } from 'vitest';
import { sampleHoldings } from '../sample/sampleHoldings';
import { sampleSheet } from '../sample/sampleSheet';
import { loadFromTool, NotSetUp } from './fromTool';
import { loadSheet } from './load';
import { lock, newKey, openKey } from './locked';
import { gridSource } from './source';

const MADE = '2027-01-05T08:00:00.000Z';

/** A copy with the sample data in it. */
async function sample() {
  const { config: _, loadedAt: __, stats: ___, ...sheet } = await loadSheet(gridSource(sampleSheet()), undefined, () => gridSource(sampleHoldings()));
  return { app: 'Finance Tool', version: 1, made: MADE, from: {}, sheet };
}

describe('the copy from the Finance Tool', () => {
  it('gives the same data as the sheet that it was made from', async () => {
    const key = await openKey(newKey());
    const file = await lock(JSON.stringify(await sample()), key);
    const { stats: _, ...sheet } = await loadSheet(gridSource(sampleSheet()), () => new Date(MADE), () => gridSource(sampleHoldings()));
    const { signature: __, ...data } = await loadFromTool({ connected: true, key, download: async () => file });
    expect(data).toEqual({ ...sheet, signature: undefined });
  });

  it('says what has to be done first', async () => {
    const [key, other] = [await openKey(newKey()), await openKey(newKey())];
    const file = await lock(JSON.stringify(await sample()), key);
    const why = (some: object) => loadFromTool({ connected: true, key, download: async () => file, ...some }).then(() => null, (e: unknown) => (e instanceof NotSetUp ? e.message : `not that: ${String(e)}`));
    expect(await why({ connected: false })).toContain('Connect Dropbox');
    expect(await why({ key: null })).toContain('needs the key');
    expect(await why({ download: async () => null })).toContain('hasn’t put a copy');
    expect(await why({ key: other })).toContain('another key now');
    expect(await why({})).toBeNull();
    expect(await why({ download: async () => file.slice(0, 200) })).toContain('not that');
  });
});
