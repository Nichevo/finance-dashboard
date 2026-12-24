import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { matches, NOT_COUNTED, type CategoryName } from './categories';
import { catKey, squash } from '../model/text';

interface Option {
  /** The category, '' for not counted. */
  value: string;
  label: string;
  hint?: string;
}

interface Props {
  /** Best guess first. Enter takes it while nothing is typed. */
  guesses: string[];
  names: CategoryName[];
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  onPick: (category: string) => void;
  onCancel?: () => void;
  inputRef?: (el: HTMLInputElement | null) => void;
}

function optionsFor(typed: string, guesses: string[], names: CategoryName[]): { options: Option[]; onlyNew: boolean } {
  const found = matches(typed, names).slice(0, 40).map(({ name, old }): Option => ({ value: name, label: name, ...(old ? { hint: `Last used ${old}` } : {}) }));
  const notCounted: Option = { value: '', label: NOT_COUNTED, hint: 'Left out of every total' };
  if (!squash(typed)) {
    const first = guesses.map((n): Option => (n ? { value: n, label: n, hint: 'Guess' } : { ...notCounted, hint: 'Guess' }));
    const rest = found.filter((o) => !guesses.includes(o.value));
    return { options: [...first, ...(guesses.includes('') ? [] : [notCounted]), ...rest], onlyNew: false };
  }
  const options = found;
  if (catKey(NOT_COUNTED).startsWith(catKey(typed))) options.push(notCounted);
  const onlyNew = options.length === 0;
  if (!names.some((n) => catKey(n.name) === catKey(typed))) options.push({ value: squash(typed), label: `Add “${squash(typed)}”`, hint: 'New category' });
  return { options, onlyNew };
}

/** A box to find a category in: type a few letters, or use the arrow keys, then press Enter. */
export function CategoryInput({ guesses, names, label, placeholder, autoFocus, onPick, onCancel, inputRef }: Props) {
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const { options, onlyNew } = optionsFor(typed, guesses, names);
  // A new category needs an arrow key or a click, so that a typing slip can't make one.
  const active = onlyNew && at === 0 ? -1 : Math.min(Math.max(at, 0), options.length - 1);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const reset = () => {
    setTyped('');
    setOpen(false);
    setAt(0);
  };
  const pick = (category: string) => {
    reset();
    onPick(category);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      // Enter alone takes the first guess already, so the first arrow press goes to the second one.
      if (!open) setAt(guesses.length > 1 ? 1 : 0);
      else if (onlyNew) setAt(1);
      else setAt((active + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
      setOpen(true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = onlyNew && at > 0 ? options[0] : options[active];
      if (open && chosen) pick(chosen.value);
      else if (!typed && guesses.length) pick(guesses[0]);
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      if (typed || open) reset();
      else onCancel?.();
    }
  };

  return (
    <div className="combo">
      <input
        ref={inputRef}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          setAt(0);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
        onClick={() => setOpen(true)}
        onBlur={() => {
          reset();
          onCancel?.();
        }}
      />
      {open && options.length > 0 && (
        <ul className="combo-list" role="listbox" id={id} ref={list}>
          {options.map((o, i) => (
            <li
              key={`${o.value}|${o.label}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={onlyNew ? at > 0 : i === active}
              // Mouse down, because a click would come after the box loses focus and closes the list.
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o.value);
              }}
              onMouseMove={() => setAt(onlyNew ? 1 : i)}
            >
              <span>{o.label}</span>
              {o.hint && <small>{o.hint}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
