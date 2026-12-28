/** Small menus: under a button, or where the right mouse button was pressed. */
import { useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';

export interface Choice {
  name: string;
  hint?: string;
  /** Missing when it can't be chosen now. */
  go?: () => void;
}

/** Each group has a line between it and the next one. The menu closes first, because what is chosen can take the button away. */
function Choices({ id, groups }: { id: string; groups: Choice[][] }) {
  return groups.map((group, i) => (
    <div key={group[0]?.name ?? i} role="group">
      {group.map(({ name, hint, go }) => (
        <button key={`${name} ${hint ?? ''}`} disabled={!go} onClick={() => (document.getElementById(id)?.hidePopover(), go!())}>
          {name}
          {hint && <small className="muted">{hint}</small>}
        </button>
      ))}
    </div>
  ));
}

const focusFirst = (menu: HTMLElement) => menu.querySelector<HTMLElement>('button:not(:disabled)')?.focus();

interface ButtonProps {
  /** Also the name of the menu for the browser, so there can be only one with it. */
  id: string;
  children: ReactNode;
  label?: string;
  title?: string;
  disabled?: boolean;
  className?: string;
  groups: Choice[][];
}

export function MenuButton({ id, children, label, title, disabled, className, groups }: ButtonProps) {
  return (
    <span className="actions">
      <button className={className} popoverTarget={id} disabled={disabled} title={title} aria-label={label} style={{ anchorName: `--${id}` } as CSSProperties}>
        {children}
      </button>
      <div id={id} className="menu-list" popover="auto" style={{ positionAnchor: `--${id}` } as CSSProperties} onToggle={(e) => e.newState === 'open' && focusFirst(e.currentTarget)}>
        <Choices id={id} groups={groups} />
      </div>
    </span>
  );
}

export interface MenuHandle {
  openAt(x: number, y: number, groups: Choice[][]): void;
}

/** A menu that opens anywhere in the window. */
export function MenuAt({ ref, id }: { ref: Ref<MenuHandle>; id: string }) {
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ x: number; y: number; groups: Choice[][] } | null>(null);
  useImperativeHandle(ref, () => ({
    openAt(x, y, groups) {
      const el = menu.current!;
      el.hidePopover();
      flushSync(() => setOpen({ x, y, groups }));
      el.showPopover();
      // It stays in the window.
      const { width, height } = el.getBoundingClientRect();
      setOpen({ x: Math.max(4, Math.min(x, window.innerWidth - width - 4)), y: Math.max(4, Math.min(y, window.innerHeight - height - 4)), groups });
    },
  }));
  return (
    <span className="actions">
      <div ref={menu} id={id} className="menu-list" popover="auto" style={open ? { inset: `${open.y}px auto auto ${open.x}px` } : undefined} onToggle={(e) => (e.newState === 'closed' ? setOpen(null) : focusFirst(e.currentTarget))}>
        <Choices id={id} groups={open?.groups ?? []} />
      </div>
    </span>
  );
}
