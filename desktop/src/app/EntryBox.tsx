/** The box that a cell is typed into. While a formula is typed, a click on another cell can put its name in. */
import { useImperativeHandle, useLayoutEffect, useRef, type InputHTMLAttributes, type Ref } from 'react';
import { withName, type Typing } from './refer';

export interface EntryBoxHandle {
  /** Puts this name in where a formula that is being typed goes on with one. False when it doesn't. */
  take(name: string): boolean;
}

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  ref?: Ref<EntryBoxHandle>;
  text: string;
  onText: (text: string) => void;
}

export function EntryBox({ ref, text, onText, ...rest }: Props) {
  const box = useRef<HTMLInputElement>(null);
  const put = useRef<Typing['put']>(undefined);
  /** Where the next letter goes, once the text with the name in it is there. */
  const caret = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (caret.current !== null) box.current!.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  });
  useImperativeHandle(ref, () => ({
    take: (name) => {
      const el = box.current!;
      const next = document.activeElement === el ? withName({ text, caret: el.selectionEnd ?? text.length, put: put.current }, name) : null;
      if (!next) return false;
      put.current = next.put;
      caret.current = next.caret;
      onText(next.text);
      return true;
    },
  }));
  return (
    <input
      ref={box}
      {...rest}
      value={text}
      onChange={(e) => {
        put.current = undefined;
        caret.current = null;
        onText(e.target.value);
      }}
    />
  );
}
