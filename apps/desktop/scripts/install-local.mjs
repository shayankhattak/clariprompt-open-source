// Installs ClariPrompt on THIS PC for the current user: %LOCALAPPDATA%\Programs\ClariPrompt, Start menu and Desktop
// shortcuts, and an entry in Settings → Apps (Uninstall works from there).
//
//   node scripts/install-local.mjs [--runtime=<folder with electron.exe>]
//   node scripts/install-local.mjs --uninstall
//
// Why not the electron-builder installer? Smart App Control is on here and blocks executables without a trusted
// signature or a known reputation. electron-builder rewrites electron.exe (icon, version info, fuses), so its hash is
// new and unknown. Here an Electron runtime is copied byte for byte and only renamed, so Windows still recognises it.
// Not every Electron release is known yet: if this repo's Electron is blocked, pass --runtime= a folder holding an
// Electron build that does run here (same major version family; the renderer targets Chrome 140+).
//
// This is a local test install, not the release build: no code signing, no auto-update, and Electron's hardening
// fuses stay at their defaults (setting them would change the binary). Customers get the signed CI installer.
// User data (%APPDATA%\ClariPrompt) is never touched.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const target = path.join(process.env.LOCALAPPDATA, 'Programs', 'ClariPrompt');
const exe = path.join(target, 'ClariPrompt.exe');
const appDir = path.join(target, 'resources', 'app');
const icon = path.join(appDir, 'assets', 'icon.ico');
const UNINSTALL_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\ClariPrompt';

const powershell = (script, env = {}) => {
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8', env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(r.stderr || `powershell exited ${r.status}`);
  return r.stdout;
};

const running = spawnSync('tasklist', ['/FI', 'IMAGENAME eq ClariPrompt.exe', '/NH'], { encoding: 'utf8' }).stdout;
if (running.includes('ClariPrompt.exe')) {
  console.error('ClariPrompt is running. Quit it (tray icon → Quit, or close all its windows) and run this again.');
  process.exit(1);
}

const removeShortcutsAndEntry = () => powershell(`
foreach ($d in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) { Remove-Item (Join-Path $d 'ClariPrompt.lnk') -ErrorAction SilentlyContinue }
Remove-Item '${UNINSTALL_KEY}' -Recurse -ErrorAction SilentlyContinue`);

if (process.argv.includes('--uninstall')) {
  rmSync(target, { recursive: true, force: true });
  removeShortcutsAndEntry();
  console.log(`Removed ${target}, the shortcuts and the Settings → Apps entry. Your data in %APPDATA%\\ClariPrompt was kept.`);
  process.exit(0);
}

// 1. Pick an Electron runtime that Windows lets run.
// The last runtime that worked is remembered (in the ignored .data folder), so updates need no arguments.
const remembered = path.resolve('../../.data/local-install-runtime.txt');
const runtimeArg = process.argv.find((a) => a.startsWith('--runtime='))?.slice('--runtime='.length)
  ?? (existsSync(remembered) ? readFileSync(remembered, 'utf8').trim() : undefined);
