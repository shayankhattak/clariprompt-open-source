import { app, safeStorage } from 'electron';
import WebSocket from 'ws';
import { AnthropicProvider, type AiProvider, type MessageParams } from '@clariprompt/ai/provider';
import { DevMockProvider } from '@clariprompt/ai/dev-mock';
import { createLocalRuntime } from '@clariprompt/ai/local-runtime';
import { LIVE_MODEL, TIER_MODEL } from '@clariprompt/ai/models';
import { HttpError } from '@clariprompt/ai/errors';
import { CALL_LANGUAGES } from '@clariprompt/shared/languages';
import { ProviderPatch } from '@clariprompt/shared/providers';
import { createProviderStore } from './provider-store';
import { secureIpc } from './security';
import { createMockSpeechSocket } from './mock-speech-socket';

let generation = new AbortController();
const sockets = new Set<WebSocket>();
const mock = !app.isPackaged && process.argv.includes('--mock-providers');
const encryptionAvailable = () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');
export const providerStore = createProviderStore({
  directory: () => app.getPath('userData'), available: encryptionAvailable,
  encrypt: value => safeStorage.encryptString(value).toString('base64'),
  decrypt: value => safeStorage.decryptString(Buffer.from(value, 'base64')),
  mock,
  onChange() { generation.abort(); generation = new AbortController(); for (const socket of sockets) socket.close(1000); },
});
function provider(): AiProvider {
  if (mock) return new DevMockProvider();
  const key = providerStore.get('anthropic');
  if (!key) throw new HttpError(400, 'provider_key_required', 'Add your Anthropic API key in Settings → AI providers.');
  const base = new AnthropicProvider(key), models = providerStore.status().models;
  const map = (params: MessageParams): MessageParams => {
    const selected = params.model === TIER_MODEL.fast ? models.fast : params.model === LIVE_MODEL.pro ? models.live : models.deep;
    if (selected === params.model) return params;
    // Thinking settings are model-specific. Let a user-selected model use its default.
    const { thinking: _thinking, ...rest } = params;
    return { ...rest, model: selected };
  };
  return {
    create: (params, signal) => base.create(map(params), signal),
    stream: (params, signal, hooks) => base.stream(map(params), signal, hooks),
    parse: (params, schema, signal) => base.parse(map(params), schema, signal),
  };
}
export const localRuntime = createLocalRuntime({ provider, signal: () => generation.signal });

/** Browser-shaped socket consumed by the shared transcript parser; key stays in this process. */
export function createProviderSocket(url: string): globalThis.WebSocket {
  const input = new URL(url);
  if (input.origin !== 'http://local.clariprompt.invalid' && input.origin !== 'ws://local.clariprompt.invalid') throw Error('Unknown local speech destination');
  if (input.pathname !== '/v1/speech/listen') throw Error('Unknown local speech operation');
  const key = providerStore.get('deepgram');
  if (!key && !mock) throw Error('Add your Deepgram API key in Settings → AI providers.');
  if (mock) return createMockSpeechSocket();
  if (sockets.size >= 4) throw Error('Finish another listening session before opening more audio streams.');
  const language = input.searchParams.get('language') ?? 'en';
  if (language !== 'multi' && !CALL_LANGUAGES.some(item => item.code === language)) throw Error('Unsupported speech language');
  const params = new URLSearchParams({ model: 'nova-3', language, encoding: 'linear16', sample_rate: '16000', channels: '1', interim_results: 'true', smart_format: 'true', punctuate: 'true', endpointing: '300', utterance_end_ms: '1000', vad_events: 'true', mip_opt_out: 'true' });
  if (input.searchParams.get('diarize') === 'true') params.set('diarize', 'true');
  const socket = new WebSocket('wss://api.deepgram.com/v1/listen?' + params, { headers: { authorization: 'Token ' + key }, handshakeTimeout: 10000, maxPayload: 512000 });
  sockets.add(socket);
  const facade = {
    binaryType: 'arraybuffer', onmessage: null as ((event: { data: string }) => void) | null,
    onclose: null as ((event: { code: number; reason: string }) => void) | null,
    onerror: null as (() => void) | null,
    get readyState() { return socket.readyState; },
    send(data: string | Uint8Array) { if (socket.readyState !== WebSocket.OPEN || socket.bufferedAmount > 320000) { socket.close(1011); return; } socket.send(data); },
    close() { if (socket.readyState === WebSocket.CONNECTING) socket.terminate(); else socket.close(); },
  };
  let failure = '';
  socket.on('open', () => facade.onmessage?.({ data: JSON.stringify({ type: 'ClariPrompt', event: 'ready' }) }));
  socket.on('message', (data, binary) => { const text = data.toString(); if (!binary && text.length < 512000) facade.onmessage?.({ data: text }); });
  socket.on('unexpected-response', (_request, response) => { failure = response.statusCode === 401 || response.statusCode === 403 ? 'Deepgram rejected your API key. Check it in Settings → AI providers.' : 'Deepgram could not start transcription. Check your provider account and balance.'; response.resume(); socket.terminate(); });
  socket.on('error', () => facade.onerror?.());
  socket.on('close', code => { sockets.delete(socket); facade.onclose?.({ code: failure ? 4001 : code, reason: failure }); });
  return facade as unknown as globalThis.WebSocket;
}

export function registerProvidersIpc(busy: () => boolean): void {
  secureIpc.handle('providers:status', () => providerStore.status());
  secureIpc.handle('providers:save', (_event, input: unknown) => {
    if (busy()) throw Error('Stop the call before changing provider settings.');
    return providerStore.save(ProviderPatch.parse(input));
  });
  secureIpc.handle('providers:remove', (_event, name: unknown) => {
    if (busy()) throw Error('Stop the call before removing a provider key.');
    if (name !== 'anthropic' && name !== 'deepgram') throw Error('Unknown provider');
    return providerStore.remove(name);
  });
  secureIpc.handle('providers:test', async (_event, name: unknown) => {
    if (name !== 'anthropic' && name !== 'deepgram') throw Error('Unknown provider');
    const key = providerStore.get(name);
    if (!key) throw Error('Save your key before testing the connection.');
    // These list operations do not generate content or send audio.
    const response = await fetch(name === 'anthropic' ? 'https://api.anthropic.com/v1/models?limit=100' : 'https://api.deepgram.com/v1/projects', {
      headers: name === 'anthropic' ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' } : { authorization: 'Token ' + key }, signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    if (!response.ok) throw Error(`The provider rejected the connection (${response.status}). Check your key and permissions.`);
    if (name === 'deepgram') return { models: [] };
    const body = await response.json() as { data?: { id?: unknown }[] };
    return { models: (body.data ?? []).flatMap(item => typeof item.id === 'string' && /^[a-zA-Z0-9._:-]{1,120}$/.test(item.id) ? [item.id] : []) };
  });
}
