/** The menus that put rows and columns into a tab and take them out, above the table or where the right mouse button was pressed. */
import { useImperativeHandle, useRef, type Ref } from 'react';
import { colLetters } from '../model/xlsx';
import { plural } from './format';
import { MenuAt, MenuButton, type Choice, type MenuHandle } from './Menu';

/** The first and the last line that are selected, by their numbers in the sheet, and what the first of them has in it. */
export interface Picked {
  first: number;
  last: number;
  about: string;
  /** How many there are, when they aren't next to each other in the sheet. */
  apart?: number;
  /** They are in a list that is sorted, or that shows only some of its rows. */
  isListed?: boolean;
  /** Those between them that are out of sight. */
  away?: number[];
}

export type Lines = 'rows' | 'columns';

export interface LineMenuHandle {
  /** On a cell, the menu is about its row and its column. False when there is nothing to choose. */
  openAt(x: number, y: number, what: Lines[]): boolean;
}

interface Props {
  ref?: Ref<LineMenuHandle>;
  /** Null when it is all of them, or when they can't come and go now. */
  rows: Picked | null;
  columns: Picked | null;
  /** How many rows and columns stay in view. */
  stays: Record<Lines, number>;
  /** Why rows can't, when that isn't about what is selected. */
  whyNot?: string;
  onInsert: (what: Lines, isBehind: boolean) => void;
  onRemove: (what: Lines) => void;
  /** Takes them out of sight. What is in them still counts. */
  onHide: (what: Lines) => void;
  onShow: (what: Lines, lines: number[]) => void;
  /** All that is out of sight. */
  hidden: Record<Lines, number[]>;
  /** Those that Google hides and that are shown here. */
  again: Record<Lines, number[]>;
  onAgain: (what: Lines) => void;
  /** Keeps all of them up to this one in view, or none. */
  onStay: (what: Lines, upTo: number) => void;
  /** Makes the columns as wide as what is in them. */
  onFit: () => void;
  /** What the columns are called, for a list by itself. Its headings and its names stay in view anyway. */
  named?: (col: number) => string;
  /** Gives the column another name. */
  onName?: (col: number) => void;
  /** The column that a list can be sorted by. */
  at: number;
  /** Opens what does that, at this place in the window. */
  onList: (x: number, y: number) => void;
}

const hiddenOf = (n: number, one: string) => (n === 1 ? `hidden ${one}` : plural(n, `hidden ${one}`));
const about = ({ first, last, about: words }: Picked) => (words ? `${first === last ? '' : 'From '}${words} · ` : '');