const runtime = path.resolve(runtimeArg ?? path.join(path.dirname(require.resolve('electron/package.json')), 'dist'));
if (!existsSync(path.join(runtime, 'electron.exe'))) throw new Error(`No electron.exe in ${runtime}`);
const probe = spawnSync(path.join(runtime, 'electron.exe'), ['--version'], { encoding: 'utf8', timeout: 30_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
if (probe.error) {
  console.error(`Windows blocked the Electron runtime in ${runtime} (${probe.error.code ?? probe.error.message}).`);
  console.error('Smart App Control does not know this Electron build yet. Run again with --runtime=<folder of an Electron build that runs on this PC>.');
  process.exit(1);
}
const electronVersion = readFileSync(path.join(runtime, 'version'), 'utf8').trim();
if (Number(electronVersion.split('.')[0]) < 38) throw new Error(`Electron ${electronVersion} is too old (needs 38 or newer: the screens target Chrome 140).`);
mkdirSync(path.dirname(remembered), { recursive: true });
writeFileSync(remembered, runtime);

// 2. Build the app.
console.log(`Building ClariPrompt ${pkg.version}…`);
execFileSync(process.execPath, ['build.mjs'], { stdio: ['ignore', 'ignore', 'inherit'] });
if (!existsSync('assets/icon.ico')) execFileSync(process.execPath, ['scripts/make-icon.mjs'], { stdio: 'inherit' });

// 3. Runtime, unmodified (only renamed), then the bundled app code (Electron loads resources/app on its own).
console.log(`Installing to ${target} (Electron ${electronVersion})…`);
rmSync(target, { recursive: true, force: true });
cpSync(runtime, target, { recursive: true });
renameSync(path.join(target, 'electron.exe'), exe);
rmSync(path.join(target, 'resources', 'default_app.asar'), { force: true });
mkdirSync(appDir, { recursive: true });
writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'clariprompt', productName: pkg.productName, version: pkg.version, description: 'ClariPrompt', author: pkg.author, main: pkg.main }, null, 2));
cpSync('dist', path.join(appDir, 'dist'), { recursive: true, filter: (src) => !src.endsWith('.map') });
cpSync('assets', path.join(appDir, 'assets'), { recursive: true });

// 4. Uninstaller (plain commands, so it also runs under Smart App Control's constrained PowerShell).
const uninstallPs1 = path.join(target, 'uninstall.ps1');
writeFileSync(uninstallPs1, `# Removes ClariPrompt (local install). Your data in %APPDATA%\\ClariPrompt is kept.
Get-Process ClariPrompt -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Milliseconds 500
foreach ($d in @("$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs", "$env:USERPROFILE\\Desktop")) { Remove-Item (Join-Path $d 'ClariPrompt.lnk') -ErrorAction SilentlyContinue }
Remove-Item '${UNINSTALL_KEY}' -Recurse -ErrorAction SilentlyContinue
Set-Location $env:TEMP
Remove-Item '${target}' -Recurse -Force -ErrorAction SilentlyContinue
`);

// 5. Shortcuts and the Settings → Apps entry.
const out = powershell(`
$ws = New-Object -ComObject WScript.Shell
foreach ($dir in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
  $lnk = Join-Path $dir 'ClariPrompt.lnk'
  $s = $ws.CreateShortcut($lnk)
  $s.TargetPath = $env:CP_EXE
  $s.WorkingDirectory = $env:CP_DIR
  $s.IconLocation = "$($env:CP_ICON),0"
  $s.Description = 'ClariPrompt: AI voice call assistant'
  $s.Save()
  Write-Output "  shortcut: $lnk"
}
New-Item -Path '${UNINSTALL_KEY}' -Force | Out-Null
$k = '${UNINSTALL_KEY}'
Set-ItemProperty $k DisplayName 'ClariPrompt (local test install)'
Set-ItemProperty $k DisplayVersion $env:CP_VERSION
Set-ItemProperty $k Publisher 'ClariPrompt'
Set-ItemProperty $k DisplayIcon $env:CP_ICON
Set-ItemProperty $k InstallLocation $env:CP_DIR
Set-ItemProperty $k UninstallString ('powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $env:CP_UNINSTALL + '"')
Set-ItemProperty $k NoModify 1 -Type DWord
Set-ItemProperty $k NoRepair 1 -Type DWord
Write-Output '  Settings > Apps: ClariPrompt (local test install)'`, { CP_EXE: exe, CP_DIR: target, CP_ICON: icon, CP_VERSION: pkg.version, CP_UNINSTALL: uninstallPs1 });
process.stdout.write(out);

console.log(`\nClariPrompt ${pkg.version} installed. Open it from the Start menu or the Desktop shortcut.`);
console.log('Your settings, profiles and call history are kept in %APPDATA%\\ClariPrompt across reinstalls.');
