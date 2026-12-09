/**
 * Development-only stand-in for the model provider (AI_PROVIDER=mock): canned answers, no network, no cost.
 * Lets the desktop app be exercised end to end against a local API. Refused in production by config.
 */
import type { z } from 'zod';
import type { AiProvider, Message, MessageParams, StreamHooks } from './provider';

const usage = (output: number) => ({ input_tokens: 1200, output_tokens: output, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 });

function message(params: MessageParams, text: string): Message {
  return {
    id: 'msg_dev',
    type: 'message',
    role: 'assistant',
    model: String(params.model),
    content: text ? [{ type: 'text', text, citations: null }] : [],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: usage(Math.ceil(text.length / 4)),
  } as unknown as Message;
}

const ANSWER =
  'SAY: In my last role I led the checkout migration, and it cut page load time by about 80 percent.\nPOINTS:\n- Planned it in small steps\n- Measured before and after\nCUES: checkout migration · small steps · 80% faster\nNEXT: How did you measure it? | What was hardest?';

/** Builds a value that satisfies a zod schema with placeholder content (enough for UI testing). */
function sample(schema: z.ZodType): unknown {
  const def = (schema as unknown as { def: { type: string; shape?: Record<string, z.ZodType>; element?: z.ZodType; innerType?: z.ZodType; entries?: Record<string, string> } }).def;
  switch (def.type) {
    case 'optional':
      return sample(def.innerType!);
    case 'object':
      return Object.fromEntries(Object.entries(def.shape ?? {}).map(([k, v]) => [k, sample(v)]));
    case 'array':
      return [sample(def.element!), sample(def.element!)];
    case 'enum':
      return Object.values(def.entries ?? {})[0];
    case 'number':
      return 1;
    case 'boolean':
      return true;
    default:
      return 'Sample text from the development mock.';
  }
}

export class DevMockProvider implements AiProvider {
  async create(params: MessageParams): Promise<Message> {
    if (params.max_tokens === 0) return message(params, '');
    const sys = JSON.stringify(params.system);
    if (sys.includes('speaking-style interview')) return message(params, 'How would you politely ask a colleague to explain a confusing request?');
    if (!sys.includes('SCORE:')) {
      return message(params, 'Tell me about a project you are proud of.\nHow do you handle a missed deadline?\nWhy do you want this role?');
    }
    return message(params, 'SCORE: 7/10\nGOOD:\n- Clear and specific\nIMPROVE:\n- Add the result in numbers\nBETTER ANSWER: I led the checkout migration and cut load time by 80 percent.');
  }

  async stream(params: MessageParams, signal: AbortSignal, hooks: StreamHooks): Promise<Message> {
    let sent = '';
    for (const word of ANSWER.split(/(?<= )/)) {
      if (signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      await new Promise((r) => setTimeout(r, 15));
      sent += word;
      hooks.onText(word);
    }
    return message(params, sent);
  }

  async parse<T extends z.ZodType>(params: MessageParams, schema: T) {
    if (JSON.stringify(params.system).includes("professional work assistant")) {
      const raw = params.messages[0]?.content, input = JSON.parse(typeof raw === 'string' ? raw : '{}');
      const source = input.sources?.[0];
      const parsed = schema.parse({ title: 'Development work draft', text: 'Review the supplied scope, confirm outstanding questions, and agree the next step. This is a development mock.', citations: source ? [{ sourceId: source.id, quote: source.content.slice(0, 120) }] : [], commitments: [] }) as z.infer<T>;
      return { message: message(params, JSON.stringify(parsed)), parsed };
    }
    if (JSON.stringify(params.system).includes('You translate live call transcript lines')) {
      // Echo each line back marked as translated, so the live translation UI can be exercised for free.
      const content = params.messages[0]?.content;
      const lines = JSON.parse(typeof content === 'string' ? content : '[]') as { id: string; text: string }[];
      const parsed = schema.parse({ translations: lines.map((l) => ({ id: l.id, text: `(translated) ${l.text}` })) }) as z.infer<T>;
      return { message: message(params, JSON.stringify(parsed)), parsed };
    }
    const parsed = schema.parse(sample(schema)) as z.infer<T>;
    return { message: message(params, JSON.stringify(parsed)), parsed };
  }
}
