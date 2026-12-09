import { ServiceError } from './http-error';

/** Decode at the route boundary, before a response can change local state. */
export function decodeResponse<T>(schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } }, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new ServiceError('ClariPrompt returned an invalid response. Your saved data has not been changed.', 502, 'invalid_response');
  return result.data;
}
