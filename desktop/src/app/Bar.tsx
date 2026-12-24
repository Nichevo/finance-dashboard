/** The line above a big table that says what the chosen cell is, with a box to change it in. */
import { useState, type ReactNode, type Ref } from 'react';
import { EntryBox, type EntryBoxHandle } from './EntryBox';

interface Props {
  /** The box, when there is one. */
  ref?: Ref<EntryBoxHandle>;
  name: string;
  /** Opens what the column itself can be changed in. Missing when it can't be changed. */
  onColumn?: () => void;
  /** Which month, or what else the row is. */
  where: string;
  /** What can be edited here. Null when nothing can. */
  text: string | null;
  /** Says why when it can't be that. */
  onType: (text: string) => string | null;
  onDone: () => void;
  figure?: string;
  says: string;
  /** What comes under that in smaller letters. */
  more?: ReactNode;
  /** Goes to another table, for more about this cell. */
  link?: { text: string; go: () => void };
  /** Buttons behind it. `send` types something into the cell. */
  children?: (send: (text: string) => void) => ReactNode;
}

export function Bar({ ref, name, onColumn, where, text, onType, onDone, figure, says, more, link, children }: Props) {
  const [typed, setTyped] = useState<string | null>(null);
  /** Why it can't be what was typed. */
  const [why, setWhy] = useState<string | null>(null);
  const change = (t: string | null) => {
    setTyped(t);
    setWhy(null);
  };
  const send = (t: string) => {
    const problem = onType(t);
    if (problem !== null) return setWhy(problem);
    change(null);
    onDone();
  };
  return (
    <div className="card cell-bar">
      <span className="where">
        {onColumn ? (
          <button className="link" onClick={onColumn} title="Change this column">
            <strong>{name}</strong> <span aria-hidden="true">✎</span>
          </button>
        ) : (
          <strong>{name}</strong>
        )}
        <small className="muted" title={where}>
          {where}
        </small>
      </span>
      {text !== null && (
        <EntryBox
          ref={ref}
          aria-label="What is in this cell"
          className={why ? 'bad' : undefined}
          aria-invalid={!!why}
          text={typed ?? text}
          onText={change}
          onFocus={(x) => x.target.select()}
          onBlur={() => typed !== null && !why && send(typed)}
          onKeyDown={(x) => {
            if (x.key === 'Enter') send(typed ?? text);
            else if (x.key === 'Escape') (change(null), onDone());
          }}
        />
      )}
      <span className="says">
        {why ? (
          <span className="bad">{why}</span>
        ) : (
          <>
            <span className="cut" title={says}>
              {figure && <strong className="amount">{figure}</strong>} <span className="muted">{says}</span>
            </span>
            <small className="cut muted" title={typeof more === 'string' ? more : undefined}>
              {more}
              {more && link && ' · '}
              {link && (
                <button className="link" onClick={link.go}>
                  {link.text}
                </button>
              )}
            </small>
          </>
        )}
      </span>
      {children?.(send)}
    </div>
  );
}

/** What several chosen cells come to. */
export const sumText = (picked: number[], write: (n: number) => string) => {
  const sum = picked.reduce((a, b) => a + b, 0);
  return `Sum ${write(sum)} · Average ${write(sum / picked.length)} · ${picked.length} cells`;
};
