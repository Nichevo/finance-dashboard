/**
 * Writes .xlsx files that Excel, LibreOffice and Google Sheets open: values,
 * formulas with their results, and just enough style to read them by.
 */
import { strToU8, zipSync, type Zippable } from 'fflate';
import { colLetters } from './xlsx';

/** How a cell looks. `XFS` has them in this order. */
const LOOKS = ['plain', 'head', 'day', 'month', 'money', 'total', 'typed'] as const;
export type Look = (typeof LOOKS)[number];

export interface OutCell {
  /** The value, or the formula's result, so that there is something to see before anything is worked out again. */
  v?: string | number;
  /** A formula, without its "=". */
  f?: string;
  look?: Look;
}

export interface OutTab {
  name: string;
  /** From the first row and column on. Gaps are fine. */
  rows: (OutCell | undefined)[][];
  /** In characters, from the first column on. */
  widths?: number[];
  /** How many rows and columns stay in view, and the row to start at below them. */
  freeze?: { rows: number; columns: number; start?: number };
  /** Filter buttons on the first row. */
  filter?: boolean;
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

const FONT = '<name val="Calibri"/><family val="2"/>';
/**
 * Number format, font and fill of each look. A total of nothing stays blank, so that the figures stand out, and one
 * that was typed in is blue, as people who work with money do it.
 */
const XFS: [number, number, number][] = [[0, 0, 0], [0, 1, 2], [164, 0, 0], [165, 1, 0], [4, 0, 0], [166, 0, 0], [166, 2, 0]];
const STYLES =
  `<styleSheet xmlns="${MAIN}">` +
  '<numFmts count="3"><numFmt numFmtId="164" formatCode="d mmm yyyy"/><numFmt numFmtId="165" formatCode="mmm yyyy"/><numFmt numFmtId="166" formatCode="#,##0.00;\\-#,##0.00;"/></numFmts>' +
  `<fonts count="3"><font><sz val="11"/>${FONT}</font><font><b/><sz val="11"/>${FONT}</font><font><sz val="11"/><color rgb="FF0000FF"/>${FONT}</font></fonts>` +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE6F2F6"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  `<cellXfs count="${XFS.length}">${XFS.map(([n, font, fill]) => `<xf numFmtId="${n}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/>`).join('')}</cellXfs>` +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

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
  const cell = (c: OutCell, ref: string) => {
    const style = c.look && c.look !== 'plain' ? ` s="${LOOKS.indexOf(c.look)}"` : '';
    const f = c.f ? `<f>${esc(c.f)}</f>` : '';
    if (typeof c.v === 'number') return `<c r="${ref}"${style}>${f}<v>${c.v}</v></c>`;
    if (f) return `<c r="${ref}"${style} t="str">${f}<v>${esc(c.v ?? '')}</v></c>`;
    return c.v ? `<c r="${ref}"${style} t="s"><v>${shared(c.v)}</v></c>` : '';
  };
  const files: Zippable = {};
  const put = (path: string, xml: string) => (files[path] = strToU8(HEADER + xml));
  tabs.forEach((tab, t) => {
    const letters: string[] = [];
    const rows: string[] = [];
    for (let r = 0; r < tab.rows.length; r++) {
      const row = tab.rows[r];
      if (!row) continue;
      let cells = '';
      for (let c = 0; c < row.length; c++) {
        const one = row[c];
        if (one) cells += cell(one, `${(letters[c] ??= colLetters(c + 1))}${r + 1}`);
      }
      if (cells) rows.push(`<row r="${r + 1}">${cells}</row>`);
    }
    const cols = tab.widths?.length ? `<cols>${tab.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : '';
    const filter = tab.filter ? `<autoFilter ref="A1:${colLetters(tab.rows[0].length)}${tab.rows.length}"/>` : '';
    put(`xl/worksheets/sheet${t + 1}.xml`, `<worksheet xmlns="${MAIN}">${view(tab, !t)}${cols}<sheetData>${rows.join('')}</sheetData>${filter}</worksheet>`);
  });
  const parts = tabs.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]).concat([['styles', 'styles.xml'], ['sharedStrings', 'sharedStrings.xml']]);
  put('xl/sharedStrings.xml', `<sst xmlns="${MAIN}">${strings.join('')}</sst>`);
  put('xl/styles.xml', STYLES);
  put('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${DOC}/relationships"><bookViews><workbookView/></bookViews><sheets>${tabs.map((t, i) => `<sheet name="${esc(t.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`);
  put('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${PACKAGE}/relationships">${parts.map(([type, path], i) => `<Relationship Id="rId${i + 1}" Type="${DOC}/relationships/${type}" Target="${path}"/>`).join('')}</Relationships>`);
  put('docProps/app.xml', `<Properties xmlns="${DOC}/extended-properties"><Application>${esc(maker?.program ?? '')}</Application></Properties>`);
  put('docProps/core.xml', `<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier>${esc(maker?.from ?? '')}</dc:identifier></cp:coreProperties>`);
  put('_rels/.rels', `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${DOC}/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${PACKAGE}/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="${DOC}/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`);
  const types = [['/xl/workbook.xml', `${TYPE}.sheet.main+xml`], ...parts.map(([type, path]) => [`/xl/${path}`, `${TYPE}.${type}+xml`]), ['/docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'], ['/docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml']];
  put('[Content_Types].xml', `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${types.map(([part, type]) => `<Override PartName="${part}" ContentType="${type}"/>`).join('')}</Types>`);
  return zipSync(files);
}
