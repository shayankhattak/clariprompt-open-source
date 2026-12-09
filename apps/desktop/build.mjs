// Build with esbuild only (Vite/Rollup's native module is blocked by Smart App Control on this PC).
import * as esbuild from 'esbuild';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const watch = process.argv.includes('--watch');
const version = JSON.parse(readFileSync('package.json', 'utf8')).version;
const common = { bundle: true, sourcemap: watch, minify: !watch, define: { __APP_VERSION__: JSON.stringify(version), __STORE_BUILD__: JSON.stringify(process.env.DESKTOP_STORE === 'true'), 'process.env.NODE_ENV': JSON.stringify(watch ? 'development' : 'production') }, logLevel: 'info' };

const configs = [
  {
    ...common,
    entryPoints: ['src/main/main.ts'],
    outfile: 'dist/main.js',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
  },
  {
    ...common,
    entryPoints: ['src/main/preload.ts'],
    outfile: 'dist/preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
  },
  {
    ...common,
    entryPoints: ['src/renderer/main.tsx'],
    outfile: 'dist/renderer/renderer.js',
    platform: 'browser',
    format: 'iife',
    target: 'chrome140',
    jsx: 'automatic',
  },
];

mkdirSync('dist/renderer', { recursive: true });
const css = readFileSync('../../packages/shared/src/design-tokens.css', 'utf8') + readFileSync('../../packages/shared/src/feedback.css', 'utf8') + readFileSync('../../packages/app/src/app.css', 'utf8');
writeFileSync('dist/renderer/index.html', readFileSync('src/renderer/index.html', 'utf8').replace(/\/\* APP_CSS.*?\*\//, () => css));

if (watch) {
  for (const c of configs) await (await esbuild.context(c)).watch();
} else {
  const results = await Promise.all(configs.map((c) => esbuild.build({ ...c, metafile: true })));
  const dependencies = new Map();
  const missingLicenses = new Set();
  for (const result of results) for (const input of Object.keys(result.metafile.inputs)) {
    if (!input.replaceAll('\\', '/').includes('/node_modules/')) continue;
    let directory = path.dirname(path.resolve(input));
    let dependency;
    while (directory !== path.dirname(directory)) {
      if (existsSync(path.join(directory, 'package.json'))) {
        const candidate = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'));
        if (candidate.name) { dependency = candidate; break; }
      }
      directory = path.dirname(directory);
    }
    if (!dependency) throw new Error('Cannot identify bundled dependency owner');
    if (dependency.name?.startsWith('@clariprompt/')) continue;
    const notices = readdirSync(directory).filter(name => /^(?:licen[cs]e|notice)(?:\.|$)/i.test(name)).map(name => readFileSync(path.join(directory, name), 'utf8'));
    const supplemental = path.resolve('../../third_party', dependency.name.replaceAll('/', '__') + '-' + dependency.version + '.LICENSE');
    if (!notices.length && existsSync(supplemental)) notices.push(readFileSync(supplemental, 'utf8'));
    if (!notices.length) missingLicenses.add(`${dependency.name}@${dependency.version}`);
    dependencies.set(dependency.name, `${dependency.name} ${dependency.version} (${dependency.license ?? 'see license'})\n\n${notices.join('\n\n')}`);
  }
  if (missingLicenses.size) throw new Error(`Missing bundled dependency licenses: ${[...missingLicenses].join(', ')}`);
  writeFileSync('dist/THIRD_PARTY_LICENSES.txt', [...dependencies.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, notice]) => notice).join('\n\n========================================\n\n'));
}
