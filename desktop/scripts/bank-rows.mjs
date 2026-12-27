/**
 * Builds the program that gets bank rows from Akahu, and puts it where the installer takes it from. The name has the kind of
 * computer in it, because Tauri looks for that. The Windows build runs this by itself.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';

const kind = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/^host: (\S+)/m)[1];
const end = kind.includes('windows') ? '.exe' : '';
execFileSync('cargo', ['build', '--release', '--locked', '--manifest-path', 'bank-rows/Cargo.toml', '--target-dir', 'bank-rows/target'], { stdio: 'inherit' });
mkdirSync('src-tauri/binaries', { recursive: true });
copyFileSync(`bank-rows/target/release/bank-rows${end}`, `src-tauri/binaries/bank-rows-${kind}${end}`);
