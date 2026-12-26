/** The colours to choose from. They are Google's own, by the names that its lists give them, so both look the same. */

export interface Colour {
  name: string;
  hex: string;
}

const KINDS = ['red', 'orange', 'yellow', 'green', 'cyan', 'blue', 'purple', 'magenta'];
const row = (name: (kind: string) => string, all: string): Colour[] => all.split(' ').map((hex, i) => ({ name: name(KINDS[i]), hex }));

/** Behind a cell, in rows. Light ones, that black text can be read on. */
export const FILLS: Colour[][] = [
  [...row((k) => `light ${k} 3`, 'F4CCCC FCE5CD FFF2CC D9EAD3 D0E0E3 CFE2F3 D9D2E9 EAD1DC'), { name: 'light grey 3', hex: 'F3F3F3' }, { name: 'light grey 1', hex: 'D9D9D9' }],
  [...row((k) => `light ${k} 2`, 'EA9999 F9CB9C FFE599 B6D7A8 A2C4C9 9FC5E8 B4A7D6 D5A6BD'), { name: 'dark grey 1', hex: 'B7B7B7' }, { name: 'dark grey 2', hex: '999999' }],
];

/** For text. Dark ones, that can be read on white, and white for a dark colour behind it. */
export const INKS: Colour[][] = [
  [...row((k) => `dark ${k} 2`, '990000 B45F06 BF9000 38761D 134F5C 0B5394 351C75 741B47'), { name: 'dark grey 3', hex: '666666' }, { name: 'white', hex: 'FFFFFF' }],
];

const NAMES = new Map([...FILLS.flat(), ...INKS.flat(), { name: 'black', hex: '000000' }].map((c) => [c.hex, c.name]));
/** What Google calls it, or else its number. */
export const colourName = (hex: string): string => NAMES.get(hex) ?? `#${hex}`;
