// Builds the Windows installer into release/out (see electron-builder.config.cjs and docs/desktop-release.md).
//
//   node scripts/package.mjs            installer (ClariPrompt-Setup-<version>.exe) + the unpacked app
//   node scripts/package.mjs --dir      unpacked app only (quicker; enough for the smoke test)
//   node scripts/package.mjs --store    Microsoft Store package (ClariPrompt-<version>-store.appx), unsigned: the Store signs it
//
// Meant for CI on Windows. On a PC with Smart App Control the packaging tools may be blocked; do not turn it off.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const electron = path.join(path.dirname(require.resolve('electron/package.json')), 'dist');
if (!existsSync(path.join(electron, 'electron.exe'))) {
  throw new Error('The Electron runtime is not installed (was ELECTRON_SKIP_BINARY_DOWNLOAD set for npm ci?).');
}

console.log(`Building ClariPrompt ${pkg.version}…`);
if (process.argv.includes('--store')) process.env.DESKTOP_STORE = 'true';
execFileSync(process.execPath, ['build.mjs'], { stdio: 'inherit' });
if (!existsSync('assets/icon.ico') || !existsSync('assets/appx/StoreLogo.png')) execFileSync(process.execPath, ['scripts/make-icon.mjs'], { stdio: 'inherit' });

// The app as it is installed: bundled code and assets only. Everything it imports is inside dist/.
const releaseRoot = path.resolve('release');
const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (/[{}]/.test(desktopRoot)) throw new Error('Packaging from a path containing braces is unsupported until upstream glob ignore handling is fixed.');
if (releaseRoot !== path.join(desktopRoot, 'release')) throw Error('Unexpected packaging directory');
rmSync(releaseRoot, { recursive: true, force: true });
mkdirSync('release/app', { recursive: true });
writeFileSync(
  'release/app/package.json',
  JSON.stringify({ name: 'clariprompt', productName: pkg.productName, version: pkg.version, description: 'ClariPrompt', author: pkg.author, main: pkg.main }, null, 2),
);
cpSync('dist', 'release/app/dist', { recursive: true, filter: (src) => !src.endsWith('.map') });
cpSync('assets', 'release/app/assets', { recursive: true });
for (const name of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) if (existsSync('../../' + name)) cpSync('../../' + name, 'release/app/' + name);

const cli = require.resolve('electron-builder/cli.js');
const args = ['--config', 'electron-builder.config.cjs', '--win', '--x64', '--publish', 'never', ...(process.argv.includes('--dir') ? ['--dir'] : [])];
execFileSync(process.execPath, [cli, ...args], { stdio: 'inherit' });
console.log('\nDone: release/out');
