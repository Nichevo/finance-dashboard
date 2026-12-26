/** What the scripts that try the real app on GitHub's Windows machine have in common. */
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';

export const PORT = 9333;
export const pictures = resolve('pictures');

export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
export const powershell = (script: string) => execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim();

export async function until(what: string, isTrue: () => boolean | Promise<boolean>, seconds = 20) {
  const start = Date.now();
  while (!(await isTrue())) {
    if (Date.now() - start > seconds * 1000) throw new Error(`Never happened: ${what}`);
    await wait(100);
  }
  console.log(`ok  ${what} (${Date.now() - start} ms)`);
}

/**
 * Lets a script see and use the app's screen. Everything on a build machine runs as an administrator, and then
 * WebView2 takes such a setting from here only, not from the environment.
 */
export function openToScripts(program: string) {
  powershell(`
    $key = 'HKLM:\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments'
    New-Item -Path $key -Force | Out-Null
    New-ItemProperty -Path $key -Name '${program}' -Value '--remote-debugging-port=${PORT}' -PropertyType String -Force | Out-Null`);
}

/** Takes hold of the app's screen, once it is there. */
export async function screenOf(isRunning: () => boolean): Promise<Page> {
  for (let tries = 1; isRunning(); tries++) {
    try {
      const page = (await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)).contexts()[0]?.pages()[0];
      if (page) return page;
    } catch (e) {
      if (tries > 30) {
        console.log(powershell("Get-CimInstance Win32_Process -Filter \"Name = 'msedgewebview2.exe'\" | Select-Object -ExpandProperty CommandLine"));
        throw e;
      }
    }
    await wait(1000);
  }
  throw new Error('The tool stopped by itself.');
}

/** Takes a picture of the screen, and makes sure that it fits: this window is smaller than most. */
export async function picture(page: Page, name: string) {
  const jpeg = await page.screenshot({ path: join(pictures, `${name}.jpg`), type: 'jpeg', quality: 60 });
  // Also in the log, for whoever can't download the pictures from GitHub.
  console.log(`::group::Picture: ${name}\n${jpeg.toString('base64')}\n::endgroup::`);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (over > 0) throw new Error(`In picture "${name}", something sticks out of the window by ${over} pixels.`);
}
