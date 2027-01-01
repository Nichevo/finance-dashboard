/**
 * Tries the built Windows app on made-up files, the way a person would: first use, new rows, choices, planning,
 * breakdowns, holdings, prices, the other tabs, the graphs, copying for Google, another workbook, the copy for the app, closing and opening again. GitHub runs it after every Windows build.
 *
 *   npm run try-window -- src-tauri/target/release/finance-tool.exe
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { buildLedger } from '../../src/data/ledger';
import { openKey, unlock } from '../../src/data/locked';
import { LOCKED_NAME, readToolCopy, sheetDataOf } from '../../src/data/toolCopy';
import { readBook } from '../src/model/book';
import { spreadsheetOf } from '../src/model/spreadsheet';
import { akahuSays, fakeAkahu, TOKENS } from '../src/sample/akahu';
import { appSheet } from '../src/sample/app';
import { statementFolder } from '../src/sample/files';
import { investmentsCopy, LIST } from '../src/sample/investments';
import { fakePrices } from '../src/sample/shares';
import { fakeRows } from '../src/sample/world';
import { openWorkbook } from '../src/model/xlsx';
import { openToScripts, picture, pictures, powershell, screenOf, until } from './onWindows';

if (process.platform !== 'win32' || !process.env.CI) throw new Error('This sets the tool up with made-up files, so it only runs on a build machine.');

const exe = resolve(process.argv[2]);
const root = mkdtempSync(join(tmpdir(), 'finance-tool-'));
const money = join(root, 'Dropbox', 'Money');
const master = join(money, 'Finance master.json');
const spreadsheet = join(money, 'Finance spreadsheet.xlsx');
const investments = join(money, 'Finance spreadsheet (Investments).xlsx');
/** The folder that the finance app has in Dropbox, with the file that it syncs. */
const appFolder = join(root, 'Dropbox', 'Apps', 'Finance app');
/** Where MarketMonitor and the tool leave each other files. */
const prices = join(process.env.LOCALAPPDATA!, 'MarketMonitor prices');
const env: NodeJS.ProcessEnv = { ...process.env, APPDATA: join(root, 'appdata') };

/** Stands in for Akahu, and writes down what it is asked. */
const askedAkahu: string[] = [];
const akahu = createServer((ask, answer) => {
  askedAkahu.push(`${ask.method} ${ask.url!.split('?')[0]}`);
  const known = ask.headers['x-akahu-id'] === TOKENS.app && ask.headers.authorization === `Bearer ${TOKENS.user}`;
  answer.writeHead(known ? 200 : 401, { 'Content-Type': 'application/json' });
  answer.end(JSON.stringify(known ? akahuSays(fakeAkahu(fakeRows()), ask.url!.split('?')[0]) : { success: false }));
}).listen(0, '127.0.0.1');
await once(akahu, 'listening');
env.FINANCE_TOOL_AKAHU = `http://127.0.0.1:${(akahu.address() as AddressInfo).port}`;

const bookInFile = () => readBook(readFileSync(master, 'utf8'));
const rowsInFile = () => bookInFile().rows;

/** Statement files, a copy of the sheet in Downloads, the app's folder, and Dropbox's note about where its own is. */
function putFiles() {
  const rows = fakeRows();
  const statements = join(money, 'Statements');
  for (const folder of [statements, join(root, 'appdata', 'Dropbox'), join(homedir(), 'Downloads'), appFolder, pictures]) mkdirSync(folder, { recursive: true });
  statementFolder(rows).forEach((f, i, all) => {
    writeFileSync(join(statements, f.name), f.bytes);
    const saved = Date.now() / 1000 - (all.length - i) * 3600;
    utimesSync(join(statements, f.name), saved, saved);
  });
  const sheet = appSheet(rows);
  writeFileSync(join(homedir(), 'Downloads', sheet.name), sheet.bytes);
  const other = investmentsCopy();
  writeFileSync(join(homedir(), 'Downloads', other.name), other.bytes);
  const anHourAgo = Date.now() / 1000 - 3600;
  utimesSync(join(homedir(), 'Downloads', other.name), anHourAgo, anHourAgo);
  writeFileSync(join(appFolder, 'sync.json'), '{"version": 1, "stores": {}}');
  writeFileSync(join(root, 'appdata', 'Dropbox', 'info.json'), JSON.stringify({ personal: { path: join(root, 'Dropbox') } }));
}

/** Starts the app and takes hold of its screen. */
async function open(): Promise<{ app: ChildProcess; page: Page }> {
  const app = spawn(exe, { env, stdio: 'inherit' });
  return { app, page: await screenOf(() => app.exitCode === null) };
}

/** Closes the window as its own button does. What isn't saved yet has to be saved first. */
async function close(app: ChildProcess) {
  powershell(`(Get-Process -Id ${app.pid}).CloseMainWindow()`);
  await until('the window closes', () => app.exitCode !== null);
}

/** The cell of the table in this row and column. */
async function cellOf(page: Page, row: string, column: string) {
  const id = await page.evaluate(([row, column]) => {
    const line = [...document.querySelectorAll('[role=rowheader]')].find((x) => x.textContent!.startsWith(row))?.parentElement;
    const col = [...document.querySelectorAll<HTMLElement>('[role=columnheader]')].find((x) => x.title === column)?.dataset.col;
    return [...(line?.querySelectorAll('[role=gridcell]') ?? [])].find((x) => x.id.endsWith(`-${col}`))?.id;
  }, [row, column]);
  return page.locator(`[id="${id}"]`);
}

/** Drags a heading of the planning table over the right half of another one. */
async function drag(page: Page, from: string, to: string) {
  const head = (name: string) => page.locator(`[role=columnheader][title="${name}"]`);
  await head(from).scrollIntoViewIfNeeded();
  const [a, b] = [(await head(from).boundingBox())!, (await head(to).boundingBox())!];
  await page.mouse.move(a.x + a.width / 2, a.y + a.height - 12);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.8, b.y + b.height - 12, { steps: 5 });
  await page.mouse.up();
}

