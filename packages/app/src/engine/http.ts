/**
 * HTTP to the ClariPrompt API: JSON requests and server-sent event streams. Error messages come from the
 * server and are already written for customers.
 *
 * The host says how it is signed in (configureService): the desktop app sends its stored token, the browser
 * app relies on the website's HttpOnly cookie.
 */
import { ServiceError } from './http-error';
import { SseParser } from './sse';
import { fetchWithDeadline, RequestTimeout } from '@clariprompt/shared/http-request';

export { ServiceError };

export interface ServiceConfig {
  /** Desktop local runtime: never falls back to an HTTP server. */
  localRequest?(route: string, init: Init): Promise<unknown>;
  localStream?(route: string, body: unknown, onEvent: (event: unknown) => void, signal: AbortSignal): Promise<void>;
  createSocket?(url: string, protocols?: string[]): WebSocket;
  /** Local desktop route identifier, or an explicitly configured user-operated service. */
  apiBase: string;
  /** This app's version, checked by the service against its minimum. */
  version: string;
  /** Headers that prove who is signed in (desktop: Bearer token). Throws when signed out. Browser app: {}. */
  authHeaders(): Record<string, string>;
  /** Headers on every request (browser app: the marker the API requires from the website). */
  baseHeaders?: Record<string, string>;
  /** Pins browser content to the account that supplied it, including socket reconnects. */
  accountId?(): string;
  sessionSignal?(): AbortSignal;
  onAccountChanged?(): void;
  /** Browser app: 'include', so the session cookie travels. */
  credentials?: RequestCredentials;
  /** The service said the session is no longer valid. */
  onUnauthorized(): void;
  /** WebSocket subprotocols carrying the session (desktop). Browser app: undefined, the cookie is used. */
  socketProtocols(): string[] | undefined;
}

let config: ServiceConfig | null = null;

export function configureService(c: ServiceConfig): void {
  config = c;
}

export function service(): ServiceConfig {
  if (!config) throw new Error('The ClariPrompt service is not configured.');
  return config;
}

const OFFLINE = "Can't reach ClariPrompt. Check your internet connection and try again.";

interface Init {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
}

async function send(route: string, init: Init, accept: string): Promise<Response> {
  const cfg = service();
  const headers: Record<string, string> = {
    ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
    accept,
    'x-clariprompt-version': cfg.version,
    ...cfg.baseHeaders,
  };
  if (init.auth) Object.assign(headers, cfg.authHeaders());
  if (init.auth && cfg.accountId) {
    const accountId = cfg.accountId();
    if (accountId) headers['x-clariprompt-account'] = accountId;
  }
  let res: Response;
  try {
    res = await fetchWithDeadline(`${cfg.apiBase}${route}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.any([...(init.signal ? [init.signal] : []), ...(cfg.sessionSignal ? [cfg.sessionSignal()] : [])]),
      ...(cfg.credentials ? { credentials: cfg.credentials } : {}),
    }, init.timeoutMs ?? 15_000);
  } catch (e) {
    if (init.signal?.aborted) throw e; // cancelled by us: let the caller see the abort
    if (e instanceof RequestTimeout) throw new ServiceError('The request timed out. Check its status before trying again.', 408, 'request_timeout');
    throw new ServiceError(OFFLINE);
  }
  if (res.status === 401 && init.auth) {
    cfg.onUnauthorized();
    throw new ServiceError('Your session ended. Please sign in again.', 401, 'unauthorized');
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    if (body?.error?.code === 'account_changed') cfg.onAccountChanged?.();
    throw new ServiceError(body?.error?.message ?? `ClariPrompt couldn't do that (error ${res.status}).`, res.status, body?.error?.code);
  }
  return res;
}

export async function request<T>(route: string, init: Init = {}): Promise<T> {
  const local = service().localRequest;
  if (local) return await local(route, init) as T;
  const res = await send(route, init, 'application/json');
  try { return (res.status === 204 ? undefined : await res.json()) as T; }
  catch (error) {
    if (init.signal?.aborted) throw error;
    if (error instanceof Error && error.name === 'TimeoutError') throw new ServiceError('The request timed out. Check its status before trying again.', 408, 'request_timeout');
    throw new ServiceError('ClariPrompt returned an unreadable response. Check its status before trying again.', 502, 'invalid_response');
  }
}

/** POSTs and reads a text/event-stream, calling onEvent for each `data:` message. */
export async function streamEvents<E>(route: string, body: unknown, onEvent: (e: E) => void, signal: AbortSignal,
  protocol: { decode(value: unknown): E; isTerminal(event: E): boolean }): Promise<void> {
  const local = service().localStream;
  if (local) {
    let terminal = false;
    await local(route, body, value => {
      if (terminal) return;
      const event = protocol.decode(value); onEvent(event); terminal = protocol.isTerminal(event);
    }, signal);
    if (!terminal) throw new ServiceError('The answer was interrupted. Review the partial text before trying again.', 502, 'stream_interrupted');
    return;
  }
  const res = await send(route, { method: 'POST', body, auth: true, signal, timeoutMs: 120_000 }, 'text/event-stream');
  if (!res.body) throw new ServiceError(OFFLINE);
  let terminal = false;
  const parser = new SseParser<unknown>(value => {
    if (terminal) return;
    const event = protocol.decode(value);
    onEvent(event);
    terminal = protocol.isTerminal(event);
  }, () => { throw new ServiceError('ClariPrompt returned an unreadable answer. Review the partial text before trying again.', 502, 'invalid_response'); });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (!terminal) {
      const { done, value } = await reader.read();
      if (done) break;
      parser.feed(decoder.decode(value, { stream: true }));
    }
    if (!terminal) throw new ServiceError('The answer was interrupted. Review the partial text before trying again.', 502, 'stream_interrupted');
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
