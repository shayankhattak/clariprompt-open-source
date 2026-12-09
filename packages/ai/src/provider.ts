/**
 * The model provider behind ClariPrompt's AI features. Routes call this interface, never the SDK directly,
 * so tests use a scripted fake and a failover provider (e.g. Bedrock) can be added behind the same calls.
 *
 * Every call reports usage, including when it is aborted part-way (client disconnected): `AbortedWithUsage`
 * carries what was used so far, so partial work is still charged.
 */
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import type { Usage } from './usage';

export type MessageParams = Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, 'stream'>;
export type Message = Anthropic.Beta.BetaMessage;

export interface StreamHooks {
  onText(delta: string): void;
  /** A server tool (web search) started. Text before it is preamble, not the answer. */
  onServerToolStart?(): void;
}

export interface AiProvider {
  countInput?(params: MessageParams, signal: AbortSignal): Promise<number>;
  create(params: MessageParams, signal: AbortSignal): Promise<Message>;
  stream(params: MessageParams, signal: AbortSignal, hooks: StreamHooks): Promise<Message>;
  /** Structured output validated against `schema`. parsed = null when the model returned nothing usable. */
  parse<T extends z.ZodType>(params: MessageParams, schema: T, signal: AbortSignal): Promise<{ message: Message; parsed: z.infer<T> | null }>;
}

export class AbortedWithUsage extends Error {
  constructor(readonly usage: Usage) {
    super('aborted');
    this.name = 'AbortError';
  }
}

export class FailedWithUsage extends Error {
  constructor(readonly usage: Usage, readonly original: unknown) {
    super('Provider interrupted after reporting usage', { cause: original });
  }
}

/** Provider usage → our Usage (priced by the rate card). */
export function usageOf(model: string, u: Partial<Anthropic.Beta.BetaUsage> | null | undefined): Usage {
  const write5m = u?.cache_creation?.ephemeral_5m_input_tokens;
  const write1h = u?.cache_creation?.ephemeral_1h_input_tokens;
  const writeTotal = u?.cache_creation_input_tokens ?? 0;
  return {
    provider: 'anthropic',
    model,
    inputTokens: u?.input_tokens ?? 0,
    outputTokens: u?.output_tokens ?? 0,
    cacheReadTokens: u?.cache_read_input_tokens ?? 0,
    // Without a breakdown, price all cache writes at the (higher) 1-hour rate.
    cacheWriteTokens: write1h ?? (write5m === undefined ? writeTotal : 0),
    cacheWrite5mTokens: write5m ?? 0,
    webSearches: u?.server_tool_use?.web_search_requests ?? 0,
  };
}

/** Adds usages of several calls made for one request (pause_turn continuations, two-pass search). */
export function addUsage(a: Usage | null, b: Usage): Usage {
  if (!a) return b;
  const n = (k: keyof Usage) => ((a[k] as number | undefined) ?? 0) + ((b[k] as number | undefined) ?? 0);
  return {
    ...a,
    parts: [...(a.parts ?? [a]), ...(b.parts ?? [b])],
    inputTokens: n('inputTokens'),
    outputTokens: n('outputTokens'),
    cacheReadTokens: n('cacheReadTokens'),
    cacheWriteTokens: n('cacheWriteTokens'),
    cacheWrite5mTokens: n('cacheWrite5mTokens'),
    webSearches: n('webSearches'),
  };
}

const isAbort = (e: unknown) => e instanceof Anthropic.APIUserAbortError || (e instanceof Error && e.name === 'AbortError');

export class AnthropicProvider implements AiProvider {
  private readonly client: Anthropic;

  constructor(apiKey: string, send: typeof fetch = fetch) {
    // Retrying a billable attempt without an operation-level usage record can hide provider costs.
    this.client = new Anthropic({
      apiKey,
      baseURL: 'https://api.anthropic.com',
      maxRetries: 0,
      timeout: 120_000,
      fetch: (input, init) => send(input, { ...init, redirect: 'error' }),
    });
  }

  async countInput(params: MessageParams, signal: AbortSignal): Promise<number> {
    const count = await this.client.beta.messages.countTokens({
      model: params.model, messages: params.messages, system: params.system, tools: params.tools,
      thinking: params.thinking, output_config: params.output_config,
    }, { signal });
    return count.input_tokens;
  }

  async create(params: MessageParams, signal: AbortSignal): Promise<Message> {
    // Cache pre-warming rejects stream:true with a zero-token output budget.
    if (params.max_tokens === 0) return this.client.beta.messages.create({ ...params, stream: false }, { signal });
    return this.stream(params, signal, { onText() {} });
  }

  async stream(params: MessageParams, signal: AbortSignal, hooks: StreamHooks): Promise<Message> {
    const stream = this.client.beta.messages.stream(params, { signal });
    // Usage seen so far, for charging an aborted stream.
    let partial: Partial<Anthropic.Beta.BetaUsage> = {};
    let textChars = 0;
    stream.on('streamEvent', (ev) => {
      if (ev.type === 'message_start') partial = { ...ev.message.usage };
      else if (ev.type === 'message_delta') partial = { ...partial, ...(stripNulls(ev.usage) as Partial<Anthropic.Beta.BetaUsage>) };
      else if (ev.type === 'content_block_start' && ev.content_block.type === 'server_tool_use') hooks.onServerToolStart?.();
    });
    stream.on('text', (delta) => {
      textChars += delta.length;
      hooks.onText(delta);
    });
    try {
      return await stream.finalMessage();
    } catch (e) {
      if (!Object.keys(partial).length && !textChars) throw e;
      const u = usageOf(String(params.model), partial);
      // Output tokens arrive only at the end; estimate from text streamed so far (~4 characters per token).
      u.outputTokens = Math.max(u.outputTokens ?? 0, Math.ceil(textChars / 4));
      if (isAbort(e)) throw new AbortedWithUsage(u);
      throw new FailedWithUsage(u, e);
    }
  }

  async parse<T extends z.ZodType>(params: MessageParams, schema: T, signal: AbortSignal) {
    const res = await this.stream(
      { ...params, output_config: { ...params.output_config, format: betaZodOutputFormat(schema as never) } }, signal, { onText() {} });
    // Schema failure must still return the billable message to the caller for accounting.
    let parsed: z.infer<T> | null = null;
    try {
      const text = res.content.flatMap(b => b.type === 'text' ? [b.text] : []).join('');
      const result = schema.safeParse(JSON.parse(text));
      if (result.success) parsed = result.data;
    } catch { /* no usable structured output */ }
    return { message: res, parsed };
  }
}

function stripNulls<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null)) as Partial<T>;
}
