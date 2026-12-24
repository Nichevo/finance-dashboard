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

const GROUPS = 7;

/** A new key: 140 random bits, as groups of letters and digits that can be typed over on a phone. */
export function newKey(): string {
  const letters = [...crypto.getRandomValues(new Uint8Array(GROUPS * 4))].map((b) => LETTERS[b % 32]);
  return letters.join('').match(/.{4}/g)!.join('-');
}

/** A key the way that it is written, from what was typed or pasted. Null when it isn't a whole one. */
export function cleanKey(typed: string): string | null {
  const letters = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return letters.length === GROUPS * 4 && [...letters].every((c) => LETTERS.includes(c)) ? letters.match(/.{4}/g)!.join('-') : null;
}

const hash = async (bytes: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

/** A key that can be used, and kept, without anyone being able to read it back. */
export interface OpenKey {
  key: CryptoKey;
  /** The first bytes of its fingerprint, which say nothing about the key itself. */
  mark: Bytes;
}

export async function openKey(typed: string): Promise<OpenKey> {
  const written = cleanKey(typed);
  if (!written) throw new WrongKey(`This isn’t a whole key. It has ${GROUPS} groups of 4 letters and digits.`);
  const bytes = await hash(new TextEncoder().encode(`Finance Tool ${written}`));
  return { key: await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']), mark: (await hash(bytes)).slice(0, 4) };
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
