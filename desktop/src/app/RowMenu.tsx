/** The menu that puts rows into a tab and takes them out, under its button or where the right mouse button was pressed. */
import { useImperativeHandle, useRef, useState, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { plural } from './format';

export interface RowMenuHandle {
  openAt(x: number, y: number): void;
}

interface Props {
  ref?: Ref<RowMenuHandle>;
  /** The first and the last row that are selected, by their numbers in the sheet. Null when it is all of them, or when only a part of the list is shown. */
  rows: { first: number; last: number } | null;
  isPart: boolean;
  /** What is in the first of them. */
  about: string;
  onInsert: (isBelow: boolean) => void;
  onRemove: () => void;
}

/** About how big it is, to keep it in the window. */
const [WIDE, HIGH] = [270, 175];

export function RowMenu({ ref, rows, isPart, about, onInsert, onRemove }: Props) {
  const menu = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useImperativeHandle(ref, () => ({
    openAt(x, y) {
      menu.current!.hidePopover();
      flushSync(() => setAt({ x: Math.max(4, Math.min(x, window.innerWidth - WIDE)), y: Math.max(4, Math.min(y, window.innerHeight - HIGH)) }));
      menu.current!.showPopover();
    },
  }));
  const { first, last } = rows ?? { first: 0, last: 0 };
  const some = first === last ? 'a row' : plural(last - first + 1, 'row');
  const all: [name: string, hint: string, go: () => void][] = [
    [`Insert ${some} above row ${first}`, 'Ctrl and +', () => onInsert(false)],
    [`Insert ${some} below row ${last}`, 'Formulas that the rows around it share go on in it', () => onInsert(true)],
    [first === last ? `Remove row ${first}` : `Remove rows ${first} to ${last}`, `${about ? `${first === last ? '' : 'From '}${about} · ` : ''}Ctrl and −`, onRemove],
  ];
  return (
    <span className="actions">
      <button className="adds" popoverTarget="tab-rows" disabled={!rows} title={isPart ? 'Show the whole list to put rows in or take them out' : 'Insert or remove rows here. A right-click on a row does that too.'}>
        Rows <span aria-hidden="true">▾</span>
      </button>
      <div
        ref={menu}
        id="tab-rows"
        className="menu-list"
        popover="auto"
        style={at ? { inset: `${at.y}px auto auto ${at.x}px` } : undefined}
        onToggle={(e) => (e.newState === 'closed' ? setAt(null) : e.currentTarget.querySelector('button')?.focus())}
      >
        {all.map(([name, hint, go]) => (
          <button key={name} popoverTarget="tab-rows" popoverTargetAction="hide" onClick={go}>
            {name}
            <small className="muted">{hint}</small>
          </button>
        ))}
      </div>
    </span>
  );
}
