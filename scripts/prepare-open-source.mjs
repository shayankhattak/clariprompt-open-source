/** Explicit source export. Never copies Git history, environment files, databases or deployment evidence. */
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const relative = process.argv.find(arg => arg.startsWith('--out='))?.slice(6) ?? '.data/public-source';
const destination = path.resolve(root, relative);
if (!destination.startsWith(path.join(root, '.data') + path.sep) || !path.basename(destination).startsWith('public-source')) throw Error('Destination must be a new .data/public-source* directory inside this workspace.');
if (existsSync(destination)) throw Error('Destination exists. Use a fresh export directory; existing source is never deleted.');
const plan = JSON.parse(readFileSync(path.join(root, 'opensource/export.json'), 'utf8'));
const files = new Set(plan.files);
const forbidden = file => /(?:^|\/)(?:\.git|\.data|node_modules|dist|release|audits|business-documentation)(?:\/|$)/.test(file) || /(?:^|\/)\.env(?:\.|$)|\.(?:log|age|db|sqlite|pem|key|dpapi|dump|sarif)$/i.test(file);
function collect(relative) {
  if (forbidden(relative)) throw Error('Forbidden export path: ' + relative);
  const absolute = path.resolve(root, relative);
  if (!absolute.startsWith(root + path.sep)) throw Error('Path escapes source root');
  const stat = lstatSync(absolute); if (stat.isSymbolicLink()) throw Error('Symlink not allowed in public export');
  if (stat.isDirectory()) for (const entry of readdirSync(absolute)) collect(relative + '/' + entry);
  else files.add(relative);
}
for (const directory of plan.directories) collect(directory);
const credentialPatterns = [/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/, /\bAKIA[A-Z0-9]{16}\b/, /\bsk-ant-[A-Za-z0-9_-]{24,}\b/, /\bpdl_(?:live|sdbx)_apikey_[A-Za-z0-9_]{20,}\b/, /\b(?:ghp|gho|github_pat)_[A-Za-z0-9_]{30,}\b/];
const violations = [];
for (const file of files) {
  if (forbidden(file)) throw Error('Forbidden export file: ' + file);
  const bytes = readFileSync(path.join(root, file));
  if (/\.(?:ts|tsx|js|mjs|cjs|json|md|yml|yaml|xml|css|html|txt)$/.test(file) && credentialPatterns.some(pattern => pattern.test(bytes.toString('utf8')))) violations.push(file);
}
if (violations.length) throw Error('Potential credentials in export files (values withheld): ' + violations.join(', '));
mkdirSync(destination, { recursive: true });
function copy(from, to) {
  const target = path.resolve(destination, to);
  if (!target.startsWith(destination + path.sep)) throw Error('Destination path escapes export');
  mkdirSync(path.dirname(target), { recursive: true }); copyFileSync(path.join(root, from), target);
}
for (const file of files) copy(file, file);
for (const [from, to] of Object.entries(plan.templates)) copy(from, to);
// Seed dependency resolution only. npm install --package-lock-only prunes the private workspaces afterward.
copy('package-lock.json', 'package-lock.json');
const manifest = [...files].sort().map(file => ({ file, sha256: createHash('sha256').update(readFileSync(path.join(root, file))).digest('hex') }));
writeFileSync(path.join(destination, 'SOURCE_EXPORT.json'), JSON.stringify({ version: 1, files: manifest, credentialPatternScan: 'passed', historicalGitDataIncluded: false }, null, 2) + '\n');
console.log(JSON.stringify({ directory: destination, sourceFiles: files.size, credentialPatternScan: 'passed', next: 'Generate the public lockfile, run checks from the export, review it, then initialize a new repository.' }));
