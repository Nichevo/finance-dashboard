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
}

export type Lines = 'rows' | 'columns';

export interface LineMenuHandle {
  /** On a cell, the menu is about its row and its column. */
  openAt(x: number, y: number, what: Lines[]): void;
}

interface Props {
  ref?: Ref<LineMenuHandle>;
  /** Null when it is all of them, or when they can't come and go now. */
  rows: Picked | null;
  columns: Picked | null;
  /** Why rows can't, when that isn't about what is selected. */
  whyNot?: string;
  onInsert: (what: Lines, isBehind: boolean) => void;
  onRemove: (what: Lines) => void;
  /** Makes the columns as wide as what is in them. */
  onFit: () => void;
}

const about = ({ first, last, about: words }: Picked) => (words ? `${first === last ? '' : 'From '}${words} · ` : '');

export function LineMenu({ ref, rows, columns, whyNot, onInsert, onRemove, onFit }: Props) {
  const menu = useRef<MenuHandle>(null);
  const choices = (what: Lines, picked: Picked | null, isShort = false): Choice[] => {
    if (!picked) return [];
    const { first, last } = picked;
    const [one, isRow] = [what === 'rows' ? 'row' : 'column', what === 'rows'];
    const some = first === last ? `a ${one}` : plural(last - first + 1, one);
    const name = (n: number) => (isRow ? String(n) : colLetters(n));
    const key = (sign: string) => `Ctrl and ${sign}${isRow ? '' : ', after a click on its letter'}`;
    const all: Choice[] = [
      { name: `Insert ${some} ${isRow ? 'above row' : 'left of'} ${name(first)}`, hint: key('+'), go: () => onInsert(what, false) },
      { name: `Insert ${some} ${isRow ? 'below row' : 'right of'} ${name(last)}`, hint: `Formulas that the ${what} around it share go on in it`, go: () => onInsert(what, true) },
      { name: first === last ? `Remove ${one} ${name(first)}` : `Remove ${what} ${name(first)} to ${name(last)}`, hint: `${about(picked)}${key('−')}`, go: () => onRemove(what) },
      ...(isRow ? [] : [{ name: first === last ? 'Fit it to what is in it' : 'Fit them to what is in them', hint: 'Or drag the line beside its letter', go: onFit }]),
    ];
    return isShort ? all.map(({ name: n, go }) => ({ name: n, go })) : all;
  };
  const picked = { rows, columns };
  useImperativeHandle(ref, () => ({
    openAt(x, y, what) {
      const groups = what.map((w) => choices(w, picked[w], what.length > 1)).filter((g) => g.length);
      if (groups.length) menu.current!.openAt(x, y, groups);
    },
  }));
  return (
    <>
      <MenuButton id="tab-rows" disabled={!rows} title={whyNot ?? 'Insert or remove rows here. A right-click on a row does that too.'} groups={[choices('rows', rows)]}>
        Rows <span aria-hidden="true">▾</span>
      </MenuButton>
      <MenuButton id="tab-columns" disabled={!columns} title="Insert, remove or widen columns here. A right-click on a letter does that too." groups={[choices('columns', columns)]}>
        Columns <span aria-hidden="true">▾</span>
      </MenuButton>
      <MenuAt ref={menu} id="tab-lines" />
    </>
  );
}
