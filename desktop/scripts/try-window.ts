/**
 * Tries the built Windows app on made-up files, the way a person would: first use, new rows, choices, copying
 * for Google, closing and opening again. GitHub runs it after every Windows build.
 *
 *   npm run try-window -- src-tauri/target/release/finance-tool.exe
 */
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { readBook } from '../src/model/book';
import { spreadsheetOf } from '../src/model/spreadsheet';
import { googleCopy, statementFolder } from '../src/sample/files';
import { fakeRows } from '../src/sample/world';
import { openWorkbook } from '../src/model/xlsx';

if (process.platform !== 'win32' || !process.env.CI) throw new Error('This sets the tool up with made-up files, so it only runs on a build machine.');

const PORT = 9333;
const exe = resolve(process.argv[2]);
const pictures = resolve('pictures');
const root = mkdtempSync(join(tmpdir(), 'finance-tool-'));
const money = join(root, 'Dropbox', 'Money');
const master = join(money, 'Finance master.json');
const spreadsheet = join(money, 'Finance spreadsheet.xlsx');
const env = { ...process.env, APPDATA: join(root, 'appdata') };

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const powershell = (script: string) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();
const rowsInFile = () => readBook(readFileSync(master, 'utf8')).rows;

async function until(what: string, isTrue: () => boolean | Promise<boolean>, seconds = 20) {
  const start = Date.now();
  while (!(await isTrue())) {
    if (Date.now() - start > seconds * 1000) throw new Error(`Never happened: ${what}`);
    await wait(100);
  }
  console.log(`ok  ${what} (${Date.now() - start} ms)`);
}

/**
 * Lets this script see and use the app's screen. Everything on a build machine runs as an administrator, and then
 * WebView2 takes such a setting from here only, not from the environment.
 */
function openToScripts() {
  powershell(`
    $key = 'HKLM:\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'
    New-Item -Path $key -Force | Out-Null
    New-ItemProperty -Path $key -Name '${basename(exe)}' -Value '--remote-debugging-port=${PORT}' -PropertyType String -Force | Out-Null`);
}

/** Statement files, a copy of the sheet in Downloads, and Dropbox's note about where its folder is. */
function putFiles() {
  const rows = fakeRows();
  const statements = join(money, 'Statements');
  for (const folder of [statements, join(root, 'appdata', 'Dropbox'), join(homedir(), 'Downloads'), pictures]) mkdirSync(folder, { recursive: true });
  statementFolder(rows).forEach((f, i, all) => {
    writeFileSync(join(statements, f.name), f.bytes);
    const saved = Date.now() / 1000 - (all.length - i) * 3600;
    utimesSync(join(statements, f.name), saved, saved);
  });
  const sheet = googleCopy(rows);
  writeFileSync(join(homedir(), 'Downloads', sheet.name), sheet.bytes);
  writeFileSync(join(root, 'appdata', 'Dropbox', 'info.json'), JSON.stringify({ personal: { path: join(root, 'Dropbox') } }));
}

/** Starts the app and takes hold of its screen. */
async function open(): Promise<{ app: ChildProcess; page: Page }> {
  const app = spawn(exe, { env, stdio: 'inherit' });
  for (let tries = 1; app.exitCode === null; tries++) {
    try {
      const page = (await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)).contexts()[0]?.pages()[0];
      if (page) return { app, page };
    } catch (e) {
      if (tries > 30) {
        console.log(powershell("Get-CimInstance Win32_Process -Filter \"Name = 'msedgewebview2.exe'\" | Select-Object -ExpandProperty CommandLine"));
        throw e;
      }
    }
    await wait(1000);
  }
  throw new Error(`The tool stopped by itself, with code ${app.exitCode}.`);
}

/** Closes the window as its own button does. What isn't saved yet has to be saved first. */
async function close(app: ChildProcess) {
  powershell(`(Get-Process -Id ${app.pid}).CloseMainWindow()`);
  await until('the window closes', () => app.exitCode !== null);
}

async function picture(page: Page, name: string) {
  const jpeg = await page.screenshot({ path: join(pictures, `${name}.jpg`), type: 'jpeg', quality: 60 });
  // Also in the log, for whoever can't download the pictures from GitHub.
  console.log(`::group::Picture: ${name}\n${jpeg.toString('base64')}\n::endgroup::`);
}

openToScripts();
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

  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: /^Google/ }).click();
  for (const table of ['Visa', 'Main bank', 'Wise']) {
    const card = page.getByRole('region', { name: table });
    const copy = card.getByRole('button', { name: /^Copy \d+ rows?$/ });
    const rows = Number((await copy.textContent())!.match(/\d+/)![0]);
    await copy.click();
    await card.getByRole('button', { name: 'Copy again' }).waitFor();
    const lines = powershell('Get-Clipboard -Raw').split(/\r?\n/).filter(Boolean).length;
    if (lines !== rows) throw new Error(`${table}: ${rows} rows were copied, and the clipboard has ${lines}.`);
    console.log(`ok  ${table}: ${rows} rows are on the clipboard`);
    if (table === 'Main bank') await picture(page, '3 google');
    await card.getByRole('button', { name: /in the sheet$/ }).click();
    await card.getByText('Every row is in Google.').waitFor();
  }

  // The last click was a moment ago, so this has to be saved on the way out.
  await close(app);
  if (!rowsInFile().every((r) => r.sheetRow && r.category !== undefined)) throw new Error('The last change wasn’t saved when the window closed.');
  console.log('ok  the last change was saved on closing');
  const rows = openWorkbook(readFileSync(spreadsheet)).sheet('Bank rows')!.lastRow - 1;
  if (rows !== rowsInFile().length) throw new Error(`The spreadsheet copy has ${rows} rows.`);
  console.log(`ok  the spreadsheet copy was made on closing, with all ${rows} rows`);

  ({ app, page } = await open());
  await page.getByText('Saved').waitFor();
  console.log('ok  it opens again without questions');

  // An older copy that is open in Excel, which lets nobody else change it.
  writeFileSync(spreadsheet, spreadsheetOf(readBook(readFileSync(master, 'utf8')), 'an older version', new Date().toISOString()));
  const excel = spawn('powershell', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${spreadsheet}', 'Open', 'Read', 'Read'); 'open'; Start-Sleep 60`], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(excel.stdout, 'data');
  await page.getByRole('button', { name: 'Files and folders' }).click();
  await page.getByRole('button', { name: 'Bring it up to date' }).click();
  await page.getByText('open in another program').waitFor();
  await picture(page, '4 files and folders');
  excel.kill();
  await once(excel, 'exit');
  await page.getByRole('button', { name: 'Bring it up to date' }).click();
  await page.getByText('Up to date, checked').waitFor();
  console.log('ok  a spreadsheet copy that is open in another program is made as soon as it is closed');

  const second = spawn(exe, { env });
  await until('a second start goes away again', () => second.exitCode !== null);
  if (app.exitCode !== null) throw new Error('The second start took the first one with it.');
  await close(app);
} catch (e) {
  await picture(page, 'failed').catch(() => {});
  throw e;
} finally {
  app.kill();
}
process.exit(0);
