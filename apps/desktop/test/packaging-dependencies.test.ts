/** Exercise the real packaging-library APIs affected by security overrides, without native tools. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

const require=createRequire(import.meta.url);
test('installer file rules keep compiled code/assets and exclude source maps after the matcher update',()=>{
  const config=require('../electron-builder.config.cjs');
  const {FileMatcher}=require('app-builder-lib/out/fileMatcher.js');
  const from=path.resolve('release','app'),matcher=new FileMatcher(from,path.resolve('release','out'),(v:string)=>v,config.files);
  const filter=matcher.createFilter(),file={isDirectory:()=>false};
  for(const name of ['package.json','dist/main.js','dist/preload.js','dist/renderer/renderer.js','assets/icon.ico'])assert.equal(filter(path.join(from,name),file),true,name);
  for(const name of ['dist/main.js.map','dist/renderer/renderer.js.map','private.env','src/main.ts'])assert.equal(filter(path.join(from,name),file),false,name);
  assert.equal(config.npmRebuild,false);
});
test('rebuild dependency exposes the runner API and glob APIs used by the current builder',async()=>{
  const rebuildRequire=createRequire(require.resolve('@electron/rebuild'));
  const gypRequire=createRequire(rebuildRequire.resolve('node-gyp/package.json'));
  const gyp=rebuildRequire('node-gyp')();
  gyp.parseArgv(['node','node-gyp','rebuild']);
  assert.equal(gyp.todo[0].name,'rebuild');assert.equal(typeof gyp.commands.configure,'function');assert.equal(typeof gyp.commands.build,'function');
  const {glob}=gypRequire('glob');
  const files=await glob('src/main/{settings,settings-store}.ts',{cwd:process.cwd()});
  assert.deepEqual(files.map((file:string)=>file.replaceAll('\\','/')).sort(),['src/main/settings-store.ts','src/main/settings.ts']);
  const cacheRequire=createRequire(require.resolve('cacache/package.json'));
  assert.equal(typeof cacheRequire('glob').glob,'function');
  assert.equal(rebuildRequire('node-gyp/package.json').version,'11.1.0');
});
