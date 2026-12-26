/**
 * Writes .xlsx files that Excel, LibreOffice and Google Sheets open: values,
 * formulas with their results, and just enough style to read them by.
 */
import { strToU8, zipSync, type Zippable } from 'fflate';
import { colLetters, type Look as SheetLook } from './xlsx';

/** What each kind of cell looks like: its number format, and its font. */
const LOOKS = {
  plain: [0, 'plain'],
  head: [0, 'bold'],
  /** The name over a block of columns, which has a dark colour behind it. */
  band: [0, 'white'],
  day: [164, 'plain'],
  month: [165, 'bold'],
  money: [4, 'plain'],
  /** Whole dollars. A figure of nothing stays blank, so that the others stand out. */
  total: [166, 'plain'],
  sum: [166, 'bold'],
  /** One that was typed in is blue, as people who work with money do it. */
  typed: [166, 'blue'],
  share: [167, 'bold'],
  percent: [167, 'plain'],
  /** A percentage that was typed in. */
  growth: [167, 'blue'],
  /** What one dollar buys in another currency. */
  rate: [168, 'plain'],
} as const;
export type Look = keyof typeof LOOKS;

const CALIBRI = '<name val="Calibri"/><family val="2"/>';
const FONTS = {
  plain: `<sz val="11"/>${CALIBRI}`,
  bold: `<b/><sz val="11"/>${CALIBRI}`,
  white: `<b/><sz val="11"/><color rgb="FFFFFFFF"/>${CALIBRI}`,
  blue: `<sz val="11"/><color rgb="FF0000FF"/>${CALIBRI}`,
};
/** The font that sheets of Google have. */
const fontLike = ({ bold, italic, ink }: SheetLook) => `${bold ? '<b/>' : ''}${italic ? '<i/>' : ''}<sz val="10"/>${ink ? `<color rgb="FF${ink}"/>` : ''}<name val="Arial"/><family val="2"/>`;

export interface OutCell {
  /** The value, or the formula's result, so that there is something to see before anything is worked out again. */
  v?: string | number | boolean;
  /** Why the formula has no result, such as "#DIV/0!". */
  fault?: string;
  /** A formula, without its "=". */
  f?: string;
  look?: Look;
  /** What it looks like in the sheet that it comes from. Then the other looks don't count. */
  like?: SheetLook;
  /** A number format to use instead of the usual one for that. */
  format?: string;
  /** The colour behind it, such as "E6F2F6". */
  fill?: string;
}

export interface OutTab {
  name: string;
  /** From the first row and column on. Gaps are fine. */
  rows: (OutCell | undefined)[][];
  /** In characters, from the first column on. */
  widths?: number[];
  /** How deep each column folds away under the one in front of it, from the first column on. */
  folds?: number[];
  /** Which of them are folded away. */
  hidden?: boolean[];
  /** How many rows and columns stay in view, and the row to start at below them. */
  freeze?: { rows: number; columns: number; start?: number };
  /** Filter buttons on the first row. */
  filter?: boolean;
  /** The numbers of the rows that are out of sight. */
  hiddenRows?: number[];
  /** Out of sight, until someone chooses to see it. Formulas can look at it all the same. */
  isHidden?: boolean;
}

/** Who made the file and from what, kept in the file's own details. Another program that saves it puts its own name there. */
export interface Maker {
  program: string;
  from: string;
}

const HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DOC = 'http://schemas.openxmlformats.org/officeDocument/2006';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
/** Text for XML, without the control characters that it can't hold. */
// eslint-disable-next-line no-control-regex
const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, (c) => ESCAPES[c]);

/** Collects the styles that cells turn out to need, and numbers them. The first one is that of a cell without a style. */
class Styles {
  private readonly fills = new Map([['none', 0], ['gray125', 1]]);
  private readonly styles = new Map([['0,0,0,', 0]]);
  /** The first number that a file can use for a format of its own is 164. */
  private readonly fonts = Object.values(FONTS);
  private readonly formats = ['d mmm yyyy', 'mmm yyyy', '#,##0;\\-#,##0;', '0.0%', '0.0000'];

