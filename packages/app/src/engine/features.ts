/**
 * Calls to ClariPrompt's AI features. The app sends structured inputs; prompts and models live on the server.
 * Each explicit action gets a requestId. Rejected organization inputs never start a paid request.
 */
import type {
  CallStatsBody,
  NotesBody,
  OrganizeBody,
  PracticeFeedbackBody,
  PracticeQuestionsBody,
  SuggestBody,
  SuggestEvent,
  SuggestWarmBody,
  SummaryBody,
  TranslateBody,
} from '@clariprompt/shared/api';
import { CallSummarySchema, NotesResponse, OrganizeResponse, PracticeFeedbackResponse, PracticeQuestionsResponse, SuggestEventSchema, TranslateResponse } from '@clariprompt/shared/api';
import { decodeResponse } from './response';
import { request, streamEvents } from './http';
import { assertOrganizationFits } from '@clariprompt/shared/organization-input';
import { validatePdfBase64 } from '@clariprompt/shared/pdf';
import { OrganizeBody as OrganizeBodySchema } from '@clariprompt/shared/api';

type NoId<T> = Omit<T, 'requestId'>;
const post = <T>(route: string, body: object, timeoutMs = 60_000, signal?: AbortSignal) =>
  request<T>(route, { method: 'POST', auth: true, body: { requestId: crypto.randomUUID(), ...body }, timeoutMs, signal });

export const suggest = (body: NoId<SuggestBody>, onEvent: (e: SuggestEvent) => void, signal: AbortSignal) =>
  streamEvents<SuggestEvent>('/v1/suggest', { requestId: crypto.randomUUID(), ...body }, onEvent, signal, {
    decode: value => decodeResponse(SuggestEventSchema, value),
    isTerminal: event => event.type === 'done' || event.type === 'error',
  });

export const warmSuggest = (body: NoId<SuggestWarmBody>, signal?: AbortSignal) => post<void>('/v1/suggest/warm', body, 30_000, signal);

export const translate = async (body: NoId<TranslateBody>) =>
  decodeResponse(TranslateResponse, await post<unknown>('/v1/translate', body, 20_000)).translations;

export const notes = async (body: NoId<NotesBody>) => decodeResponse(NotesResponse, await post<unknown>('/v1/notes', body)).notes;

export const summary = async (body: NoId<SummaryBody>) => decodeResponse(CallSummarySchema, await post<unknown>('/v1/summary', body, 120_000));

export const organize = async (body: NoId<OrganizeBody>, requestId?: string) => {
  // The friendly limit check runs first, so users see which limit applies instead of a raw schema error.
  assertOrganizationFits(body.profile, body.notes);
  OrganizeBodySchema.parse({ ...body, requestId: requestId ?? crypto.randomUUID() });
  for (const note of body.notes) if (note.kind === 'pdf') {
    try { await validatePdfBase64(note.content); }
    catch (error) { throw new Error(`${note.title}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return decodeResponse(OrganizeResponse, await post<unknown>('/v1/organize', {
    ...(requestId ? { requestId } : {}),
    ...(body.language ? { language: body.language } : {}),
    depth: body.depth,
    profile: { name: body.profile.name, mode: body.profile.mode, brain: body.profile.brain },
    notes: body.notes.map(({ kind, title, content, mediaType }) => ({ kind, title, content, ...(mediaType ? { mediaType } : {}) })),
  }, 180_000));
};

export const practiceQuestions = async (body: NoId<PracticeQuestionsBody>) =>
  decodeResponse(PracticeQuestionsResponse, await post<unknown>('/v1/practice/questions', body, 120_000)).questions;

/** Counts from a finished call, for cost measurement (no content). */
export const callStats = (body: CallStatsBody) => post<void>('/v1/stats/call', body, 15_000);

export const practiceFeedback = async (body: NoId<PracticeFeedbackBody>) =>
  decodeResponse(PracticeFeedbackResponse, await post<unknown>('/v1/practice/feedback', body, 120_000)).feedback;
