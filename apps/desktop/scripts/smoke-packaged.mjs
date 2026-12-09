// Starts the packaged app (release/out/win-unpacked) and runs its free local self-tests, with its own data folder.
// Proves the shipped binary boots: packed code, hardened runtime switches, local database. No network needed.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const exe = path.resolve('release/out/win-unpacked/ClariPrompt.exe');
if (!existsSync(exe)) throw new Error(`${exe} not found. Run "npm run package" first.`);
const expected = JSON.parse(readFileSync('package.json', 'utf8')).version;
const work = mkdtempSync(path.join(tmpdir(), 'clariprompt-smoke-'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

let failed = false;
try {
  for (const test of ['--selftest-info', '--selftest-history']) {
    const resultFile = path.join(work, `${test.slice(2)}.json`);
    const r = spawnSync(exe, [test, `--user-data-dir=${path.join(work, 'data')}`, `--result-file=${resultFile}`], { env, encoding: 'utf8', timeout: 120_000 });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
    let result = null;
    try { result = JSON.parse(readFileSync(resultFile, 'utf8')); } catch { /* reported below */ }
    const ok = r.status === 0 && result?.ok === true && result.packaged === true && result.version === expected;
    console.log(`[smoke] ${ok ? 'PASS' : 'FAIL'} ${test} (exit ${r.status}${r.error ? `, ${r.error.message}` : ''}) ${JSON.stringify(result)}`);
    if (!ok) failed = true;
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