export function LineMenu({ ref, rows, columns, stays, whyNot, onInsert, onRemove, onHide, onShow, hidden, again, onAgain, onStay, onFit, named, onName, at, onList }: Props) {
  const menu = useRef<MenuHandle>(null);
  const picked = { rows, columns };
  const columnOf = (col: number) => (named?.(col) ? `“${named(col)}”` : colLetters(col));
  const bare = (all: Choice[]) => all.map(({ name, go }) => ({ name, go }));
  /** Which of them stay in view while the others scroll. */
  const staying = (what: Lines, picked: Picked | null): Choice[] => {
    if (named) return [];
    const [kept, last] = [stays[what], picked?.last ?? 0];
    const isRow = what === 'rows';
    const upTo = last === 1 ? (isRow ? 'row 1' : 'column A') : isRow ? `rows 1 to ${last}` : `columns A to ${colLetters(last)}`;
    return [
      ...(picked && last !== kept && !picked.isListed ? [{ name: `Keep ${upTo} in view`, hint: `The ${isRow ? 'headings stay when you scroll down' : 'names stay when you scroll to the side'}`, go: () => onStay(what, last) }] : []),
      ...(kept ? [{ name: `Let all ${what} scroll`, hint: `Now ${isRow ? (kept === 1 ? 'row 1 stays' : `rows 1 to ${kept} stay`) : kept === 1 ? 'column A stays' : `columns A to ${colLetters(kept)} stay`} in view`, go: () => onStay(what, 0) }] : []),
    ];
  };
  const choices = (what: Lines, picked: Picked | null): Choice[] => {
    if (!picked) return [];
    const { first, last, apart, away = [] } = picked;
    // Nobody can tell where a new row would go then.
    if (apart) return [{ name: `Remove these ${plural(apart, 'row')}`, hint: 'The rows between them that aren’t shown stay', go: () => onRemove(what) }];
    const [one, isRow] = [what === 'rows' ? 'row' : 'column', what === 'rows'];
    const some = first === last ? `a ${one}` : plural(last - first + 1, one);
    const name = (n: number) => (isRow ? String(n) : columnOf(n));
    const key = (sign: string) => `Ctrl and ${sign}${isRow ? '' : `, after a click on its ${named ? 'name' : 'letter'}`}`;
    return [
      { name: `Insert ${some} ${isRow ? 'above row' : 'left of'} ${name(first)}`, hint: key('+'), go: () => onInsert(what, false) },
      { name: `Insert ${some} ${isRow ? 'below row' : 'right of'} ${name(last)}`, hint: `Formulas that the ${what} around it share go on in it`, go: () => onInsert(what, true) },
      { name: first === last ? `Remove ${one} ${name(first)}` : `Remove ${what} ${name(first)} to ${name(last)}`, hint: `${away.length ? `Also the ${away.length === 1 ? 'one' : away.length} between them that you can’t see · ` : named && !isRow ? '' : about(picked)}${key('−')}`, go: () => onRemove(what) },
      ...(away.length ? [{ name: `Show the ${hiddenOf(away.length, one)} between them`, go: () => onShow(what, away) }] : []),
      { name: first === last ? `Hide ${one} ${name(first)}` : `Hide ${what} ${name(first)} to ${name(last)}`, hint: `What is in ${first === last ? 'it' : 'them'} still counts. The + ${isRow ? 'beside the numbers' : 'in the headings'} brings ${first === last ? 'it' : 'them'} back`, go: () => onHide(what) },
      ...(!isRow && onName && first === last ? [{ name: `Give ${name(first)} another name`, hint: 'Or a double click on its name', go: () => onName(first) }] : []),
      ...(isRow ? [] : [{ name: first === last ? 'Fit it to what is in it' : 'Fit them to what is in them', hint: `Or drag the line beside its ${named ? 'name' : 'letter'}`, go: onFit }]),
    ];
  };
  /** To see everything, and to fold away again what Google has folded away. */
  const inSight = (what: Lines): Choice[] => {
    // Those between what is selected are in the menu already.
    const n = picked[what]?.away?.length === hidden[what].length ? 0 : hidden[what].length;
    const [m, one] = [again[what].length, what === 'rows' ? 'row' : 'column'];
    return [
      ...(n ? [{ name: `Show the ${hiddenOf(n, one)}`, hint: 'Or choose which, below the table', go: () => onShow(what, hidden[what]) }] : []),
      ...(m ? [{ name: `Hide the ${m === 1 ? one : plural(m, one)} that Google hides`, hint: 'You are showing what is out of sight there', go: () => onAgain(what) }] : []),
    ];
  };
  /** What is about both rows and columns only has room for the names. */
  const groupsFor = (...what: Lines[]) => (what.length > 1 ? what.map((w) => bare(choices(w, picked[w]))) : what.flatMap((w) => [choices(w, picked[w]), inSight(w), staying(w, picked[w])])).filter((g) => g.length);
  useImperativeHandle(ref, () => ({
    openAt(x, y, what) {
      const list: Choice[] = what.includes('columns') ? [{ name: `Sort or filter by ${named ? '' : 'column '}${columnOf(at)}…`, go: () => onList(x, y) }] : [];
      const groups = [list, ...groupsFor(...what)].filter((g) => g.length);
      if (groups.length) menu.current!.openAt(x, y, groups);
      return groups.length > 0;
    },
  }));
  return (
    <>
      <MenuButton id="tab-rows" disabled={!rows} title={whyNot ?? 'Insert, remove or hide rows here, or keep the first ones in view. A right-click on a number does that too.'} groups={groupsFor('rows')}>
        Rows <span aria-hidden="true">▾</span>
      </MenuButton>
      <MenuButton id="tab-columns" disabled={!columns} title={named ? 'Insert, remove, hide, widen or rename columns here. A right-click on a name does that too.' : 'Insert, remove, hide or widen columns here, or keep the first ones in view. A right-click on a letter does that too.'} groups={groupsFor('columns')}>
        Columns <span aria-hidden="true">▾</span>
      </MenuButton>
      <MenuAt ref={menu} id="tab-lines" />
    </>
  );
}
