import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createSettingsStore } from '../src/main/settings-store';

function fixture() {
  const root=mkdtempSync(path.join(os.tmpdir(),'clariprompt-settings-'));
  let account:string|null='a';
  const store=createSettingsStore(()=>root,()=>account?path.join(root,'accounts',account):null);
  return {root,store,select:(next:string|null)=>{account=next;},close:()=>{
    if(path.dirname(path.resolve(root))!==path.resolve(os.tmpdir()) || !path.basename(root).startsWith('clariprompt-settings-'))throw new Error('Unexpected test directory');
    rmSync(root,{recursive:true,force:true});
  }};
}
test('personal voice survives A -> signed out -> B -> A without crossing account stores',()=>{
  const f=fixture();
  try{
    f.store.set({voiceProfile:'Private A text',hideFromShare:false});
    f.select(null);assert.equal(f.store.get().voiceProfile,'');assert.throws(()=>f.store.set({voiceProfile:'guest text'}),/Sign in/);
    f.select('b');assert.equal(f.store.get().voiceProfile,'');assert.equal(f.store.get().hideFromShare,false);
    f.store.set({voiceProfile:'Private B text'});f.select('a');assert.equal(f.store.get().voiceProfile,'Private A text');
    f.select('b');assert.equal(f.store.get().voiceProfile,'Private B text');
    assert.equal(Object.hasOwn(JSON.parse(readFileSync(path.join(f.root,'settings.json'),'utf8')),'voiceProfile'),false);
    const reopened=createSettingsStore(()=>f.root,()=>path.join(f.root,'accounts','a'));
    assert.equal(reopened.get().voiceProfile,'Private A text');
  }finally{f.close();}
});
test('legacy shared voice is preserved once for recovery and never assigned to an account',()=>{
  const f=fixture();
  try{
    writeFileSync(path.join(f.root,'settings.json'),JSON.stringify({voiceProfile:'Unattributed legacy text',tier:'pro',overlay:false}));
    assert.equal(f.store.get().voiceProfile,'');assert.equal(f.store.get().tier,'pro');assert.equal(f.store.get().overlay,false);
    f.select('b');assert.equal(f.store.get().voiceProfile,'');
    const copies=readdirSync(f.root).filter(n=>n.startsWith('legacy-voice-profile-'));
    assert.equal(copies.length,1);assert.equal(JSON.parse(readFileSync(path.join(f.root,copies[0]),'utf8')).voiceProfile,'Unattributed legacy text');
    assert.equal(Object.hasOwn(JSON.parse(readFileSync(path.join(f.root,'settings.json'),'utf8')),'voiceProfile'),false);
  }finally{f.close();}
});
test('account text takes precedence over quarantined legacy text and can be cleared independently',()=>{
  const f=fixture();
  try{
    mkdirSync(path.join(f.root,'accounts','a'),{recursive:true});
    writeFileSync(path.join(f.root,'accounts','a','voice-settings.json'),JSON.stringify({voiceProfile:'Account A'}));
    writeFileSync(path.join(f.root,'settings.json'),JSON.stringify({voiceProfile:'Unknown owner'}));
    assert.equal(f.store.get().voiceProfile,'Account A');f.store.set({voiceProfile:''});assert.equal(f.store.get().voiceProfile,'');
    f.select('b');f.store.set({voiceProfile:'Account B'});f.select('a');assert.equal(f.store.get().voiceProfile,'');
  }finally{f.close();}
});
test('invalid persisted settings cannot supply personal text or override device types',()=>{
  const f=fixture();
  try{
    writeFileSync(path.join(f.root,'settings.json'),JSON.stringify({tier:'invalid',webSearch:'true',cameraPos:{x:2.5,y:4.5}}));
    assert.equal(f.store.get().tier,'fast');assert.equal(f.store.get().webSearch,true);assert.deepEqual(f.store.get().cameraPos,{x:3,y:5});
    f.store.set({voiceProfile:'x'.repeat(7000)});assert.equal(f.store.get().voiceProfile.length,6000);
  }finally{f.close();}
});
test('new call settings are validated: shortcuts, auto answers, retention and the side panel position',()=>{
  const f=fixture();
  try{
    const d=f.store.get();
    assert.equal(d.panelMode,false,'speaker separation costs extra: off unless chosen');
    assert.equal(d.autoSuggest,'turn');assert.equal(d.closeToTray,true);assert.equal(d.retentionDays,0);
    f.store.set({hotkeys:{...d.hotkeys,toggle:'Alt+Shift+F9',suggest:'not a key',overlay:''}});
    let s=f.store.get();
    assert.equal(s.hotkeys.toggle,'Alt+Shift+F9');assert.equal(s.hotkeys.suggest,d.hotkeys.suggest,'invalid shortcut ignored');assert.equal(s.hotkeys.overlay,'','turned off');
    f.store.set({hotkeys:{...s.hotkeys,screen:'Alt+Shift+F9'}});
    s=f.store.get();
    assert.equal(s.hotkeys.toggle,'Alt+Shift+F9');assert.equal(s.hotkeys.screen,d.hotkeys.screen,'one shortcut cannot do two things');
    f.store.set({autoSuggest:'questions',retentionDays:30});assert.equal(f.store.get().autoSuggest,'questions');assert.equal(f.store.get().retentionDays,30);
    f.store.set({autoSuggest:'sometimes' as never,retentionDays:12});assert.equal(f.store.get().autoSuggest,'questions');assert.equal(f.store.get().retentionDays,30);
    f.store.set({panelBounds:{x:10.4,y:20,width:400,height:300}});assert.deepEqual(f.store.get().panelBounds,{x:10,y:20,width:400,height:300});
    f.store.set({panelBounds:{x:1,y:1,width:20,height:20}});assert.deepEqual(f.store.get().panelBounds,{x:10,y:20,width:400,height:300},'too small is ignored');
    f.store.set({micDeviceId:'abc123'});assert.equal(f.store.get().micDeviceId,'abc123');
  }finally{f.close();}
});
