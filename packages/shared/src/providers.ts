import { z } from 'zod';

const model = z.string().trim().min(1).max(120).regex(/^[a-zA-Z0-9._:-]+$/);
const key = z.string().trim().min(20).max(512).regex(/^[\x21-\x7e]+$/);
export const ProviderModels = z.object({ fast: model, live: model, deep: model }).strict();
export const ProviderPatch = z.object({
  anthropicKey: key.optional(),
  deepgramKey: key.optional(),
  models: ProviderModels.optional(),
  storage: z.enum(['encrypted', 'session']).optional(),
}).strict();
export type ProviderPatch = z.infer<typeof ProviderPatch>;
export type ProviderModels = z.infer<typeof ProviderModels>;
export interface ProviderStatus {
  anthropic: boolean;
  deepgram: boolean;
  encryptionAvailable: boolean;
  storage: 'encrypted' | 'session';
  models: ProviderModels;
  mock: boolean;
}
export interface ProvidersApi {
  status(): Promise<ProviderStatus>;
  save(patch: ProviderPatch): Promise<ProviderStatus>;
  remove(provider: 'anthropic' | 'deepgram'): Promise<ProviderStatus>;
  /** Lists models without generating content or opening an audio stream. */
  test(provider: 'anthropic' | 'deepgram'): Promise<{ models: string[] }>;
}