openToScripts(basename(exe));
putFiles();
let { app, page } = await open();
try {
  await page.getByText('the newest saved').waitFor();
  await picture(page, '1 first use');
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByText('in your statement files').waitFor();
  const had = rowsInFile().length;
  console.log(`ok  the master file is made, with ${had} rows`);

  await page.getByRole('button', { name: /^Add \d+ rows$/ }).click();
  const waiting = page.locator('.to-settle > li');
  await waiting.first().waitFor();
  await picture(page, '2 statements');
  for (let left = await waiting.count(); left; left = await waiting.count()) {
    await page.keyboard.press('Enter');
    await until(`a choice, with ${left} left`, async () => (await waiting.count()) < left);
  }
  await until('the new rows are saved', () => rowsInFile().length > had);
  await until('there is a backup of how the day started', () => existsSync(join(money, 'backups')));

  // The buttons that open a window of Windows itself.
  await page.getByRole('button', { name: 'Choose a file' }).click();
  const closed = powershell(`
    $u = Add-Type -PassThru -Name U -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
    for ($i = 0; $i -lt 100; $i++) {
      $w = $u::FindWindow([NullString]::Value, 'Choose a bank statement')
      if ($w -ne 0) { $u::PostMessage($w, 0x10, 0, 0); break }
      Start-Sleep -Milliseconds 200
    }`);
  if (closed !== 'True') throw new Error('The window for choosing a file never opened.');
  console.log('ok  the window for choosing a file opens');

  await page.getByRole('heading', { name: /^What made .* different$/ }).waitFor();
  await page.getByLabel('Show regular payments too').check();
  await page.getByRole('heading', { name: /^The biggest payments of / }).waitFor();
  await picture(page, '2 what made a month different');

  const screens = page.getByRole('navigation', { name: 'Screens' });
  // The bills as a calendar, whole in this small window, and still a calendar the next time that the screen is there.
  await screens.getByRole('button', { name: 'Bills' }).click();
  await page.getByRole('button', { name: 'Calendar', exact: true }).click();
  await page.getByRole('button', { name: 'Month after' }).click();
  await page.locator('.calendar .day').filter({ hasText: /^28$/ }).waitFor();
  await picture(page, '2 bills as a calendar');
  await screens.getByRole('button', { name: 'This month' }).click();
  await page.getByLabel(/^Look over the forecasts and the budget/).check();
  await until('a step that you tick is saved', () => Object.values(bookInFile().ticked ?? {}).flat().includes('plan'));
  await page.getByRole('region', { name: 'Summary' }).getByRole('heading', { name: /^How \w+ \d{4} went$/ }).waitFor();
  await picture(page, '2 this month');
  await screens.getByRole('button', { name: 'Planning' }).click();
  await (await cellOf(page, 'Jan 2027', 'Groceries')).click();
  await page.keyboard.type('last year*1.03');
  await page.keyboard.press('Enter');
  await until('a forecast that was typed in is saved', () => bookInFile().entered['2027-01'].groceries === 'last year*1.03');
  await drag(page, 'Lunches', 'Fuel');
  await until('a category that was dragged to another group is saved', () => bookInFile().plan.find((c) => c.key === 'lunches')?.under === '= car');
  await picture(page, '3 planning');

  // A right click on a figure shows the bank rows that it is made of, also for a whole group.
  await (await cellOf(page, 'Nov', 'Food, total')).click({ button: 'right' });
  await page.getByRole('button', { name: /^Show the rows from your statements/ }).click();
  const behind = page.getByRole('dialog', { name: /^Food, November/ });
  await behind.locator('details').filter({ hasText: 'Groceries' }).waitFor();
  await picture(page, '3 what is behind a figure');
  await page.keyboard.press('Escape');
  await behind.waitFor({ state: 'detached' });

  // What is left over stays beside the months, and so does another column with a click on its pin.
  const startOf = async (name: string) => Math.round((await (await cellOf(page, 'Jan 2027', name)).boundingBox())!.x);
  const leftOver = await startOf('Left over');
  await page.locator('[role=columnheader][title="Groceries"]').hover();
  await page.getByRole('button', { name: 'Keep in view Groceries' }).click();
  const groceries = await startOf('Groceries');
  for (const x of [0, 900]) {
    await page.locator('.sheet').evaluate((el, x) => (el.scrollLeft = x), x);
    if ((await startOf('Left over')) !== leftOver || (await startOf('Groceries')) !== groceries) throw new Error('A column that should stay in view scrolled along.');
  }
  await picture(page, '3 planning, fixed columns');
  await page.locator('[role=columnheader][title="Groceries"]').hover();
  await page.getByRole('button', { name: 'Let go of Groceries' }).click();
  console.log('ok  what is left over and a pinned column stay in view');
  for (const [screen, name] of [['Holdings', 'Index fund'], ['Breakdowns', 'Units']]) {
    await screens.getByRole('button', { name: screen }).click();
    await page.locator(`[role=columnheader][title="${name}"]`).hover();
    await page.getByRole('button', { name: `Keep in view ${name}` }).click();
    const place = await startOf(name);
    await page.locator('.sheet').evaluate((el) => (el.scrollLeft = 500));
    if ((await startOf(name)) !== place) throw new Error(`${name} should stay in view in ${screen}, but it scrolled along.`);
    await page.locator(`[role=columnheader][title="${name}"]`).hover();
    await page.getByRole('button', { name: `Let go of ${name}` }).click();
  }
  await screens.getByRole('button', { name: 'Planning' }).click();
  console.log('ok  so do pinned columns of the holdings and the breakdowns');

  // A column of another table stands next to what is left over, and has a way to its own table.
  await page.locator('button.adds').click();
  await page.getByRole('button', { name: /^Column from another table/ }).click();
  const others = page.getByRole('dialog', { name: 'Columns from other tables' });
  await others.getByLabel('Find a column').fill('house loan');
  await others.getByRole('checkbox', { name: 'House loan', exact: true }).check();
  await others.getByRole('button', { name: 'Save' }).click();
  const borrowed = 'House loan, from Holdings. It can be changed there.';
  const beside = await startOf(borrowed);
  await page.locator('.sheet').evaluate((el) => (el.scrollLeft = 900));
  if ((await startOf(borrowed)) !== beside || beside < (await startOf('Left over'))) throw new Error('A column of Holdings should stay next to what is left over.');
  await picture(page, '3 planning, a column of Holdings');
  await (await cellOf(page, 'Jan 2027', borrowed)).click();
  await page.getByRole('button', { name: 'Go to it in Holdings' }).click();
  await page.getByRole('heading', { name: 'Holdings', exact: true }).waitFor();
  await screens.getByRole('button', { name: 'Planning' }).click();
  await page.locator(`[role=columnheader][title="${borrowed}"]`).hover();
  await page.getByRole('button', { name: 'Let go of House loan' }).click();
  console.log('ok  a column of the holdings stands beside the plan');

  // Columns that hide by themselves, one that is hidden by hand, and both back in sight.
  const heading = (name: string) => page.locator(`[role=columnheader][title^="${name}"]`);
  if (await heading('Gym').count()) throw new Error('A column that nothing went on for a year is still there.');
  await heading('Pets').hover();
  await page.getByRole('button', { name: 'Hide Pets' }).click();
  await until('a column that was hidden is saved as hidden', () => bookInFile().show?.pets === false);
  if (await heading('Pets').count()) throw new Error('The column that was hidden is still there.');
  await page.getByLabel('Hidden columns').check();
  await heading('Pets').waitFor();
  await heading('Gym').waitFor();
  await page.getByLabel('Hidden columns').uncheck();

  await page.getByRole('button', { name: 'Change the expense types' }).click();
  await page.getByLabel('Parking in Must-haves', { exact: true }).check();
  await picture(page, '4 expense types');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await until('what counts as a must-have is saved', () => !!bookInFile().plan.find((c) => c.key === '= must-haves')?.adds?.includes('parking'));

  await page.getByRole('button', { name: /^\+ Add$/ }).click();
  await page.getByRole('button', { name: /^The year 2029/ }).click();
  await until('a year that was added is saved', () => bookInFile().until === '2029' && !!bookInFile().entered['2029-12']);
  await (await cellOf(page, 'Dec 2029', 'Left over')).waitFor();
  await picture(page, '5 another year');
  await page.getByRole('group', { name: 'Rows' }).getByRole('button', { name: 'Years' }).click();
  await page.getByRole('group', { name: 'Columns' }).getByRole('button', { name: 'Groups' }).click();
  await (await cellOf(page, '▸ 2029', 'Left over')).waitFor();
  await picture(page, '6 years and groups');

  // A bill that is pasted in one row, past the units that are worked out from its reading, and a formula that is clicked together.
  await screens.getByRole('button', { name: 'Breakdowns' }).click();
  await (await cellOf(page, 'Dec 2026', 'Days')).click();
  powershell("Set-Clipboard -Value (@('31', '0.3105', '0.97', '60800', 'Them') -join [char]9)");
  await page.keyboard.press('Control+V');
  const december = () => bookInFile().entered['2026-12'];
  await until('a bill that was pasted is saved', () => december()['# meter'] === 60800 && december()['# price a day'] === 0.97 && bookInFile().words['2026-12']?.['# read by'] === 'Them');
  if (december()['# units'] !== '[# meter] - [# meter] last month') throw new Error(`The units aren’t worked out from the reading, but are ${december()['# units']}.`);
  await (await cellOf(page, 'Dec 2026', 'Bill')).click();
  await page.keyboard.type('=');
  await (await cellOf(page, 'Dec 2026', 'Units')).click();
  await page.keyboard.type('*');
  await (await cellOf(page, 'Dec 2026', 'Price a unit')).click();
  await picture(page, '7 a formula');
  await page.keyboard.press('Enter');
  await until('a formula with the names of the cells that were clicked is saved', () => december()['# bill'] === '[# units]*[# price a unit]');
  await picture(page, '8 breakdowns');

  // What something is worth this month, how much it is expected to grow, and what everything returned.
  await screens.getByRole('button', { name: 'Holdings' }).click();
  await (await cellOf(page, 'Dec 2026', 'Index fund')).click();
  await page.keyboard.type('=29000+500');
  await page.keyboard.press('Enter');
  await until('a value that was typed in is saved', () => bookInFile().worth['2026-12']['$ index fund'] === '29000+500');
  await (await cellOf(page, 'Expected a year', 'Index fund')).click();
  await page.keyboard.type('8');
  await page.keyboard.press('Enter');
  await until('the growth that is expected is saved', () => bookInFile().holdings.find((h) => h.key === '$ index fund')?.rate === 0.08);
  await picture(page, '9 holdings');
  const figures = page.getByRole('group', { name: 'Figures' });
  await figures.getByLabel('Paid in').check();
  await figures.getByLabel('Return').check();
  const [value, paid, back] = await Promise.all(['value', 'paid in', 'return'].map(async (is) => (await cellOf(page, 'Dec 2026', `Index fund, ${is}`)).textContent()));
  if (value !== '29,500' || !/^\d\d,\d{3}$/.test(paid!) || !/^−?\d+\.\d%$/.test(back!)) throw new Error(`Side by side there are ${value}, ${paid} and ${back}.`);
  console.log(`ok  the value, what was paid in and the return stand side by side: ${value}, ${paid} and ${back}`);
  await picture(page, '10 side by side');

  // A share, whose price this script looks up in place of MarketMonitor, and a value that comes from that.
  await figures.getByLabel('Paid in').uncheck();
  await figures.getByLabel('Return').uncheck();
  await page.getByRole('button', { name: 'Shares…' }).click();
  await page.getByText('There are no prices yet').waitFor();
  await page.getByLabel('Add shares to').selectOption({ label: 'US shares' });
  await page.getByLabel('Name', { exact: true }).fill('Zedcorp');
  await page.getByLabel('Symbol', { exact: true }).fill('zzzq');
  await page.getByLabel('Units', { exact: true }).fill('62.5');
  const wanted = (): { symbols: string[] } => JSON.parse(readFileSync(join(prices, 'finance-tool.wanted.json'), 'utf8'));
  await until('the tool asks for the prices that it needs', () => wanted().symbols.join() === 'NZDAUD=X,NZDUSD=X,ZZZQ');
  writeFileSync(join(prices, 'finance-tool.prices.json'), fakePrices(wanted().symbols, new Date()));
  await page.getByText('Prices from MarketMonitor, saved just now').waitFor({ timeout: 15_000 });
  await picture(page, '11 shares');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await until('the share is saved', () => bookInFile().shares?.[0].units === 62.5);
  await (await cellOf(page, 'Nov 2026', 'US shares')).click();
  await page.getByRole('button', { name: /^Use the prices: \$/ }).click();
  await until('a value from its price is saved', () => !!bookInFile().priced?.['2026-11']?.['$ us shares'] && typeof bookInFile().worth['2026-11']['$ us shares'] === 'number');

  // Another tab: a figure that others follow, a formula that is pointed together, and one that moves along when it is pasted.
  await screens.getByRole('button', { name: 'FIRE' }).click();
  const inTab = (row: number, col: number) => page.locator(`#tab-${row - 1}-${col - 1}`);
  const stopEarly = () => bookInFile().tabs.find((t) => t.name === 'Stop early')!;
  // Its headings, in row 10, are where the letters would be. What was above them stands above the table, by name.
  const inPlan = (row: number, col: number) => inTab(row - 10, col);
  await page.getByRole('columnheader', { name: 'At the start', exact: true }).waitFor();
  const variables = page.getByRole('region', { name: 'Variables' });
  const stopAt = variables.getByRole('textbox', { name: 'Stop at age' });
  const spentAt55 = await inPlan(21, 5).textContent();
  await stopAt.click();
  await page.keyboard.type('55');
  await page.keyboard.press('Enter');
  await until('a variable of the plan is saved', () => stopEarly().cells[7][1]?.v === 55);
  if (spentAt55 !== '$0' || (await inPlan(21, 5).textContent()) === '$0') throw new Error('Stopping earlier doesn’t change what is spent at 55.');
  await variables.getByRole('button', { name: 'Return a year', exact: true }).click();
  const naming = page.getByRole('dialog');
  await naming.getByText('46 formulas go by it, in Growth.').waitFor();
  await naming.getByLabel('Name').fill('Return');
  await naming.getByRole('button', { name: 'Save' }).click();
  await until('a name of your own is saved', () => bookInFile().variables['Stop early']?.['Return a year']?.name === 'Return');
  await inPlan(12, 6).click();
  const said = await page.getByLabel('What is in this cell').inputValue();
  if (said !== '=(C12+D12/2-E12/2)*[Return]' || stopEarly().cells[11][5]?.f !== '(C12+D12/2-E12/2)*$B$4') throw new Error(`A formula doesn’t have the name: ${said}`);
  await inPlan(11, 9).click();
  await page.keyboard.type('=');
  await inPlan(11, 7).click();
  await page.keyboard.type('/12');
  await page.keyboard.press('Enter');
  await inPlan(11, 9).click();
  await page.keyboard.press('Control+C');
  await inPlan(12, 9).click();
  await page.keyboard.press('Control+V');
  await until('a formula that was copied down looks one row further down', () => stopEarly().cells[10][8]?.f === 'G11/12' && stopEarly().cells[11][8]?.f === 'G12/12');
  await picture(page, '12 other tabs');

  // What each variable does to the plan, and the one that does most first.
  await until('what a little more of each does is worked out', async () => (await variables.locator('.does.good, .does.bad').count()) === 6 && (await page.locator('.variables.old').count()) === 0);
  await variables.getByRole('button', { name: 'What matters most' }).click();
  const parts = await variables.locator('.does > i').evaluateAll((all) => all.map((i) => parseFloat((i as HTMLElement).style.width)));
  if (parts[0] !== 100 || parts.some((n, i) => i > 0 && n > parts[i - 1])) throw new Error(`What matters most isn’t first: ${parts.join(', ')}`);
  await variables.getByRole('button', { name: 'By kind' }).click();

  // A column out of sight, with a mark where it was, and back by its name.
  const growth = page.getByRole('columnheader', { name: 'Growth', exact: true });
  await growth.click({ button: 'right' });
  await page.getByRole('button', { name: 'Hide column “Growth”' }).click();
  await until('a column that is hidden is saved', () => stopEarly().show?.cols?.[6] === false);
  if (await growth.count()) throw new Error('The column that was hidden is still there.');
  await page.getByRole('button', { name: 'Show 1 hidden column' }).waitFor();
  await page.getByRole('button', { name: '1 hidden column', exact: true }).click();
  await picture(page, '12b a hidden column');
  await page.locator('#tab-hidden').getByText('Growth').click();
  await growth.waitFor();
  await until('a column that is shown again is saved', () => stopEarly().show === undefined);

  // The plan is kept as it is today, and another one is put away without a formula noticing it.
  await page.getByRole('button', { name: 'Reset the plan…' }).click();
  const resetting = page.getByRole('dialog');
  await resetting.getByText('The money lasts').waitFor();
  await resetting.getByLabel(/^Why you reset it/).fill('Stopping earlier');
  await resetting.getByRole('button', { name: 'Reset the plan' }).click();
  await until('the plan of today is kept', () => bookInFile().resets.length === 1 && bookInFile().resets[0].why === 'Stopping earlier' && bookInFile().resets[0].years.length > 40);
  await stopAt.click();
  await page.keyboard.type('57');
  await page.keyboard.press('Enter');
  await until('a change after that is saved', () => stopEarly().cells[7][1]?.v === 57);
  await page.getByRole('button', { name: 'Reset the plan…' }).click();
  await resetting.getByText(/^Stop at age B8: 55 → 57$/).waitFor();
  await picture(page, '13 resetting the plan');
  await resetting.getByRole('button', { name: 'Cancel' }).click();
  const tabNames = page.getByRole('navigation', { name: 'Tabs' });
  const inMenuOf = async (tab: string, what: string) => {
    await page.getByRole('button', { name: `What to do with ${tab}` }).click();
    await page.getByRole('button', { name: what }).click();
  };
  const saved = () => variables.locator('.variable').filter({ hasText: 'Saved now' }).locator('strong').textContent();
  const before = await saved();
  await screens.getByRole('button', { name: 'Other tabs' }).click();
  await tabNames.getByRole('button', { name: 'Loan faster', exact: true }).click();
  await inMenuOf('Loan faster', 'Put it away');
  await until('a tab that is put away is saved', () => bookInFile().away['Loan faster'] === true);
  await page.getByRole('button', { name: 'Put away (2)' }).waitFor();
  await tabNames.getByRole('button', { name: 'Rates now', exact: true }).click();
  await inMenuOf('Rates now', 'Move it to the menu');
  await until('a tab that has its own button now is saved', () => bookInFile().bar['Rates now'] === true);
  await inMenuOf('Rates now', 'Move it to Other tabs');
  await tabNames.getByRole('button', { name: 'Rates now', exact: true }).waitFor();
  await screens.getByRole('button', { name: 'FIRE' }).click();
  if (!before || (await saved()) !== before) throw new Error('A tab that is put away changes what looks at it.');

  // A row more in a list, by the menu of the right mouse button, and one less, by the keys.
  await screens.getByRole('button', { name: 'Things at home' }).click();
  const things = () => bookInFile().tabs.find((t) => t.name === 'Things at home')!;
  const [ninth, below] = [things().cells[8][1]!.v, things().cells[9][1]!.v];
  // Only the list is there, which starts in row 4, and it has names above its columns.
  const inList = (row: number, col: number) => inTab(row - 3, col);
  const named = async () => (await page.locator('.tab-letter > span').allTextContents()).join(', ');
  if ((await named()) !== 'Room, Item, Bought, Paid, Lasts, Years, A year, Gone, Why') throw new Error(`The columns of the list are called ${await named()}.`);
  await page.getByRole('rowheader', { name: '7', exact: true }).click({ button: 'right' });
  await page.getByRole('button', { name: 'Insert a row above row 7' }).click();
  for (const text of ['Kitchen', 'Toaster', '25/11/2026', '120', '4']) {
    await page.keyboard.type(text);
    await page.keyboard.press('Tab');
  }
  await until('a new row is saved, with the formulas of the rows around it', () => things().cells[6][1]?.v === 'Toaster' && things().cells[6][6]?.f === 'D7/E7' && things().cells[0][6]?.f === 'SUM(G4:G21)');
  if ((await inList(7, 7).textContent()) !== '$30') throw new Error(`The new row comes to ${await inList(7, 7).textContent()} a year.`);
  await inList(10, 2).click();
  await page.keyboard.press('Control+Minus');
  await until('a row that was taken out is out of every formula', () => things().cells[9][1]?.v === below && things().cells[0][6]?.f === 'SUM(G4:G20)');
  await page.getByText(`${ninth}).`).waitFor();
  await picture(page, '14 rows of a list');

  // A part of the list, with a word that is typed.
  await page.getByLabel('Find in the list').pressSequentially('dryer');
  await page.getByText('2 of 17 things shown.').waitFor();
  await page.getByRole('button', { name: 'Show all', exact: true }).click();

  // A tab of your own, as a copy of another one, with a column more that is as wide as you drag it.
  await screens.getByRole('button', { name: 'Other tabs' }).click();
  await tabNames.getByRole('button', { name: '+ New tab' }).click();
  const making = page.getByRole('dialog');
  await making.getByLabel('Start with').selectOption({ label: 'a copy of Rates now' });
  await making.getByLabel('Name').fill('Rates later');
  await making.getByRole('button', { name: 'Make the copy' }).click();
  const later = () => bookInFile().tabs.find((t) => t.name === 'Rates later');
  await until('a copy of a tab is saved', () => later()?.made?.like === 'Rates now');
  const letterB = page.getByRole('columnheader', { name: 'B', exact: true });
  await letterB.click({ button: 'right' });
  await page.getByRole('button', { name: 'Insert a column left of B' }).click();
  await until('a new column is saved', () => later()?.steps?.[0]?.cols === true && later()?.cells[0]?.[1]?.v === undefined);
  const side = (await letterB.boundingBox())!;
  await page.mouse.move(side.x + side.width - 3, side.y + side.height / 2);
  await page.mouse.down();
  await page.mouse.move(side.x + side.width + 37, side.y + side.height / 2, { steps: 4 });
  await page.mouse.up();
  await until('how wide it was dragged is saved', () => Math.abs((later()?.wide?.[2] ?? 0) - side.width - 40) <= 2);
  await picture(page, '14b a tab and a column more');
  await inMenuOf('Rates later', 'Rename');
  await making.getByLabel('Name').fill('Rates in 2028');
  await making.getByRole('button', { name: 'Rename it' }).click();
  await until('its new name is saved', () => !later() && bookInFile().tabs.some((t) => t.name === 'Rates in 2028'));

  // The app's settings: one that finds nothing gets a column from the list.
  await tabNames.getByRole('button', { name: 'AppConfig' }).click();
  await page.locator('.app-settings').getByRole('button', { name: /^Not there/ }).click();
  await page.getByLabel('Column', { exact: true }).selectOption({ label: 'C  Raise' });
  await page.getByText('It finds Raise in Plan, column C.').waitFor();
  await until('a setting of the app is saved', () => !!bookInFile().tabs.find((t) => t.name === 'AppConfig')?.cells.some((r) => r?.[1]?.v === 'not_there' && r[4]?.v === 'Raise'));
  await picture(page, '14c the settings of the app');

  // The graphs beside the tables, which this window is too narrow for.
  await tabNames.getByRole('button', { name: 'Rates in 2028' }).click();
  const graphs = page.getByRole('complementary', { name: 'Graphs' });
  if (await graphs.count()) throw new Error('The graphs take up room in a narrow window.');
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 860, deviceScaleFactor: 1, mobile: false });
  for (const [n, screen, title, says] of [
    [15, 'FIRE', 'Investments over the years', /In the plan of \d+ \w+ \d{4} it/],
    [16, 'Holdings', 'On track?', /^Your investments are right on plan of/],
    [17, 'Holdings', 'What you own and owe', /^Your wealth went from/],
    [18, 'Planning', 'Left over by month', /^Lowest ahead/],
    [18, 'Planning', 'Percentage of income', /Thin lines are each month by itself/],
    [18, 'Planning', 'How good were my forecasts?', /The tool keeps every forecast from then on|came to more than planned in/],
    [19, 'Things at home', 'What to replace next', /things are past the years that they usually last/],
  ] as const) {
    await screens.getByRole('button', { name: screen }).click();
    await graphs.getByRole('heading', { name: title }).waitFor();
    await graphs.getByText(says).waitFor();
    console.log(`ok  the graph “${title}” is there`);
    await picture(page, `${n} graphs, ${screen.toLowerCase()}`);
  }
  // When the loan is paid off is marked in the plan, and a year that you type goes in the master file.
  await screens.getByRole('button', { name: 'FIRE' }).click();
  await graphs.locator('.milestones').getByRole('button', { name: 'House loan is paid off' }).click();
  await picture(page, '19b when a loan ends');
  await page.keyboard.press('Escape');
  await screens.getByRole('button', { name: 'Things at home' }).click();
  await graphs.getByRole('button', { name: /^Hide graphs/ }).click();
  await graphs.waitFor({ state: 'detached' });
  await page.getByLabel('Graphs', { exact: true }).check();
  await graphs.waitFor();
  // What was planned, and is bought now.
  await graphs.getByRole('listitem').filter({ hasText: 'Bookcase' }).getByRole('button', { name: 'Bought it' }).click();
  const buying = page.getByRole('dialog');
  await buying.getByLabel('Paid').fill('399');
  await picture(page, '20 a planned thing is bought');
  await buying.getByRole('button', { name: 'Move it to the list' }).click();
  await until('what was bought is in the list, and no longer in what to buy', () => {
    const rows = things().cells.flatMap((line, i) => (line[1]?.v === 'Bookcase' ? [i] : []));
    return rows.length === 1 && things().cells[rows[0]][3]?.v === 399 && things().cells[rows[0]][6]?.f === `D${rows[0] + 1}/E${rows[0] + 1}` && things().cells[0][6]?.f === 'SUM(G4:G21)';
  });
  // That list by price, with only some of its rooms. In the sheet nothing moves.
  const asWas = JSON.stringify(things().cells);
  const letter = (n: number) => page.locator(`.tab-letter[data-col="${n}"]`);
  const sorting = page.getByRole('dialog', { name: /^Sort or filter by column/ });
  const listed = async () => (await page.locator('.tab-number.listed').allTextContents()).map(Number);
  const inSheet = await listed();
  await letter(0).hover();
  await letter(0).getByRole('button').click();
  for (const room of ['Laundry', 'Lounge']) await sorting.getByRole('checkbox', { name: new RegExp(`^${room}`) }).uncheck();
  await page.keyboard.press('Escape');
  await letter(3).hover();
  await letter(3).getByRole('button').click();
  await sorting.getByRole('button', { name: 'Largest first' }).click();
  await page.getByText(/^\d+ of \d+ rows shown\.$/).waitFor();
  await page.locator('footer.key').getByText('Sorted by Paid, largest first.').waitFor();
  const amounts = (await listed()).map((row) => Number(things().cells[row - 1][3]?.v));
  if (inSheet.length || amounts.length < 4 || amounts.some((n, i) => n > amounts[i - 1])) throw new Error(`The list isn’t sorted by price: ${amounts}`);
  console.log(`ok  the list is sorted by price, with ${amounts.length} of its rows: ${amounts.join(', ')}`);
  await picture(page, '20b a list by price');
  await page.keyboard.press('Escape');
  await page.locator('footer.key').getByRole('button', { name: 'Show all' }).click();
  await page.getByRole('button', { name: 'The sheet’s order' }).click();
  if ((await listed()).length || JSON.stringify(things().cells) !== asWas) throw new Error('Sorting changed something in the sheet.');

  // What there is for an insurer, how long things lasted, upkeep that is done, and a purchase in the plan.
  await graphs.getByRole('button', { name: 'What you have' }).click();
  await graphs.getByRole('button', { name: 'Make a list for the insurer' }).click();
  await page.getByText(/^“For the insurer \d{4}-\d\d-\d\d\.xlsx” has 1\d things in it\./).waitFor();
  const lists = readdirSync(money).filter((name) => name.startsWith('For the insurer '));
  const forInsurer = openWorkbook(readFileSync(join(money, lists[0]))).sheet('What there is');
  if (lists.length !== 1 || forInsurer?.get(4, 2)?.v !== 'What it is' || !forInsurer.get(5, 2)?.v) throw new Error(`The list for the insurer isn’t right: ${lists}`);
  await picture(page, '20c what there is at home');
  await graphs.getByRole('button', { name: 'Lifespans' }).click();
  await graphs.getByRole('button', { name: /^Drill/ }).click();
  await graphs.getByText('The one that you have is').waitFor();
  await picture(page, '20d how long things lasted');
  await graphs.getByRole('button', { name: 'Plan ahead' }).click();
  const upkeep = graphs.locator('section').filter({ has: page.getByRole('heading', { name: 'Upkeep' }) });
  const service = upkeep.getByRole('listitem').filter({ hasText: 'Service' });
  await service.getByRole('button', { name: 'Done' }).click();
  const writing = page.getByRole('dialog', { name: 'Upkeep: Heat pump' });
  await writing.getByLabel('Cost').fill('195');
  await writing.getByRole('button', { name: 'Write it down' }).click();
  await until('what was done is in the table beside the list', () => things().cells.some((line) => line[10]?.v === 'Heat pump' && line[13]?.v === 195 && line[15]?.v === 2));
  await service.getByRole('button', { name: /^Heat pump/ }).click();
  await graphs.getByRole('button', { name: 'Plan it…' }).click();
  const planning = page.getByRole('dialog', { name: 'Plan Heat pump' });
  await planning.getByLabel('Month').selectOption({ label: 'June 2028' });
  await planning.getByRole('textbox', { name: 'Cost' }).fill('2750');
  await picture(page, '20e a big purchase in the plan');
  await planning.getByRole('button', { name: 'Put it in the plan' }).click();
  await until('a big purchase is in the plan, with a note', () => bookInFile().entered['2028-06']?.['# one-off costs'] === 2750 && bookInFile().words['2028-06']?.['# comment'] === 'Heat pump');
  for (let n = 0; n < 2; n++) await page.keyboard.press('Control+Z');
  await until('both are undone', () => JSON.stringify(things().cells) === asWas && !bookInFile().words['2028-06']?.['# comment']);

  // Another name for a column, which the app hears of too.
  const itsSettings = () => JSON.stringify(bookInFile().tabs.find((t) => t.name === 'AppConfig')?.cells);
  const asSet = itsSettings();
  await page.getByRole('columnheader', { name: 'Lasts', exact: true }).dblclick();
  await page.getByLabel('Name of the column').fill('Years that it should last');
  await page.keyboard.press('Enter');
  await until('a column has another name, in both lists and in the settings of the app', () => things().cells.filter((line) => line[4]?.v === 'Years that it should last').length === 2 && itsSettings().includes('life=Years that it should last'));
  await graphs.getByRole('heading', { name: 'What to replace next' }).waitFor();
  await picture(page, '20f names above the columns');
  // Something that usually needs a service, and nothing says when.
  await inList(13, 2).click();
  await page.keyboard.type('E-bike');
  await page.keyboard.press('Enter');
  const which = page.getByRole('group', { name: 'Which list' });
  await which.getByRole('button', { name: 'Upkeep' }).click();
  if ((await named()) !== 'Item, What was done, Done on, Cost, By, Again after (years)') throw new Error(`The columns of the upkeep are called ${await named()}.`);
  await upkeep.getByRole('listitem').filter({ hasText: 'E-bike' }).getByRole('button', { name: 'Set up…' }).click();
  await page.getByRole('dialog', { name: 'Upkeep: E-bike' }).getByLabel('Cost').fill('150');
  await picture(page, '20g setting up upkeep');
  await page.getByRole('button', { name: 'Set it up' }).click();
  await until('what it needs is in the upkeep, without a day', () => things().cells.some((line) => line[10]?.v === 'E-bike' && line[11]?.v === 'Service' && line[12]?.v === undefined && line[15]?.v === 1));
  await upkeep.getByText('Service, due now').waitFor();
  await picture(page, '20h the upkeep by itself');
  await which.getByRole('button', { name: 'To buy' }).click();
  if ((await named()) !== 'Room, Item, Bought, Paid, Years that it should last') throw new Error(`The columns of what to buy are called ${await named()}.`);
  await which.getByRole('button', { name: 'Whole sheet' }).click();
  await page.getByRole('columnheader', { name: 'A', exact: true }).waitFor();
  await which.getByRole('button', { name: 'Things' }).click();
  for (let n = 0; n < 3; n++) await page.keyboard.press('Control+Z');
  await until('all of that is undone', () => JSON.stringify(things().cells) === asWas && itsSettings() === asSet);

  // Trying things out leaves the plan alone, until it is kept.
  await screens.getByRole('button', { name: 'FIRE' }).click();
  await page.getByRole('button', { name: 'Try things out' }).click();
  await variables.getByRole('button', { name: 'Stop at age, more' }).click();
  await variables.getByRole('button', { name: 'Spending, more' }).click();
  const trying = page.getByRole('status').filter({ hasText: 'You are trying things out.' });
  await trying.getByText('Different now: 1 cell, and $1,000 a year more spent. The money').waitFor();
  await graphs.getByText(/with what you are trying out and one thing changed at a time/).waitFor();
  await graphs.getByText(/^The money lasts past 90 in/).waitFor();
  await picture(page, '21 trying things out');
  if ((await stopAt.inputValue()) !== '58' || (await inPlan(24, 5).textContent()) === '$0' || (await inPlan(23, 5).textContent()) !== '$1,000') throw new Error('What is tried isn’t in the table.');
  if (stopEarly().cells[7][1]?.v !== 57) throw new Error('What is only tried is in the master file.');
  await page.keyboard.press('Control+Z');
  await trying.getByText(/Different now: 1 cell\. /).waitFor();
  await trying.getByRole('button', { name: 'Keep this change' }).click();
  await until('what was tried is in the plan once it is kept', () => stopEarly().cells[7][1]?.v === 58);
  if (await trying.count()) throw new Error('It still says that this is only being tried.');
  await page.getByRole('checkbox', { name: 'Graphs' }).uncheck();
  if (await graphs.count()) throw new Error('The graphs don’t go away.');
  await devtools.send('Emulation.clearDeviceMetricsOverride');
  await devtools.detach();

  await screens.getByRole('button', { name: /^Google/ }).click();
  await page.getByText('2029 is new here').waitFor();
  await page.getByText('Right-click Rates now, choose Duplicate, and rename the copy to Rates in 2028.').waitFor();
  await page.getByText('Right-click the letter of column B and choose Insert 1 column left.').waitFor();
  for (const [what, name, right] of [
    ['the forecast', 'Groceries, January 2027', /^=[A-Z]+\d+\*1\.03$/],
    ['the bill', 'Days (Power) to Read by (Power), December 2026', /^31\t0\.3105\t0\.97\t60800\t=([A-Z]+)(\d+)-\1\d+\t=[A-Z]+\2\*[A-Z]+\2\tThem$/],
    ['the value', 'Index fund, December 2026', /^=29000\+500$/],
    ['the value from a price', 'US shares, November 2026', /^\d+(\.\d+)?$/],
    ['the expected growth', 'Index fund, expected growth', /^=8%\/12$/],
    ['the change in another tab', 'Stop early, I11 to I12', /^=G11\/12\r?\n=G12\/12$/],
    ['the new row', 'Things at home, A7 to G7', /^Kitchen\tToaster\t2026\/11\/25\t120\t4\t=\(IF\(H7<>"",H7,\$F\$1\)-C7\)\/365\.25\t=D7\/E7$/],
  ] as const) {
    const row = page.getByRole('row', { name });
    await row.getByRole('button', { name: 'Copy' }).click();
    await row.getByText('Now click').waitFor();
    const pasted = powershell('Get-Clipboard -Raw');
    if (!right.test(pasted)) throw new Error(`On the clipboard, ${what} is ${pasted}.`);
    console.log(`ok  ${what} is on the clipboard as ${pasted}`);
  }
  for (const table of ['Visa', 'Main bank', 'Wise']) {
    const card = page.getByRole('region', { name: table });
    const copy = card.getByRole('button', { name: /^Copy \d+ rows?$/ });
    const rows = Number((await copy.textContent())!.match(/\d+/)![0]);
    await copy.click();
    await card.getByRole('button', { name: 'Copy again' }).waitFor();
    const lines = powershell('Get-Clipboard -Raw').split(/\r?\n/).filter(Boolean).length;
    if (lines !== rows) throw new Error(`${table}: ${rows} rows were copied, and the clipboard has ${lines}.`);
    console.log(`ok  ${table}: ${rows} rows are on the clipboard`);
    if (table === 'Main bank') await picture(page, '19 google');
    await card.getByRole('button', { name: /in the sheet$/ }).click();
    await card.getByText('Every row is in Google.').waitFor();
  }

  // The other workbook that the app reads, with prices in its formulas, and with the number of shares that Holdings goes by.
  await page.getByRole('region', { name: 'Another workbook' }).getByRole('button', { name: /^Load Investments - sample\.xlsx/ }).click();
  await page.getByText(/^All \d+ formulas in Investments come to the same as in Google\.$/).waitFor();
  await until('the workbook is saved, and the tool asks for its prices', () => bookInFile().workbooks.length === 1 && wanted().symbols.includes('ZZKL.NZ'));
  writeFileSync(join(prices, 'finance-tool.prices.json'), fakePrices(wanted().symbols, new Date()));
  await screens.getByRole('button', { name: 'Investments' }).click();
  await inTab(8, 3).click();
  await page.getByText('With MarketMonitor’s prices, saved').waitFor();
  await page.keyboard.type('=25*GOOGLEFINANCE("NASDAQ:ZZZQ")*GOOGLEFINANCE("CURRENCY:USDNZD")');
  await page.keyboard.press('Enter');
  await until('the number of shares that was typed there is the one in Holdings', () => bookInFile().workbooks[0].tabs.find((t) => t.name === LIST)!.cells[7][2]?.f?.startsWith('25*') === true && bookInFile().shares?.find((s) => s.name === 'Zedcorp')?.units === 25);
  if ((await inTab(8, 5).textContent()) !== '25') throw new Error(`Beside it there are ${await inTab(8, 5).textContent()} units.`);
  await picture(page, '22 another workbook');
  // The last change was a moment ago, so this has to be saved on the way out.
  await inTab(2, 3).click();
  await page.keyboard.type('8100');
  await page.keyboard.press('Enter');
  await close(app);
  if (bookInFile().workbooks[0].tabs.find((t) => t.name === LIST)!.cells[1][2]?.v !== 8100) throw new Error('What was typed last wasn’t saved when the window closed.');
  if (!rowsInFile().every((r) => r.sheetRow && r.category !== undefined)) throw new Error('The last change wasn’t saved when the window closed.');
  console.log('ok  the last change was saved on closing');
  const made = openWorkbook(readFileSync(spreadsheet));
  const rows = made.sheet('Bank rows')!.lastRow - 1;
  if (rows !== rowsInFile().length) throw new Error(`The spreadsheet copy has ${rows} rows.`);
  for (const tab of ['Planning', 'Breakdowns', 'Holdings', 'Returns', 'Shares', 'Stop early', 'Loan faster', 'Plan in Google', 'Kept plans']) if (!made.sheet(tab)) throw new Error(`The spreadsheet copy has no tab ${tab}.`);
  console.log(`ok  the spreadsheet copy was made on closing, with all ${rows} rows, the plan, the breakdowns, the holdings, the returns, the shares and the other tabs`);
  if (openWorkbook(readFileSync(investments)).sheet(LIST)?.number(2, 3) !== 8100) throw new Error('The other workbook has no spreadsheet copy with the last change.');
  console.log('ok  so was the one of the other workbook');

  // Choosing the folder for spare backups takes a window of Windows itself, so this chooses it.
  const spare = join(root, 'NAS');
  mkdirSync(spare);
  // Windows itself says where the app keeps its settings, so they aren't in the folder above.
  const settings = join(process.env.APPDATA!, 'app.financetool.desktop', 'settings.json');
  writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, 'utf8')), spare }));

  ({ app, page } = await open());
  await page.getByText('Saved').waitFor();
  console.log('ok  it opens again without questions');
  // A file has its own name once all of it is there. Until then it starts with ~.
  const kept = () => readdirSync(spare).filter((name) => !name.startsWith('~')).sort();
  await until('the spare backup is made', () => kept().length === 4);
  const originals = [join(money, 'Finance app data.json'), master, investments, spreadsheet];
  for (const [i, name] of kept().entries()) {
    const isRight = originals[i] === master ? name.startsWith('Finance master ') : name === basename(originals[i]);
    if (!isRight || !readFileSync(join(spare, name)).equals(readFileSync(originals[i]))) throw new Error(`In the spare backup, ${name} isn’t the same as ${basename(originals[i])}.`);
  }

  // An older copy that is open in Excel, which lets nobody else change it.
  writeFileSync(spreadsheet, spreadsheetOf(bookInFile(), 'an older version', new Date().toISOString()));
  const excel = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${spreadsheet}', 'Open', 'Read', 'Read'); 'open'; Start-Sleep 60`], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(excel.stdout, 'data');
  await page.getByRole('button', { name: /^Settings/ }).click();
  await page.getByRole('button', { name: 'Bring it up to date' }).click();
  await page.getByText('open in another program').waitFor();
  const make = page.getByRole('button', { name: 'Make it now' });
  renameSync(spare, `${spare} is off`);
  await make.click();
  await page.getByText('isn’t there right now').waitFor();
  await picture(page, '20 files and folders');
  renameSync(`${spare} is off`, spare);
  await make.click();
  await page.getByText('1 day so far').waitFor();
  console.log('ok  the spare backup says when its folder is off');
  excel.kill();
  await once(excel, 'exit');
  await page.getByRole('button', { name: 'Bring it up to date' }).click();
  await page.getByText('Up to date, checked').waitFor();
  console.log('ok  a spreadsheet copy that is open in another program is made as soon as it is closed');

  await page.getByRole('button', { name: /Synced|Not synced|Sync now/ }).click();
  await page.getByRole('button', { name: /^Synced/ }).waitFor();
  console.log('ok  the button at the bottom says when everything was synced');

  const forApp = page.locator('section', { hasText: 'The copy for your app' });
  await forApp.getByRole('button', { name: 'Use the app’s folder in Dropbox' }).click();
  await forApp.getByText('Up to date, checked').waitFor();
  await forApp.scrollIntoViewIfNeeded();
  await picture(page, '20 the copy for the app');
  const { key } = JSON.parse(readFileSync(settings, 'utf8')).app;
  const inApp = buildLedger(sheetDataOf(readToolCopy(await unlock(new Uint8Array(readFileSync(join(appFolder, LOCKED_NAME))), await openKey(key)))));
  const cards = inApp.data.columns.card_category.filter(Boolean).length - 1;
  const inBook = rowsInFile().filter((r) => r.kind === 'card' && r.category).length;
  if (cards !== inBook) throw new Error(`The copy for the app has ${cards} card rows with a category, and the master file has ${inBook}.`);
  console.log(`ok  the app gets a locked copy, with ${inApp.months.length} months and all ${cards} card rows`);
  if (!inApp.data.columns.not_there?.includes('Raise')) throw new Error('The app doesn’t have the column that its settings name now.');
  console.log('ok  and it goes by the settings as they are in the tool');

  const second = spawn(exe, { env });
  await until('a second start goes away again', () => second.exitCode !== null);
  if (app.exitCode !== null) throw new Error('The second start took the first one with it.');

  // The folder of the master file is away just when the window closes, such as one on a NAS.
  const menu = () => page.getByRole('navigation', { name: 'Screens' });
  const planned = () => bookInFile().entered['2027-01']?.groceries;
  await menu().getByRole('button', { name: 'Planning' }).click();
  // It still has the years and groups that were chosen above.
  await page.getByRole('group', { name: 'Rows' }).getByRole('button', { name: 'Months' }).click();
  await page.getByRole('group', { name: 'Columns' }).getByRole('button', { name: 'Categories' }).click();
  await page.locator('[role=rowheader]', { hasText: 'Jan 2027' }).waitFor();
  await page.locator('[role=columnheader][title="Groceries"]').waitFor();
  await (await cellOf(page, 'Jan 2027', 'Groceries')).click();
  renameSync(money, `${money} is off`);
  await page.keyboard.type('777');
  await page.keyboard.press('Enter');
  await close(app);
  renameSync(`${money} is off`, money);
  if (planned() === 777) throw new Error('The master file was saved in a folder that wasn’t there.');
  ({ app, page } = await open());
  await page.getByText('Your last changes weren’t saved').waitFor();
  await picture(page, '21 not saved');
  await page.getByRole('button', { name: 'Use my last changes' }).click();
  await until('what couldn’t be saved is saved after all', () => planned() === 777);

  await page.getByRole('button', { name: /^Settings/ }).click();
  // Rows from Akahu, only of the account that is chosen, and nowhere but on the screen.
  const fromAkahu = page.locator('.akahu');
  await fromAkahu.getByRole('button', { name: 'Set it up' }).click();
  await fromAkahu.getByLabel('App ID Token').fill(TOKENS.app);
  await fromAkahu.getByLabel('User Access Token').fill('user_token_x');
  await fromAkahu.getByRole('button', { name: 'Use these tokens' }).click();
  await fromAkahu.getByText('Akahu doesn’t take these two tokens').waitFor();
  await fromAkahu.getByLabel('User Access Token').fill(TOKENS.user);
  await fromAkahu.getByRole('button', { name: 'Use these tokens' }).click();
  await fromAkahu.getByLabel(/Rewards card/).selectOption('card');
  await fromAkahu.getByText('Got just now').waitFor();
  await fromAkahu.scrollIntoViewIfNeeded();
  await picture(page, '22 rows from Akahu');
  if (askedAkahu.some((a) => a !== 'GET /v1/accounts' && a !== 'GET /v1/accounts/acc_card/transactions')) throw new Error(`Akahu was asked for more than it should: ${askedAkahu.join(', ')}`);
  const lockedTokens = readFileSync(join(settings, '..', 'akahu.json'), 'utf8');
  if (lockedTokens.includes(TOKENS.app) || lockedTokens.includes(TOKENS.user)) throw new Error('The tokens for Akahu aren’t locked.');
  await menu().getByRole('button', { name: /^Statements/ }).click();
  await page.getByRole('tab', { name: /^Not final/ }).click();
  // In the list, and beside it as one of the payments that made the month different.
  await page.getByText('SQ *LS4471').first().waitFor();
  await page.getByRole('region', { name: /^What made .* different$/ }).getByText('SQ *LS4471').waitFor();
  await picture(page, '23 not final');
  if (readFileSync(master, 'utf8').includes('trans_new')) throw new Error('A row from Akahu is in the master file.');
  console.log('ok  rows from Akahu are only there to look at');
  await page.getByRole('button', { name: /^Settings/ }).click();
  await fromAkahu.getByRole('button', { name: 'Stop using it' }).click();
  await until('nothing of Akahu is left', () => !existsSync(join(settings, '..', 'akahu.json')));

  await page.getByRole('button', { name: 'Go back to an earlier version' }).click();
  await page.getByRole('button', { name: /^Start of/ }).click();
  await page.getByText(`${had} bank rows`).waitFor();
  await picture(page, '24 earlier versions');
  await page.getByRole('button', { name: 'Go back to this version' }).click();
  await until('the version from the start of the day is back', () => rowsInFile().length === had);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await until('Undo brings the present one back', () => planned() === 777);
  await close(app);
} catch (e) {
  await picture(page, 'failed').catch(() => {});
  throw e;
} finally {
  app.kill();
  akahu.close();
}
process.exit(0);
