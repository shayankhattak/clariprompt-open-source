import type { BrowserWindow } from 'electron';
import { writeFileSync } from 'node:fs';
import { exportBackup } from './data';
import { getSettings } from './settings';

/** Actual sandboxed renderer → preload → validated IPC → local providers and SQLite. */
export async function runLocalAcceptance(win: BrowserWindow): Promise<void> {
  if (win.webContents.isLoading()) await new Promise<void>(resolve => win.webContents.once('did-finish-load', () => resolve()));
  const result = await win.webContents.executeJavaScript(`(async () => {
    const api = window.clariprompt, checks = [];
    const check = (name, ok) => { if (!ok) throw Error(name); checks.push(name); };
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    check('local platform without payments', api.platform.local && !api.platform.payments);
    const account = await api.account.state(); check('no hosted sign-in required', account.signedIn && !account.updateRequired);
    await api.account.acknowledgeConsent(1);
    const providers = await api.providers.status(); check('explicit mocks active', providers.mock);
    await api.providers.save({ anthropicKey: 'fixture-anthropic-key-for-tests', deepgramKey: 'fixture-deepgram-key-for-tests', storage: 'session' });
    check('credentials never returned to renderer', !JSON.stringify(await api.providers.status()).includes('fixture-'));
    await wait(150);
    document.querySelector('[data-nav="settings"]').click(); await wait(150);
    document.querySelector('[data-section="account"]').click(); await wait(150);
    check('provider settings rendered', !!document.querySelector('[data-provider-settings]'));
    check('no credit purchase in sidebar', !document.querySelector('.sidebar-foot').innerText.match(/credits|top.up|subscription/i));
    const p = await api.profiles.create('interview', 'Local acceptance fixture');
    await api.profiles.update(p.id, { brain: 'I build accessible web applications and measure performance.' });
    await api.notes.add(p.id, 'A synthetic sample note for testing.');
    check('local profiles and notes', (await api.profiles.list()).some(x => x.id === p.id));
    const questions = await api.practice.questions({ profileId:p.id,tier:'fast',n:2,kind:'mixed',jobDescription:'' });
    check('practice uses local AI', questions.length > 0);
    const updates = [], errors = [], suggestions = [];
    const off = api.live.onUpdate(u => updates.push(u)), offError = api.live.onError(e => errors.push(e)), offSuggestion = api.live.onSuggestion(s => suggestions.push(s));
    await api.live.start(p.id, 'Synthetic local call');
    const pcm = new Int16Array(16000); for(let i=0;i<pcm.length;i++) pcm[i]=Math.round(Math.sin(i/8)*16000);
    for(let i=0;i<12;i++) { api.live.sendAudio('them', pcm.buffer); await wait(15); }
    await wait(150); await api.live.ask({ask:'Give me a brief introduction.'});
    for(let i=0;i<100&&!suggestions.some(s=>s.text);i++) await wait(20);
    check('transcript streamed through local speech', updates.some(u=>u.final&&u.text));
    check('answer streamed through local AI', suggestions.some(s=>s.text));
    const savedTo = await api.live.stop(); check('call saved locally', !!savedTo);
    const id = (await api.calls.list('')).find(call => call.profileId === p.id)?.id;
    check('call indexed in history', !!id);
    const summary = await api.live.summarize('fast'); check('summary generated locally', !!summary);
    const call = await api.calls.get(id); check('history survives call completion', call.transcript.length >= 2 && !!call.summary);
    check('no call errors', errors.length === 0);
    off();offError();offSuggestion();
    await api.providers.remove('anthropic'); await api.providers.remove('deepgram');
    check('keys can be removed', !(await api.providers.status()).anthropic && !(await api.providers.status()).deepgram);
    return { checks, callId:id };
  })()`);
  const serialized = JSON.stringify(exportBackup(getSettings()));
  if (serialized.includes('fixture-anthropic-key') || serialized.includes('fixture-deepgram-key')) throw Error('Credential entered data backup');
  const report = { ok: true, ...result, backupExcludesKeys: true };
  const file = process.argv.find(arg => arg.startsWith('--result-file='))?.slice('--result-file='.length);
  if (file) writeFileSync(file, JSON.stringify(report, null, 2));
  console.log('[local-acceptance]', JSON.stringify(report));
}
