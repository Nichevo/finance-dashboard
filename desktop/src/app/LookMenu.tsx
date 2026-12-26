/** What the selected cells look like: bold, colours, on which side they stand and how their numbers are written. */
import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { asShown } from '../model/asShown';
import { colourName, FILLS, INKS, type Colour } from '../model/colours';
import type { Dress } from '../model/tabLooks';
import type { Look } from '../model/xlsx';

/** How numbers can be written, each with the number that shows it best. */
const FORMATS: [name: string, format: string | null, example: number][] = [
  ['Plain', null, 1234.5],
  ['Whole numbers', '#,##0', 1234.5],
  ['Two digits behind the point', '#,##0.00', 1234.5],
  ['Whole dollars', '"$"#,##0', 1234.5],
  ['Dollars and cents', '"$"#,##0.00', 1234.5],
  ['Percentage', '0%', 0.125],
  ['Percentage, with two digits behind the point', '0.00%', 0.125],
  ['Day', 'd/mm/yyyy', 46357],
  ['Month', 'mmm yyyy', 46357],
];

const SIDES = [
  ['left', 'To the left', 'M2 3h12M2 8h7M2 13h10'],
  ['center', 'In the middle', 'M2 3h12M4.5 8h7M3 13h10'],
  ['right', 'To the right', 'M2 3h12M7 8h7M4 13h10'],
] as const;

/** Takes all of it off. */
export const PLAIN: Dress = { bold: null, italic: null, fill: null, ink: null, side: null, format: null };

/** The most colours of the tab itself that there is room for. */
const OWN = 8;

interface Props {
  /** The cells that it is about, such as "B4 to G4". */
  cells: string;
  /** What the first of them looks like. */
  look: Look;
  /** The colours that this tab has already, those with the most cells first. */
  own: { fill: string[]; ink: string[] };
  /** Why it can't change now. */
  whyNot?: string;
  onDress: (change: Dress) => void;
  onDigits: (by: 1 | -1) => void;
  /** Gives them the look of what was copied. Missing when nothing was. */
  onLike?: () => void;
  /** It was closed with a key, so the table can go on. */
  onDone: () => void;
}

function Colours({ label, part, all, own, value, none, onDress }: { label: string; part: 'fill' | 'ink'; all: Colour[][]; own: string[]; value: string | undefined; none: string; onDress: Props['onDress'] }) {
  const pick = (hex: string | null, name: string) => (
    <button key={hex ?? ''} className={hex === null ? 'colour none' : 'colour'} aria-pressed={(value ?? null) === hex} aria-label={`${label}: ${name}`} title={name[0].toUpperCase() + name.slice(1)} style={hex === null ? undefined : { background: `#${hex}` }} onClick={() => onDress({ [part]: hex })} />
  );
  const more = own.filter((hex) => !all.flat().some((c) => c.hex === hex)).slice(0, OWN);
  return (
    <div role="group" aria-label={label}>
      <small className="muted">{label}</small>
      <div className="colours">
        {all.map((line, i) => (
          <Fragment key={i}>
            {i ? <span /> : pick(null, none)}
            {line.map((c) => pick(c.hex, c.name))}
          </Fragment>
        ))}
        <label className="colour other" title="Another colour">
          +
          {/* While someone looks for a colour this has many of them, and only the last one counts. */}
          <input
            key={value}
            type="color"
            aria-label={`${label}: another colour`}
            defaultValue={`#${value ?? (part === 'fill' ? 'ffffff' : '000000')}`}
            ref={(el) => {
              const onChange = () => onDress({ [part]: el!.value.slice(1).toUpperCase() });
              el?.addEventListener('change', onChange);
              return () => el?.removeEventListener('change', onChange);
            }}
          />
        </label>
      </div>
      {more.length > 0 && (
        <div className="colours">
          <small className="muted">In this tab</small>
          {more.map((hex) => pick(hex, colourName(hex)))}
        </div>
      )}
    </div>
  );
}

export function LookMenu({ cells, look, own, whyNot, onDress, onDigits, onLike, onDone }: Props) {
  const turn = (name: string, isOn: boolean, title: string, what: ReactNode, change: Dress) => (
    <button key={name} aria-pressed={isOn} aria-label={name} title={title} onClick={() => onDress(change)}>
      {what}
    </button>
  );
  return (
    <span className="look-menu">
      <button popoverTarget="tab-look" disabled={!!whyNot} title={whyNot ?? 'Bold, colours, and how numbers are written'} style={{ anchorName: '--tab-look' } as CSSProperties}>
        Look <span aria-hidden="true">▾</span>
      </button>
      <div
        id="tab-look"
        className="menu-list look-list"
        popover="auto"
        role="dialog"
        aria-label={`The look of ${cells}`}
        style={{ positionAnchor: '--tab-look' } as CSSProperties}
        onToggle={(e) => {
          if (e.newState === 'open') e.currentTarget.querySelector('button')!.focus();
          else if (document.activeElement === e.currentTarget.previousElementSibling) onDone();
        }}
      >
        <div className="row">
          <span className="zoom" role="group" aria-label="Letters">
            {turn('Bold', !!look.bold, 'Bold (Ctrl+B)', <b>B</b>, { bold: look.bold ? null : true })}
            {turn('Italic', !!look.italic, 'Italic (Ctrl+I)', <i>I</i>, { italic: look.italic ? null : true })}
          </span>
          <span className="zoom" role="group" aria-label="Side">
            {SIDES.map(([side, name, lines]) => turn(name, look.side === side, look.side === side ? 'As usual again' : name, (
              <svg viewBox="0 0 16 16" width="14" height="14" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <path d={lines} />
              </svg>
            ), { side: look.side === side ? null : side }))}
          </span>
          <span className="zoom" role="group" aria-label="Digits behind the point">
            <button onClick={() => onDigits(-1)} aria-label="One digit less" title="One digit less behind the point">
              .0<span aria-hidden="true">←</span>
            </button>
            <button onClick={() => onDigits(1)} aria-label="One digit more" title="One digit more behind the point">
              .00<span aria-hidden="true">→</span>
            </button>
          </span>
        </div>
        <Colours label="Behind it" part="fill" all={FILLS} own={own.fill} value={look.fill} none="no colour" onDress={onDress} />
        <Colours label="Text" part="ink" all={INKS} own={own.ink} value={look.ink} none="black" onDress={onDress} />
        <div role="group" aria-label="Numbers">
          <small className="muted">Numbers</small>
          <div className="formats">
            {FORMATS.map(([name, format, example]) => (
              <button key={name} aria-pressed={(look.format ?? null) === format} aria-label={name} title={name} onClick={() => onDress({ format })}>
                {asShown(example, format ?? undefined)}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <button disabled={!onLike} title={onLike ? 'Only its look, and not what is in it (Ctrl+Alt+V)' : 'Copy a cell first'} onClick={onLike}>
            Like the cell I copied
          </button>
          <button title="Takes off bold, colours, the side and how numbers are written (Ctrl+\)" onClick={() => onDress(PLAIN)}>
            Clear the look
          </button>
        </div>
      </div>
    </span>
  );
}