  private formatOf(format: string): number {
    if (!this.formats.includes(format)) this.formats.push(format);
    return 164 + this.formats.indexOf(format);
  }

  of({ look = 'plain', format: own, fill, like }: OutCell): number {
    if (like) return this.numberOf(like.format ? this.formatOf(like.format) : 0, fontLike(like), like.fill, like.side);
    const [usual, font] = LOOKS[look];
    // Names can take more than one line.
    return this.numberOf(own ? this.formatOf(own) : usual, FONTS[font], fill, look === 'head' ? 'wrap' : '');
  }

  private numberOf(format: number, font: string, fill?: string, place = ''): number {
    if (fill && !this.fills.has(fill)) this.fills.set(fill, this.fills.size);
    if (!this.fonts.includes(font)) this.fonts.push(font);
    const style = `${format},${this.fonts.indexOf(font)},${fill ? this.fills.get(fill) : 0},${place}`;
    if (!this.styles.has(style)) this.styles.set(style, this.styles.size);
    return this.styles.get(style)!;
  }

  xml(): string {
    const list = (name: string, items: string[]) => `<${name} count="${items.length}">${items.join('')}</${name}>`;
    const fill = (f: string) => `<fill>${/^[\dA-F]{6}$/.test(f) ? `<patternFill patternType="solid"><fgColor rgb="FF${f}"/><bgColor indexed="64"/></patternFill>` : `<patternFill patternType="${f}"/>`}</fill>`;
    const style = (s: string) => {
      const [format, font, back, place] = s.split(',');
      const start = `<xf numFmtId="${format}" fontId="${font}" fillId="${back}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"`;
      return place ? `${start} applyAlignment="1"><alignment ${place === 'wrap' ? 'vertical="bottom" wrapText="1"' : `horizontal="${place}"`}/></xf>` : `${start}/>`;
    };
    return (
      `<styleSheet xmlns="${MAIN}">` +
      list('numFmts', this.formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${esc(f)}"/>`)) +
      list('fonts', this.fonts.map((f) => `<font>${f}</font>`)) +
      list('fills', [...this.fills.keys()].map(fill)) +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      list('cellXfs', [...this.styles.keys()].map(style)) +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    );
  }
}

function view(tab: OutTab, first: boolean): string {
  const { rows = 0, columns = 0, start = rows + 1 } = tab.freeze ?? {};
  const pane = rows && columns ? 'bottomRight' : rows ? 'bottomLeft' : 'topRight';
  const at = `${colLetters(columns + 1)}${start}`;
  const frozen = rows || columns ? `<pane${columns ? ` xSplit="${columns}"` : ''}${rows ? ` ySplit="${rows}"` : ''} topLeftCell="${at}" activePane="${pane}" state="frozen"/><selection pane="${pane}" activeCell="${at}" sqref="${at}"/>` : '';
  return `<sheetViews><sheetView${first ? ' tabSelected="1"' : ''} workbookViewId="0">${frozen}</sheetView></sheetViews>`;
}

/** The .xlsx file with these tabs. */
export function makeXlsx(tabs: OutTab[], maker?: Maker): Uint8Array {
  const strings: string[] = [];
  const known = new Map<string, number>();
  const shared = (s: string) => {
    let i = known.get(s);
    if (i === undefined) {
      known.set(s, (i = strings.length));
      strings.push(`<si><t${s === s.trim() ? '' : ' xml:space="preserve"'}>${esc(s)}</t></si>`);
    }
    return i;
  };
  const styles = new Styles();
  const cell = (c: OutCell, ref: string) => {
    const n = styles.of(c);
    const style = n ? ` s="${n}"` : '';
    const f = c.f ? `<f>${esc(c.f)}</f>` : '';
    if (c.fault) return `<c r="${ref}"${style} t="e">${f}<v>${esc(c.fault)}</v></c>`;
    if (typeof c.v === 'number') return `<c r="${ref}"${style}>${f}<v>${c.v}</v></c>`;
    if (typeof c.v === 'boolean') return `<c r="${ref}"${style} t="b">${f}<v>${Number(c.v)}</v></c>`;
    if (f) return `<c r="${ref}"${style} t="str">${f}<v>${esc(c.v ?? '')}</v></c>`;
    if (c.v) return `<c r="${ref}"${style} t="s"><v>${shared(c.v)}</v></c>`;
    // What is typed there later looks as it should too.
    return c.fill || (c.like && Object.keys(c.like).length) ? `<c r="${ref}"${style}/>` : '';
  };
  const files: Zippable = {};
  const put = (path: string, xml: string) => (files[path] = strToU8(HEADER + xml));
  tabs.forEach((tab, t) => {
    const letters: string[] = [];
    const rows: string[] = [];
    const out = new Set(tab.hiddenRows);
    for (let r = 0; r < tab.rows.length; r++) {
      const row = tab.rows[r] ?? [];
      let cells = '';
      for (let c = 0; c < row.length; c++) {
        const one = row[c];
        if (one) cells += cell(one, `${(letters[c] ??= colLetters(c + 1))}${r + 1}`);
      }
      if (cells || out.has(r + 1)) rows.push(`<row r="${r + 1}"${out.has(r + 1) ? ' hidden="1"' : ''}>${cells}</row>`);
    }
    const { widths = [], folds = [], hidden = [] } = tab;
    const cols = Array.from({ length: Math.max(widths.length, folds.length) }, (_, i) => {
      const fold = `${folds[i] ? ` outlineLevel="${folds[i]}"` : ''}${hidden[i] ? ' hidden="1"' : ''}${folds[i + 1] && hidden[i + 1] && !hidden[i] ? ' collapsed="1"' : ''}`;
      return `<col min="${i + 1}" max="${i + 1}" width="${widths[i] ?? 10}" customWidth="1"${fold}/>`;
    }).join('');
    const filter = tab.filter ? `<autoFilter ref="A1:${colLetters(tab.rows[0].length)}${tab.rows.length}"/>` : '';
    put(`xl/worksheets/sheet${t + 1}.xml`, `<worksheet xmlns="${MAIN}">${folds.length ? '<sheetPr><outlinePr summaryRight="0"/></sheetPr>' : ''}${view(tab, !t)}${cols && `<cols>${cols}</cols>`}<sheetData>${rows.join('')}</sheetData>${filter}</worksheet>`);
  });
  const parts = tabs.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]).concat([['styles', 'styles.xml'], ['sharedStrings', 'sharedStrings.xml']]);
  put('xl/sharedStrings.xml', `<sst xmlns="${MAIN}">${strings.join('')}</sst>`);
  put('xl/styles.xml', styles.xml());
  put('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${DOC}/relationships"><bookViews><workbookView/></bookViews><sheets>${tabs.map((t, i) => `<sheet name="${esc(t.name)}" sheetId="${i + 1}"${t.isHidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  put('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${PACKAGE}/relationships">${parts.map(([type, path], i) => `<Relationship Id="rId${i + 1}" Type="${DOC}/relationships/${type}" Target="${path}"/>`).join('')}</Relationships>`);
  put('docProps/app.xml', `<Properties xmlns="${DOC}/extended-properties"><Application>${esc(maker?.program ?? '')}</Application></Properties>`);
  put('docProps/core.xml', `<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier>${esc(maker?.from ?? '')}</dc:identifier></cp:coreProperties>`);
  put('_rels/.rels', `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${DOC}/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${PACKAGE}/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${DOC}/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`);
  const types = [['/xl/workbook.xml', `${TYPE}.sheet.main+xml`], ...parts.map(([type, path]) => [`/xl/${path}`, `${TYPE}.${type}+xml`]), ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'], ['/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml']];
  put('[Content_Types].xml', `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`).join('')}</Types>`);
  return zipSync(files);
}
