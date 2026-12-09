/** Credential vault independent of Electron, so persistence and key deletion can be tested. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ProviderModels, ProviderPatch, type ProviderStatus } from '@clariprompt/shared/providers';

const defaults = { fast: 'claude-haiku-5-5', live: 'claude-sonnet-5-5', deep: 'claude-opus-5-5' };
const Envelope = z.object({ version: z.literal(1), storage: z.enum(['encrypted', 'session']), models: ProviderModels, anthropic: z.string().max(8192).optional(), deepgram: z.string().max(8192).optional() }).strict();
type Provider = 'anthropic' | 'deepgram';
export interface VaultOptions {
  directory(): string;
  available(): boolean;
  encrypt(value: string): string;
  decrypt(value: string): string;
  mock?: boolean;
  onChange?(): void;
}
export function createProviderStore(options: VaultOptions) {
  let sessionKeys: Partial<Record<Provider, string>> = {};
  const file = () => path.join(options.directory(), 'providers.v1.json');
  function load(): z.infer<typeof Envelope> {
    if (!existsSync(file())) return { version: 1, storage: options.available() ? 'encrypted' : 'session', models: { ...defaults } };
    // Fail visibly on corruption. Never silently overwrite an existing credential file.
    try { return Envelope.parse(JSON.parse(readFileSync(file(), 'utf8'))); }
    catch { throw Error('Provider settings could not be read. Keep a copy of providers.v1.json before repairing it.'); }
  }
  function get(provider: Provider): string | undefined {
    if (sessionKeys[provider]) return sessionKeys[provider];
    const data = load(), ciphertext = data[provider];
    if (!ciphertext || data.storage === 'session') return undefined;
    if (!options.available()) throw Error('Secure credential storage is unavailable. Use session-only keys in Settings.');
    try { return options.decrypt(ciphertext); }
    catch { throw Error('The saved provider key could not be unlocked. Re-enter it in Settings.'); }
  }
  function status(): ProviderStatus {
    const data = load();
    return { anthropic: !!sessionKeys.anthropic || !!data.anthropic, deepgram: !!sessionKeys.deepgram || !!data.deepgram,
      encryptionAvailable: options.available(), storage: data.storage, models: { ...data.models }, mock: options.mock === true };
  }
  function persist(data: z.infer<typeof Envelope>) {
    mkdirSync(options.directory(), { recursive: true });
    const temp = file() + '.tmp';
    writeFileSync(temp, JSON.stringify(data), { mode: 0o600 });
    renameSync(temp, file());
  }
  function save(input: unknown): ProviderStatus {
    const patch = ProviderPatch.parse(input), previous = load();
    const storage = patch.storage ?? previous.storage;
    if (storage === 'encrypted' && !options.available()) throw Error('Secure storage is unavailable. Choose session-only keys.');
    const existing = (provider: Provider) => storage === 'session' && !options.available() && previous.storage === 'encrypted' ? undefined : get(provider);
    const keys = { anthropic: patch.anthropicKey ?? existing('anthropic'), deepgram: patch.deepgramKey ?? existing('deepgram') };
    const data: z.infer<typeof Envelope> = { version: 1, storage, models: patch.models ?? previous.models };
    if (storage === 'encrypted') {
      for (const provider of ['anthropic', 'deepgram'] as const) if (keys[provider]) data[provider] = options.encrypt(keys[provider]);
    }
    persist(data);
    sessionKeys = storage === 'session' ? keys : {};
    options.onChange?.(); return status();
  }
  function remove(provider: Provider): ProviderStatus {
    const data = load(); delete data[provider];
    persist(data); delete sessionKeys[provider]; options.onChange?.(); return status();
  }
  return { get, status, save, remove };
}
