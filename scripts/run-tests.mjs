// Runs a workspace's tests: bundles test/**/*.test.ts(x) with the repo's esbuild, then runs them with `node --test`.
// Why not tsx or vitest: they ship extra native binaries, which Smart App Control on the dev PC may block.
// Usage (from a workspace): node ../../scripts/run-tests.mjs [--external=pkg1,pkg2]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import * as esbuild from 'esbuild';

const cwd = process.cwd();
const testDir = path.join(cwd, 'test');
const outDir = path.join(cwd, '.test-dist');

function find(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return find(p);
    return /\.(?:test|worker)\.tsx?$/.test(e.name) ? [p] : [];
  });
}

let files = find(testDir);
const selected = process.argv.find(a => a.startsWith('--files='))?.slice(8).split(',');
if (selected) {
  if (!selected.length || new Set(selected).size !== selected.length || selected.some(name => !files.some(file => path.relative(testDir, file).replaceAll('\\', '/') === name))) throw Error('Every selected test file must exist under this workspace test directory.');
  files = files.filter(file => selected.includes(path.relative(testDir, file).replaceAll('\\', '/')));
}
if (files.length === 0) {
  console.log(`[test] no tests in ${path.relative(process.cwd(), testDir) || 'test'}/`);
  process.exit(0);
}

const extra = process.argv.find((a) => a.startsWith('--external='))?.slice(11).split(',').filter(Boolean) ?? [];
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
await esbuild.build({
  entryPoints: files,
  outdir: outDir,
  outbase: testDir,
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  jsx: 'automatic',
  sourcemap: 'inline',
  logLevel: 'warning',
  // Third-party packages load from node_modules; workspace packages (@clariprompt/*) are bundled from source.
  external: ['electron', ...extra],
  plugins: [
    {
      name: 'externalize-node-modules',
      setup(b) {
        b.onResolve({ filter: /^[^./]/ }, (args) => {
          // Entry points and absolute paths (C:\...) are ours; only bare package names can be external.
          if (args.kind === 'entry-point' || path.isAbsolute(args.path) || args.path.startsWith('@clariprompt/')) return undefined;
          return { path: args.path, external: true };
        });
      },
    },
  ],
});

const built = readdirSync(outDir, { recursive: true })
  .map(String)
  .filter((f) => f.endsWith('.test.mjs'))
  .map((f) => path.join(outDir, f));
const reports = process.env.TEST_JUNIT_OUTPUT
  ? ['--test-reporter=spec', '--test-reporter-destination=stdout', '--test-reporter=junit', `--test-reporter-destination=${process.env.TEST_JUNIT_OUTPUT}`]
  : [];
const timeout = Number(process.env.TEST_TIMEOUT_MS ?? 30_000);
if (!Number.isSafeInteger(timeout) || timeout < 1000 || timeout > 300_000) throw new Error('Invalid TEST_TIMEOUT_MS');
const r = spawnSync(process.execPath, ['--test', `--test-timeout=${timeout}`, '--enable-source-maps', ...reports, ...built], { stdio: 'inherit' });
process.exit(r.status ?? 1);
