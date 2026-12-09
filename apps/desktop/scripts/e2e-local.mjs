// Test the actual desktop with mocks and blocked network access. No account, database server or keys.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
const electron = createRequire(import.meta.url)('electron');
if (typeof electron !== 'string' || !existsSync(electron)) throw Error('Install the Electron runtime before running desktop acceptance.');
const directory = path.resolve('.data', 'local-acceptance-' + Date.now());
mkdirSync(directory, { recursive: true });
const resultFile = path.join(directory, 'result.json');
const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
const result = spawnSync(electron, ['.', '--selftest-local', '--mock-providers', '--user-data-dir=' + path.join(directory, 'profile'), '--result-file=' + resultFile], { env, encoding: 'utf8', windowsHide: true, timeout: 45000 });
process.stdout.write(result.stdout ?? ''); process.stderr.write(result.stderr ?? '');
if (result.status !== 0 || !existsSync(resultFile) || JSON.parse(readFileSync(resultFile, 'utf8')).ok !== true) throw Error('Local desktop acceptance failed. See ' + directory);
