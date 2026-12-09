/** Validated feature dispatch with no network listener, accounts, database or credit ledger. */
import { z } from 'zod';
import { NotesBody, OrganizeBody, PracticeFeedbackBody, PracticeQuestionsBody, SuggestBody, SuggestWarmBody, SummaryBody, TranslateBody, type SuggestEvent } from '@clariprompt/shared/api';
import { WorkAssistInput } from '@clariprompt/shared/workspace';
import { FIRST_VOICE_QUESTION, VOICE_STYLE, VoiceSessionBody, VoiceStartBody, VoiceWorkBody } from '@clariprompt/shared/voice-style';
import { validatePdfBase64 } from '@clariprompt/shared/pdf';
import { callSummary, isAbort, liveNotes, organize, practiceFeedback, practiceQuestions, professionalWork, providerError, streamSuggest, translate, voiceStyleDraft, voiceStyleTurn, warmSuggest } from './features';
import type { AiProvider } from './provider';
import type { FeatureCall } from './call';
import type { Usage } from './usage';
import { HttpError } from './errors';

export interface LocalRequest { method?: 'GET' | 'POST' | 'DELETE'; body?: unknown; signal?: AbortSignal; timeoutMs?: number }
export interface LocalRuntimeOptions {
  provider(): AiProvider;
  signal?(): AbortSignal;
  onUsage?(usage: Usage): void;
}
export function createLocalRuntime(options: LocalRuntimeOptions) {
  let active = 0;
  const seen = new Map<string, number>();
  const voices = new Map<string, { started: number; ended: boolean }>();
  const parse = <T extends z.ZodType>(schema: T, body: unknown): z.infer<T> => {
    const result = schema.safeParse(body);
    if (!result.success) throw new HttpError(400, 'invalid_request', result.error.issues[0]?.message ?? 'Invalid request.');
    return result.data;
  };
  async function run<T>(body: { requestId: string }, init: LocalRequest, work: (ai: AiProvider, call: FeatureCall) => Promise<T>): Promise<T> {
    const now = Date.now();
    for (const [id, time] of seen) if (time < now - 600000) seen.delete(id);
    if (seen.has(body.requestId)) throw new HttpError(409, 'duplicate_request', 'This request was already sent.');
    if (active >= 4 || seen.size >= 2000) throw new HttpError(429, 'local_busy', 'Wait for the current request to finish.');
    const signal = AbortSignal.any([AbortSignal.timeout(Math.min(init.timeoutMs ?? 120000, 120000)), ...(init.signal ? [init.signal] : []), ...(options.signal ? [options.signal()] : [])]);
    signal.throwIfAborted();
    const ai = options.provider(); // Missing keys must not consume a request id.
    seen.set(body.requestId, now); active++;
    try { return await work(ai, { signal, add: async usage => { options.onUsage?.(usage); } }); }
    catch (error) { if (isAbort(error) || signal.aborted) throw error; throw providerError(error); }
    finally { active--; }
  }
  function voiceStatus(ref: string) {
    const state = voices.get(ref);
    if (!state) throw new HttpError(404, 'not_found', 'This local style conversation has ended. Start a new one.');
    return { sessionRef: ref, seconds: Math.min(VOICE_STYLE.maxSeconds, (Date.now() - state.started) / 1000), ended: state.ended || Date.now() - state.started >= VOICE_STYLE.maxSeconds * 1000, charged: 0, held: 0, maxCredits: 0 };
  }
  async function request(route: string, init: LocalRequest = {}): Promise<unknown> {
    if (init.method !== 'POST') throw new HttpError(404, 'local_only', 'This hosted service is unavailable in the local app.');
    const body = init.body;
    switch (route) {
      // Telemetry is deliberately discarded locally.
      case '/v1/stats/call': return undefined;
      case '/v1/suggest/warm': { const b = parse(SuggestWarmBody, body); return run(b, init, (ai, call) => warmSuggest(ai, b, b.webSearch, call)); }
      case '/v1/translate': { const b = parse(TranslateBody, body); return run(b, init, async (ai, call) => ({ translations: await translate(ai, b, call) })); }
      case '/v1/notes': { const b = parse(NotesBody, body); return run(b, init, async (ai, call) => ({ notes: await liveNotes(ai, b, call) })); }
      case '/v1/summary': { const b = parse(SummaryBody, body); return run(b, init, (ai, call) => callSummary(ai, b, call)); }
      case '/v1/organize': {
        const b = parse(OrganizeBody, body);
        for (const note of b.notes) if (note.kind === 'pdf') await validatePdfBase64(note.content);
        return run(b, init, (ai, call) => organize(ai, b, call));
      }
      case '/v1/practice/questions': { const b = parse(PracticeQuestionsBody, body); return run(b, init, async (ai, call) => ({ questions: await practiceQuestions(ai, b, call) })); }
      case '/v1/practice/feedback': { const b = parse(PracticeFeedbackBody, body); return run(b, init, async (ai, call) => ({ feedback: await practiceFeedback(ai, b, call) })); }
      case '/v1/workspace/assist': { const b = parse(WorkAssistInput, body); return run(b, init, (ai, call) => professionalWork(ai, b, call)); }
      case '/v1/voice-style/start': {
        const b = parse(VoiceStartBody, body); options.provider();
        const ref = 'voice:' + b.requestId;
        for (const [id, state] of voices) if (state.ended || Date.now() - state.started > VOICE_STYLE.maxSeconds * 1000) voices.delete(id);
        if (voices.size && !voices.has(ref)) throw new HttpError(409, 'voice_session_active', 'Finish the current style conversation first.');
        if (!voices.has(ref)) voices.set(ref, { started: Date.now(), ended: false });
        return { ...voiceStatus(ref), question: FIRST_VOICE_QUESTION };
      }
      case '/v1/voice-style/status': return voiceStatus(parse(VoiceSessionBody, body).sessionRef);
      case '/v1/voice-style/end': { const b = parse(VoiceSessionBody, body); voiceStatus(b.sessionRef); voices.get(b.sessionRef)!.ended = true; return voiceStatus(b.sessionRef); }
      case '/v1/voice-style/turn':
      case '/v1/voice-style/draft': {
        const b = parse(VoiceWorkBody, body);
        if (voiceStatus(b.sessionRef).ended) throw new HttpError(409, 'voice_session_ended', 'Start a new style conversation.');
        if (route.endsWith('/turn') && b.answers.length >= VOICE_STYLE.maxTurns) throw new HttpError(400, 'voice_turn_limit', 'You have enough questions. Finish your style draft.');
        return run(b, init, async (ai, call) => ({ ...await (route.endsWith('/turn') ? voiceStyleTurn(ai, b.answers, call) : voiceStyleDraft(ai, b.answers, call)), usage: voiceStatus(b.sessionRef) }));
      }
      default: throw new HttpError(404, 'local_only', 'This feature requires a user-operated server and is unavailable in the local app.');
    }
  }
  async function stream(route: string, body: unknown, send: (event: SuggestEvent) => void, signal: AbortSignal): Promise<void> {
    if (route !== '/v1/suggest') throw new HttpError(404, 'local_only', 'Unknown local stream.');
    const b = parse(SuggestBody, body);
    await run(b, { signal }, async (ai, call) => { send({ type: 'status', status: 'thinking' }); await streamSuggest(ai, b, b.webSearch, call, send); });
  }
  return { request, stream };
}
