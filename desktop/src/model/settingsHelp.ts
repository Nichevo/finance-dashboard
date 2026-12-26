/** What the rows of the app's settings mean. Which settings there are comes from the app's own description of them. */
import doc from '../../../docs/appconfig.md?raw';
import type { ConfigColumn } from './appColumns';

/** A kind of row: what it is for, and what goes in its columns. The columns that aren't named aren't used. */
export interface KindHelp {
  /** Such as "A column of the sheet". */
  name: string;
  says: string;
  fill: Partial<Record<ConfigColumn, string>>;
}

const LABEL = 'What the app calls it.';
const FORMULA = 'Keys of columns, with + and - between them.';

export const KIND_HELP: Record<string, KindHelp> = {
  setting: { name: 'A setting', says: 'One thing that the app goes by.', fill: { key: 'Which setting it is.', value: 'What it is set to.' } },
  field: {
    name: 'A column of the sheet',
    says: 'The app reads this column, and other rows can use it by its key.',
    fill: {
      key: 'A short name of your own, without spaces.', label: LABEL, tab: 'The tab that it is in.', header: 'The text above the column.',
      occurrence: 'Which one it is, when more columns have that text. 1 is the first.', parent: 'For a detail: the key of the category that it is a part of.',
      group: 'For a detail: nc or no for needs, and wc, wo, wp or wx for wants.',
    },
  },
  dataset: { name: 'A list in a tab', says: 'The app reads this part of a tab as a list.', fill: { key: 'Which list it is. The app knows them by these names.', tab: 'The tab that it is in.', header: 'Which part of the tab, such as A2:H80. Its first row has the headings.', value: 'For another workbook: the setting that has its link.' } },
  source: { name: 'Where income comes from', says: 'A stream of income in the money flow.', fill: { key: 'A short name of your own.', label: LABEL, formula: FORMULA } },
  category: { name: 'A kind of spending', says: 'Spending in the app is split up into these.', fill: { key: 'A short name of your own.', label: LABEL, formula: FORMULA, group: 'need, want or mixed, for its colour.', value: 'capped, when it never can be more than what the others leave of all spending.' } },
  bucket: { name: 'A part of needs or wants', says: 'It is on the page with trends.', fill: { key: 'A short name of your own.', label: LABEL, formula: FORMULA, group: 'The code that its details have, such as nc or wx.' } },
  balance: { name: 'What something is worth', says: 'A balance at the end of each month.', fill: { key: 'The key of its column.', label: LABEL, group: 'debt for a loan, locked for money that you can’t reach yet, or nothing.', formula: 'The key of the column with the money that goes in each month.' } },
  banktable: { name: 'A bank table', says: 'The app lists shops from its rows.', fill: { key: 'A short name of your own.', formula: 'Which column is what, such as month=card_month; amount=card_amount; category=card_category.', group: 'card, account or wise.', value: 'negative, when spending has a minus there.' } },
  bankcat: { name: 'Bank categories of a column', says: 'Bank rows with these categories belong to a column of the planning tab.', fill: { key: 'The key of the column.', value: 'The categories, with commas between them.' } },
  merchant: { name: 'The name of a shop', says: 'Gives a shop a tidy name. The first row that fits counts.', fill: { key: 'The name to show.', value: 'What the bank’s text has in it, such as fresh ?mart.' } },
  task: { name: 'A reminder', says: 'It is on the page Status until you tick it.', fill: { key: 'A short name of your own.', label: 'What there is to do.', group: 'monthly, quarterly or yearly.', value: 'The day of the month, such as 21, or for a yearly one the month, such as Apr 1st.', notes: 'More about it.' } },
  target: { name: 'A line against your budget', says: 'It is on the page that compares the year with your budget.', fill: { key: 'A short name of your own.', label: LABEL, formula: FORMULA, group: 'more, for income and savings, where less than planned is the bad side.' } },
  csp: { name: 'A line of the spending plan', says: 'It is on the page Conscious spending.', fill: { key: 'A short name of your own.', label: LABEL, parent: 'need or want, or nothing when it isn’t spending.', group: 'fixed, invest, savings or guiltfree.', formula: FORMULA } },
  benchmark: { name: 'Something to compare with', says: 'A column of the list of index figures.', fill: { key: 'The heading of that column.', label: LABEL, group: 'yardstick, when it only gives the column a name.' } },
  gapstep: { name: 'A step between two indexes', says: 'It is on the page Investments, where it explains a gap in growth.', fill: { key: 'A short name of your own.', label: LABEL, formula: 'Headings of index figures, with + and - between them.' } },
};

export interface SettingHelp {
  says: string;
  /** What it is without a row, or an empty text. */
  usual: string;
}

/** A row of a table in the description. A bar in a cell has a stroke in front of it. */
const cellsIn = (line: string) => line.replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());
const plain = (text: string) => text.replace(/`/g, '').replace(/ {2,}/g, ' ');

const ALL: { name: string; help: SettingHelp }[] = doc
  .slice(doc.indexOf('### `setting`'), doc.indexOf('### `field`'))
  .split('\n')
  .filter((line) => line.startsWith('| `'))
  .flatMap((line) => {
    const [names, says, usual = ''] = cellsIn(line);
    return [...names.matchAll(/`([^`]+)`/g)].map(([, name]) => ({ name, help: { says: plain(says), usual: usual === 'none' ? '' : plain(usual) } }));
  });

/** Names such as "header_row:<Tab>" and "members:SYMBOL" have something of your own behind the colon. */
const isOpen = (name: string) => /:(<|SYMBOL$)/.test(name);
export const settingNames = ALL.map((s) => s.name).filter((name) => !isOpen(name));

/** What a setting is for. Undefined when there is nothing about it in the list. */
export function settingHelp(key: string): SettingHelp | undefined {
  return (ALL.find((s) => s.name === key) ?? ALL.find((s) => isOpen(s.name) && key.startsWith(s.name.slice(0, s.name.indexOf(':') + 1))))?.help;
}

/** Whether the app has something with this name, also when the list says nothing about it. */
export const isKnownSetting = (key: string) => !!settingHelp(key) || doc.includes(`\`${key}\``) || doc.includes(`\`${key}=`);
