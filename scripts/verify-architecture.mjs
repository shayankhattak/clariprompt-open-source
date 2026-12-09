import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { builtinModules } from 'node:module';

const root = process.cwd();
const workspaces = ['packages/shared', 'packages/ai', 'packages/app', 'apps/api', 'apps/control', 'apps/desktop', 'apps/web'].filter(workspace => fs.existsSync(path.join(workspace, 'package.json')));
const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
const owner = file => workspaces.find(workspace => file.startsWith(workspace + '/'));
const allowed = {
  'packages/shared': [], 'packages/ai': ['packages/shared'], 'packages/app': ['packages/shared'], 'apps/api': ['packages/shared', 'packages/ai'],
  'apps/control': ['packages/shared', 'apps/api'], 'apps/desktop': ['packages/shared', 'packages/app', 'packages/ai'], 'apps/web': ['packages/shared', 'packages/app'],
};
const managementExports = new Set(['@clariprompt/api/server-db', '@clariprompt/api/management', '@clariprompt/api/client-ip']);
const errors = [], graph = new Map();
const options = { moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext };
for (const workspace of workspaces) {
  const pkg = JSON.parse(fs.readFileSync(path.join(workspace, 'package.json')));
  const declared = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]);
  for (const file of walk(path.join(workspace, 'src')).filter(file => /\.tsx?$/.test(file))) {
    const from = file.replaceAll('\\', '/');
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const edges = [];
    function visit(node) {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        const spec = node.moduleSpecifier.text;
        const at = `${from}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
        if (!spec.startsWith('.') && !spec.startsWith('node:') && !builtinModules.includes(spec)) {
          const packageName = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
          if (!declared.has(packageName)) errors.push(`${at}: undeclared dependency ${packageName}`);
        }
        const resolved = ts.resolveModuleName(spec, path.resolve(file), options, ts.sys).resolvedModule?.resolvedFileName;
        if (resolved) {
          const to = path.relative(root, resolved).replaceAll('\\', '/'), target = owner(to);
          if (target && target !== workspace) {
            if (!allowed[workspace].includes(target)) errors.push(`${at}: unsupported dependency on ${target}`);
            if (spec.startsWith('.')) errors.push(`${at}: cross-workspace relative import ${spec}`);
            if (target === 'apps/api' && !managementExports.has(spec)) errors.push(`${at}: unsupported backend export ${spec}`);
          }
          const clause = ts.isImportDeclaration(node) ? node.importClause : undefined;
          const namedOnlyTypes = clause && !clause.name && clause.namedBindings && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every(element => element.isTypeOnly);
          const typeOnly = node.isTypeOnly || clause?.isTypeOnly || namedOnlyTypes;
          if (target && !typeOnly) edges.push(to);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source); graph.set(from, edges);
  }
}
const visiting = new Set(), visited = new Set();
function visit(file, trail) {
  if (visiting.has(file)) { errors.push('Runtime import cycle: ' + [...trail, file].join(' -> ')); return; }
  if (visited.has(file)) return;
  visiting.add(file);
  for (const next of graph.get(file) ?? []) visit(next, [...trail, file]);
  visiting.delete(file); visited.add(file);
}
for (const file of graph.keys()) visit(file, []);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
else console.log(`Architecture verified: ${graph.size} source files; declared workspace boundaries; no runtime static-import cycles.`);
