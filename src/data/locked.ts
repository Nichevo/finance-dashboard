/**
 * Locks a text with a key, so that only somebody with that key can read it: made smaller, then AES-256-GCM, which also
 * notices when anything in it was changed. The Finance Tool locks with this file and the app unlocks with it.
 *
 *   "FINLOCK1" · 4 bytes that tell which key · 12 random bytes · what is locked
 */
const MARK = new TextEncoder().encode('FINLOCK1');
const HEAD = MARK.length + 4;
const START = HEAD + 12;

/** Without I, L, O and U, which are easy to mistake for something else. */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

type Bytes = Uint8Array<ArrayBuffer>;

export class WrongKey extends Error {}

/** A new key: 32 random bytes, as groups of letters and digits that can be typed over. */
export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  const letters = bits.padEnd(260, '0').match(/.{5}/g)!.map((five) => LETTERS[parseInt(five, 2)]);
  return letters.join('').match(/.{4}/g)!.join('-');
}

/** The bytes of a key as it was typed or pasted. Null when it isn't a whole one. */
export function keyBytes(key: string): Bytes | null {
  const letters = key.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (letters.length !== 52 || [...letters].some((c) => !LETTERS.includes(c))) return null;
  const bits = [...letters].map((c) => LETTERS.indexOf(c).toString(2).padStart(5, '0')).join('');
  if (/1/.test(bits.slice(256))) return null;
  return Uint8Array.from({ length: 32 }, (_, i) => parseInt(bits.slice(i * 8, i * 8 + 8), 2));
}

/** A key that can be used, and kept, without anyone being able to read it back. */
export interface OpenKey {
  key: CryptoKey;
  /** The first bytes of its fingerprint, which say nothing about the key itself. */
  mark: Bytes;
}

export async function openKey(text: string): Promise<OpenKey> {
  const bytes = keyBytes(text);
  if (!bytes) throw new WrongKey('This isn’t a whole key. It has 13 groups of 4 letters and digits.');
  const mark = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 4);
  return { key: await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']), mark };
}

const through = async (bytes: Bytes, by: CompressionStream | DecompressionStream): Promise<Bytes> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(by)).arrayBuffer());

export async function lock(text: string, { key, mark }: OpenKey): Promise<Bytes> {
  const small = await through(new TextEncoder().encode(text), new CompressionStream('gzip'));
  const out = new Uint8Array(START + small.length + 16);
  out.set(MARK);
  out.set(mark, MARK.length);
  const iv = crypto.getRandomValues(out.subarray(HEAD, START));
  out.set(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: out.slice(0, HEAD) }, key, small)), START);
  return out;
}

export async function unlock(bytes: Bytes, { key, mark }: OpenKey): Promise<string> {
  if (bytes.length < START + 16 || MARK.some((b, i) => bytes[i] !== b)) throw new Error('This file isn’t a locked copy from the Finance Tool.');
  if (mark.some((b, i) => bytes[MARK.length + i] !== b)) throw new WrongKey('The copy was locked with another key.');
  let small: ArrayBuffer;
  try {
    small = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(HEAD, START), additionalData: bytes.slice(0, HEAD) }, key, bytes.slice(START));
  } catch {
    throw new Error('The locked copy is damaged. The next one that the Finance Tool makes replaces it.');
  }
  return new TextDecoder().decode(await through(new Uint8Array(small), new DecompressionStream('gzip')));
}
