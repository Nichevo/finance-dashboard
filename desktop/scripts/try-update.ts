/**
 * Checks on a real Windows machine that the tool can update itself. It is installed, offered a "new version" by a stand-in
 * for GitHub on the same machine (the same installer), and told to install it. GitHub runs it after every Windows build.
 *
 *   npm run try-update
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { emptyBook, writeBook } from '../src/model/book';
import { openToScripts, picture, pictures, powershell, screenOf, until, wait } from './onWindows';

if (process.platform !== 'win32' || !process.env.CI) throw new Error('This installs the tool, so it only runs on a build machine.');

// Found here, because npm on Windows breaks a path with a space in it.
const built = resolve('src-tauri/target/release/bundle/nsis');
const setup = join(built, readdirSync(built).find((name) => name.endsWith('-setup.exe'))!);
const body = readFileSync(setup);
const right = createHash('sha256').update(body).digest('hex');
let sha = right;
const KEY = 'github_pat_MADEUP';
const SITE = 'http://127.0.0.1:8437';
const FILES = 'http://127.0.0.1:8438';
const REPO = '/repos/Nichevo/finance-dashboard/releases';
const uninstall = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Finance Tool";
const installed = (name: string) => powershell(`(Get-ItemProperty '${uninstall}').${name}`).replace(/^"|"$/g, '');
const running = () => powershell("(Get-Process finance-tool -ErrorAction SilentlyContinue).Id -join ','").split(',').filter(Boolean);
const asked: string[] = [];

const github = createServer((q, a) => {
  asked.push(`${q.url} ${q.headers.authorization ? 'with' : 'without'} a key`);
  if (q.headers.authorization !== `Bearer ${KEY}`) return void a.writeHead(q.headers.authorization ? 401 : 404).end('{}');
  if (q.url === `${REPO}/assets/7`) return void a.writeHead(302, { Location: `${FILES}/setup` }).end();
  const asset = { name: 'Finance.Tool_9.9.9_x64-setup.exe', url: `${SITE}${REPO}/assets/7`, size: body.length, digest: `sha256:${sha}` };
  a.end(JSON.stringify([{ tag_name: 'v9.9.9', draft: false, prerelease: false, body: 'A made-up version', published_at: '2031-01-01T00:00:00Z', assets: [asset] }]));
}).listen(8437, '127.0.0.1');
const files = createServer((q, a) => {
  if (q.headers.authorization) throw new Error('The key went along to the address that the file comes from.');
  a.end(body);
}).listen(8438, '127.0.0.1');

const appData = join(process.env.APPDATA!, 'app.financetool.desktop');
const installers = join(process.env.LOCALAPPDATA!, 'app.financetool.desktop', 'updates');
const money = mkdtempSync(join(tmpdir(), 'finance-tool-'));
const master = join(money, 'Finance master.json');
mkdirSync(appData, { recursive: true });
mkdirSync(pictures, { recursive: true });
writeFileSync(join(appData, 'settings.json'), JSON.stringify({ folder: money, statements: [] }));
writeFileSync(master, writeBook(emptyBook()));
/** The installer writes the version again, so this shows whether it ran. */
const forgetVersion = () => powershell(`Set-ItemProperty '${uninstall}' DisplayVersion 0.0.1`);

try {
  execFileSync(setup, ['/S'], { timeout: 180_000 });
  const version = installed('DisplayVersion');
  const exe = join(installed('InstallLocation'), 'finance-tool.exe');
  if (!existsSync(exe)) throw new Error(`The installer didn’t put ${exe} there.`);
  console.log(`ok  version ${version} is installed`);

  openToScripts('finance-tool.exe');
  const app = spawn(exe, { env: { ...process.env, FINANCE_TOOL_VERSIONS: SITE }, stdio: 'inherit' });
  const page = await screenOf(() => app.exitCode === null);
  await page.getByRole('button', { name: 'Files and folders' }).click();
  await page.getByText(`Finance Tool ${version}`).waitFor();
  const key = page.getByLabel('Key for GitHub');
  await key.fill('github_pat_WRONG');
  await page.getByRole('button', { name: 'Use this key' }).click();
  await page.getByText('The key isn’t right').waitFor();
  await key.fill(KEY);
  await page.getByRole('button', { name: 'Use this key' }).click();
  await page.getByText('Version 9.9.9 is out').waitFor();
  await page.getByText('New version 9.9.9').waitFor();
  console.log('ok  a new version is offered once GitHub takes the key');
  await picture(page, '30 a new version');

  sha = '0'.repeat(64);
  const update = page.getByRole('button', { name: 'Update and restart' });
  await update.click();
  await page.getByText('isn’t the file that was published').waitFor({ timeout: 60_000 });
  if (readdirSync(installers).length) throw new Error('Something of the wrong file was kept.');
  console.log('ok  a file that isn’t the published one is refused, and the tool carries on');

  sha = right;
  forgetVersion();
  await update.click();
  await until('the tool closes', () => app.exitCode !== null, 60);
  await until('the installer ran', () => installed('DisplayVersion') === version, 90);
  await until('the tool is open again', () => running().some((id) => id !== String(app.pid)), 60);
  const again = await screenOf(() => running().length > 0);
  await again.getByText('Saved').waitFor();
  console.log('ok  with the same master file');

  forgetVersion();
  const [old] = running();
  const second = spawn(setup, ['/P', '/R', '/UPDATE'], { stdio: 'ignore' });
  await wait(6000);
  if (second.exitCode !== null || running().join() !== old || installed('DisplayVersion') !== '0.0.1') throw new Error('The installer didn’t wait for a tool that is slow to close.');
  powershell(`(Get-Process -Id ${old}).CloseMainWindow()`);
  await until('the installer waits for a tool that is slow to close', () => installed('DisplayVersion') === version, 90);
  await until('and opens it again', () => running().some((id) => id !== old), 60);
} catch (e) {
  console.log('Asked for:', asked);
  throw e;
} finally {
  for (const id of running()) powershell(`Stop-Process -Id ${id} -Force -ErrorAction SilentlyContinue`);
  github.close();
  files.close();
}
process.exit(0);
