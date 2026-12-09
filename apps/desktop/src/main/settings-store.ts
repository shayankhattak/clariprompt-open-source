/** Device preferences are shared; personal voice text is always account-scoped. */
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DEFAULT_HOTKEYS, isAutoSuggest, isOverlayStyle, isProDepth, isTier, mergeHotkeys, type AppSettings } from '@clariprompt/shared/types';
import { isCallLanguage, isTranslateLanguage, isUiLanguage } from '@clariprompt/shared/languages';

const DEFAULTS: AppSettings = {
  tier:'fast',proDepth:'thorough',answerStyle:'simple',voiceProfile:'',webSearch:true,overlay:true,overlayStyle:'camera',
  // Off for new installs: keeping notes out of screen shares is the user's choice, never the default (consent audit C1).
  cameraPos:null,hideFromShare:false,liveNotes:true,panelMode:false,
  language:'en',translateTo:'',writeIn:'',uiLanguage:'',prefetchAnswers:true,meetingDetect:true,
  autoSuggest:'turn',micDeviceId:'',hotkeys:{...DEFAULT_HOTKEYS},closeToTray:true,launchAtLogin:false,panelBounds:null,
  retentionDays:0,wipeOnSignOut:false,
};
/** Choices offered for keeping calls (days; 0 = forever). */
export const RETENTION_DAYS=[0,7,30,90,180,365] as const;
const finite=(v:unknown):v is number=>typeof v==='number' && Number.isFinite(v);
function read(file:string):Record<string,unknown> {
  if(!existsSync(file))return {};
  try{const value:unknown=JSON.parse(readFileSync(file,'utf8'));return value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {};}catch{return {};}
}
function write(file:string,value:unknown):void {
  mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  writeFileSync(tmp,JSON.stringify(value,null,2),{mode:0o600});
  renameSync(tmp,file);
}
function applyDevice(settings:AppSettings,patch:Record<string,unknown>):void {
  for(const key of ['webSearch','overlay','hideFromShare','liveNotes','panelMode','prefetchAnswers','meetingDetect','closeToTray','launchAtLogin','wipeOnSignOut'] as const)if(typeof patch[key]==='boolean')settings[key]=patch[key];
  if(isAutoSuggest(patch.autoSuggest))settings.autoSuggest=patch.autoSuggest;
  if(typeof patch.micDeviceId==='string' && patch.micDeviceId.length<=300)settings.micDeviceId=patch.micDeviceId;
  if((RETENTION_DAYS as readonly unknown[]).includes(patch.retentionDays))settings.retentionDays=patch.retentionDays as number;
  settings.hotkeys=mergeHotkeys(settings.hotkeys,patch.hotkeys);
  if(patch.panelBounds===null)settings.panelBounds=null;
  else if(patch.panelBounds && typeof patch.panelBounds==='object'){
    const b=patch.panelBounds as Record<string,unknown>;
    if(finite(b.x) && finite(b.y) && finite(b.width) && finite(b.height) && b.width>=200 && b.height>=150)settings.panelBounds={x:Math.round(b.x),y:Math.round(b.y),width:Math.round(b.width),height:Math.round(b.height)};
  }
  if(isCallLanguage(patch.language))settings.language=patch.language;
  if(patch.translateTo==='' || isTranslateLanguage(patch.translateTo))settings.translateTo=patch.translateTo;
  if(patch.writeIn==='' || isTranslateLanguage(patch.writeIn))settings.writeIn=patch.writeIn;
  if(patch.uiLanguage==='' || isUiLanguage(patch.uiLanguage))settings.uiLanguage=patch.uiLanguage;
  if(isTier(patch.tier))settings.tier=patch.tier;
  if(isProDepth(patch.proDepth))settings.proDepth=patch.proDepth;
  if(patch.answerStyle==='simple'||patch.answerStyle==='professional')settings.answerStyle=patch.answerStyle;
  if(isOverlayStyle(patch.overlayStyle))settings.overlayStyle=patch.overlayStyle;
  if(patch.cameraPos===null)settings.cameraPos=null;
  else if(patch.cameraPos && typeof patch.cameraPos==='object'){
    const pos=patch.cameraPos as Record<string,unknown>;
    if(typeof pos.x==='number' && typeof pos.y==='number' && Number.isFinite(pos.x) && Number.isFinite(pos.y))settings.cameraPos={x:Math.round(pos.x),y:Math.round(pos.y)};
  }
}
function deviceOnly(settings:AppSettings) {const {voiceProfile:_voice,...device}=settings;return device;}
const fresh=():AppSettings=>({...DEFAULTS,hotkeys:{...DEFAULTS.hotkeys}});

export function createSettingsStore(deviceDirectory:()=>string,accountDirectory:()=>string|null) {
  function device():AppSettings {
    const directory=deviceDirectory(),file=path.join(directory,'settings.json'),saved=read(file),settings=fresh();
    applyDevice(settings,saved);
    if(Object.hasOwn(saved,'voiceProfile')){
      // The shared file did not record its owner. Never assign it to whoever signs in next.
      if(typeof saved.voiceProfile==='string' && saved.voiceProfile){
        writeFileSync(path.join(directory,`legacy-voice-profile-${randomUUID()}.json`),JSON.stringify({voiceProfile:saved.voiceProfile},null,2),{flag:'wx',mode:0o600});
      }
      write(file,deviceOnly(settings));
    }
    return settings;
  }
  function get():AppSettings {
    const settings=device(),directory=accountDirectory();
    const personal=directory ? read(path.join(directory,'voice-settings.json')) : {};
    if(directory && typeof personal.voiceProfile==='string')settings.voiceProfile=personal.voiceProfile.slice(0,6000);
    return settings;
  }
  function set(patch:Partial<AppSettings>):AppSettings {
    const directory=accountDirectory();
    if(typeof patch.voiceProfile==='string' && !directory)throw new Error('Sign in before saving My voice.');
    const settings=device();applyDevice(settings,patch);
    write(path.join(deviceDirectory(),'settings.json'),deviceOnly(settings));
    if(typeof patch.voiceProfile==='string')write(path.join(directory!,'voice-settings.json'),{voiceProfile:patch.voiceProfile.slice(0,6000)});
    return get();
  }
  return {get,set};
}
