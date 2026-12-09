import { useEffect, useState } from 'react';
import type { ProviderModels, ProviderStatus } from '@clariprompt/shared/providers';
import { Alert } from './ui';
import { cleanError } from '../liveState';

export function ProvidersSection() {
  const api = window.clariprompt.providers;
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [anthropicKey, setAnthropicKey] = useState('');
  const [deepgramKey, setDeepgramKey] = useState('');
  const [models, setModels] = useState<ProviderModels | null>(null);
  const [available, setAvailable] = useState<string[]>([]);
  const [storage, setStorage] = useState<'encrypted' | 'session'>('session');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!api) return;
    let active = true;
    void api.status().then(value => {
      if (active) { setStatus(value); setModels(value.models); setStorage(value.encryptionAvailable ? value.storage : 'session'); }
    }, error => { if (active) setError(cleanError(error)); });
    return () => { active = false; };
  }, [api]);
  if (!api) return null;
  async function perform(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(''); setNotice('');
    try { await work(); } catch (error) { setError(cleanError(error)); } finally { setBusy(false); }
  }
  return <div className="stack" data-provider-settings>
    <div className="card">
      <h3>Your keys, your computer</h3>
      <p>ClariPrompt runs locally without an account or subscription. Anthropic provides AI answers and Deepgram transcribes audio using your own accounts. Those providers may charge you directly.</p>
      <p className="small muted">Profiles and history stay on this device. AI features send relevant text and any selected image to Anthropic. While listening, audio is sent to Deepgram.</p>
      {status?.mock && <Alert kind="warn">Development mock mode is active. Answers and transcripts are synthetic examples.</Alert>}
    </div>
    {error && <Alert>{error}</Alert>}
    {notice && <p role="status">{notice}</p>}
    {!status || !models ? <p role="status">Loading provider settings…</p> : <>
      <form className="card stack" onSubmit={event => {
        event.preventDefault();
        void perform(async () => {
          setStatus(await api.save({ ...(anthropicKey.trim() ? { anthropicKey: anthropicKey.trim() } : {}), ...(deepgramKey.trim() ? { deepgramKey: deepgramKey.trim() } : {}), models, storage }));
          setAnthropicKey(''); setDeepgramKey(''); setNotice('Provider settings saved.');
        });
      }}>
        <h3>Provider connections</h3>
        <label htmlFor="anthropic-api-key">Anthropic API key — {status.anthropic ? 'saved' : 'not configured'}</label>
        <input id="anthropic-api-key" type="password" autoComplete="off" spellCheck={false} maxLength={512} value={anthropicKey} onChange={event => setAnthropicKey(event.target.value)} placeholder={status.anthropic ? 'Enter a replacement key' : 'Paste your Anthropic key'} />
        <label htmlFor="deepgram-api-key">Deepgram API key — {status.deepgram ? 'saved' : 'not configured'}</label>
        <input id="deepgram-api-key" type="password" autoComplete="off" spellCheck={false} maxLength={512} value={deepgramKey} onChange={event => setDeepgramKey(event.target.value)} placeholder={status.deepgram ? 'Enter a replacement key' : 'Paste your Deepgram key'} />
        <label htmlFor="provider-key-storage">Store keys</label>
        <select id="provider-key-storage" value={storage} onChange={event => setStorage(event.target.value as 'encrypted' | 'session')}>
          <option value="session">For this app session only</option>
          {status.encryptionAvailable && <option value="encrypted">Encrypted on this device</option>}
        </select>
        <p className="small muted">Session-only keys disappear when the app quits. Keys are excluded from exports. Empty fields keep existing keys; Remove deletes them. Switching to session-only storage removes persisted keys.</p>
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Working…' : 'Save provider settings'}</button>
        {(['anthropic', 'deepgram'] as const).map(provider => <div key={provider} className="row wrap">
          <button type="button" className="btn" disabled={busy || !status[provider]} onClick={() => void perform(async () => {
            const result = await api.test(provider);
            if (provider === 'anthropic') setAvailable(result.models);
            setNotice(`${provider === 'anthropic' ? 'Anthropic' : 'Deepgram'} connection verified. No content was generated and no audio was sent.`);
          })}>Test {provider === 'anthropic' ? 'Anthropic' : 'Deepgram'}</button>
          <button type="button" className="btn btn-ghost" disabled={busy || !status[provider]} onClick={() => void perform(async () => {
            setStatus(await api.remove(provider));
            if (provider === 'anthropic') { setAnthropicKey(''); setAvailable([]); } else setDeepgramKey('');
            setNotice('Key removed. Active provider operations were cancelled.');
          })}>Remove {provider === 'anthropic' ? 'Anthropic' : 'Deepgram'} key</button>
        </div>)}
        <p className="small muted">Save before testing. Tests list account resources without generating answers or opening audio streams. A restricted Deepgram key may not permit listing projects.</p>
      </form>
      <div className="card stack">
        <h3>AI models</h3>
        <p className="small muted">Test Anthropic to list available models. Choose models supporting structured output and any images or search you use. Prices and capabilities vary by model.</p>
        <datalist id="available-ai-models">{available.map(id => <option key={id} value={id} />)}</datalist>
        {(['fast', 'live', 'deep'] as const).map(slot => <label key={slot}>{({ fast: 'Fast answers and short tasks', live: 'Pro live answers', deep: 'Pro summaries and preparation' })[slot]}
          <input list="available-ai-models" value={models[slot]} maxLength={120} autoComplete="off" onChange={event => setModels({ ...models, [slot]: event.target.value })} />
        </label>)}
        {!!available.length && <button className="btn" disabled={busy} onClick={() => setModels({ fast: available.find(id => id.includes('haiku')) ?? available[0], live: available.find(id => id.includes('sonnet')) ?? available[0], deep: available.find(id => id.includes('opus')) ?? available[0] })}>Use available Haiku, Sonnet and Opus models</button>}
        <button className="btn" disabled={busy} onClick={() => void perform(async () => { setStatus(await api.save({ models })); setNotice('Model choices saved.'); })}>Save model choices</button>
      </div>
    </>}
  </div>;
}

export function LocalProjectSection({ feedback = false }: { feedback?: boolean }) {
  return <div className="card stack">
    <h3>{feedback ? 'Contribute and report problems' : 'ClariPrompt — local and open source'}</h3>
    <p>{feedback ? 'Report bugs and suggest improvements on GitHub. Never post API keys, private transcripts or personal documents in a public issue.' : 'Your workspace stays on this computer. AI and transcription use your own provider accounts. No ClariPrompt server or subscription is required.'}</p>
    <button className="btn" onClick={() => void window.clariprompt.web.open(feedback ? 'report' : 'help')}>{feedback ? 'Open GitHub Issues' : 'Open documentation'}</button>
    {!feedback && <button className="btn" onClick={() => void window.clariprompt.web.open('privacy')}>Privacy and data handling</button>}
  </div>;
}
