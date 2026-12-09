/**
 * The HTTP contract between the desktop app (and website) and the ClariPrompt API.
 * Request bodies are validated with these schemas on the server; responses are typed from them on clients.
 */
import { z } from 'zod';
import { validImageBase64 } from './document-image';
import { ConversationSignalSchema } from './intelligence';
import { isCallLanguage, isTranslateLanguage } from './languages';

export const Email = z
  .string()
  .trim()
  .toLowerCase()
  .max(320)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address.');

/** POST /v1/auth/code → 204 */
export const RequestCodeBody = z.object({ email: Email });

/** POST /v1/auth/verify → VerifyResponse */
export const VerifyBody = z.object({
  email: Email,
  code: z
    .string()
    .transform((s) => s.replace(/\s+/g, ''))
    .pipe(z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from the email.')),
  deviceName: z.string().trim().max(80).optional(),
  /** 'web' = the website: the session goes into an HttpOnly cookie and is never returned to scripts. */
  client: z.enum(['app', 'web']).default('app'),
});

/** Balance as customers see it, in credits (not micro-credits). */
export const AccountInfoSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  plan: z.string(), // '' = no active subscription
  // secondsRemaining: call time the remaining trial credits cover (kept for apps released before credit-based trials).
  trial: z.object({ endsAt: z.number(), creditsRemaining: z.number().optional(), secondsRemaining: z.number(), exhausted: z.boolean(), startingPaid: z.boolean() }).nullable().optional(),
  canTopup: z.boolean().optional(),
  /** The newest consent confirmation this account gave (see consent.ts); absent from older services = none. */
  consentAck: z.number().int().nonnegative().optional(),
  credits: z.object({
    included: z.number(),
    includedTotal: z.number(),
    purchased: z.number(),
    resetsAt: z.number().nullable(),
  }),
  /** The current subscription as the payment provider reports it; null/absent = none. */
  subscription: z
    .object({ status: z.string(), renewsAt: z.number().nullable(), endsAt: z.number().nullable(), product: z.string().optional(), priceCents: z.number().optional(), interval: z.enum(['monthly', 'annual']).optional(),
      /** 'bitcoin' = a prepaid Bitcoin plan: it never renews by itself. */
      provider: z.string().optional() })
    .nullable()
    .optional(),
});

/** GET /v1/billing/crypto/offer: whether Bitcoin checkout is open and how much of the launch offer is left. */
export const CryptoOfferResponse = z.object({
  enabled: z.boolean(),
  promo: z.object({ percent: z.number(), slots: z.number(), remaining: z.number(), member: z.boolean().optional() }),
  /** Signed-in only: the earliest time this account can buy its next Bitcoin plan (null = now). */
  renewableAt: z.number().nullable().optional(),
});
export type CryptoOffer = z.infer<typeof CryptoOfferResponse>;
export const CryptoCheckoutBody = z.object({
  product: z.string().regex(/^[a-z0-9-]{2,40}$/, 'Unknown product.'),
  credits: z.number().int().optional(),
});
/** GET /v1/billing/crypto/invoice/:id → one of this account's native Bitcoin orders, as the payment page shows it. */
export const CryptoInvoiceResponse = z.object({
  id: z.string().uuid(),
  status: z.enum(['open', 'confirming', 'paid', 'expired', 'review', 'refunded']),
  product: z.string(), kind: z.enum(['plan', 'credits']), promo: z.boolean(), promoPercent: z.number(),
  priceCents: z.number(), listPriceCents: z.number(),
  address: z.string(), amountSats: z.number(), amountBtc: z.string(), uri: z.string(),
  expiresAt: z.number(), confirmations: z.number(), testnet: z.boolean(),
});
export type CryptoInvoice = z.infer<typeof CryptoInvoiceResponse>;
/** POST /v1/billing/crypto/checkout → { url, id, priceCents, listPriceCents, promo } (the payment page for the order). */
export const CryptoCheckoutResponse = z.object({ url: z.string().url(), id: z.string().uuid(), priceCents: z.number(), listPriceCents: z.number(), promo: z.boolean() });

/** POST /v1/billing/checkout → { url } (hosted checkout for the signed-in account). GET /v1/billing/portal → { url }. */
export const CheckoutBody = z.object({
  product: z.string().regex(/^[a-z0-9-]{2,40}$/, 'Unknown product.'),
  /** Only for the "any amount" product: how many credits (see @clariprompt/shared/pricing). */
  credits: z.number().int().optional(),
});
export const UrlResponse = z.object({ url: z.string().url() });
export const StartPaidBody = z.object({ confirm: z.literal(true), priceCents: z.number().int().positive() });
export const ChangePlanBody = z.object({confirm:z.literal(true),product:z.string(),priceCents:z.number().int().positive()});

export const VerifyResponse = z.object({ token: z.string().optional(), account: AccountInfoSchema });

/** GET /v1/account/referral (and the answer to POST). Counts are referrals this account sent. */
export const ReferralInfo = z.object({
  enabled: z.boolean(),
  code: z.string(),
  /** True once this account was invited by someone (it can't be invited again). */
  invited: z.boolean(),
  /** True while this account may still enter an invite code (new, unpaid, not invited yet). */
  canClaim: z.boolean(),
  /** Friends who signed up and haven't been rewarded yet (waiting for their payment or the refund window). */
  pending: z.number().int(),
  rewarded: z.number().int(),
  creditsEarned: z.number(),
});
export type ReferralInfo = z.infer<typeof ReferralInfo>;
/** POST /v1/account/referral: enter an invite code. */
export const ReferralClaimBody = z.object({ code: z.string().trim().toUpperCase().max(16) }).strict();

/** POST /v1/account/consent: the user confirmed this version of the call-consent duty (see consent.ts). */
export const ConsentAckBody = z.object({ version: z.number().int().min(1).max(1000) }).strict();

/** DELETE /v1/account → 204. Typing the email confirms; credits are forfeited and the account can't be restored. */
export const DeleteAccountBody = z.object({ confirmEmail: Email });

/** GET /v1/account/sessions */
export const SessionInfo = z.object({
  id: z.string(),
  deviceName: z.string(),
  createdAt: z.number(),
  lastSeenAt: z.number(),
  current: z.boolean(),
});
export const SessionsResponse = z.object({ sessions: z.array(SessionInfo) });

/** GET /v1/meta (public): what clients need before signing in. */
/** latestAppVersion: the newest desktop release; builds without automatic updates offer it as a download. */
export const MetaResponse = z.object({ minAppVersion: z.string(), latestAppVersion: z.string().optional(), latestStoreAppVersion: z.string().optional(), readOnly: z.boolean() });

/** Every error response. 401 = sign in again, 402 = out of credits, 426 = update the app, 429 = slow down. */
export const ApiErrorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

// ---------- AI features ----------
// The app sends structured inputs; the server owns the prompts and the models. Every paid request carries a
// fresh requestId (UUID) so a network retry is never charged twice, and the call's sessionRef so usage can
// be grouped per call.

/** Input ceilings, enforced by the server and respected by the app. */
export const LIMITS = {
  brainChars: 60_000,
  voiceChars: 6_000,
  contextChars: 6_000,
  jobDescriptionChars: 8_000,
  lineChars: 4_000,
  /** A live answer sees at least this many recent lines (see suggestWindow). */
  suggestMinLines: 40,
  /** Most lines a live answer may carry: the window (up to 79) plus one predicted question for a prepared answer. */
  suggestLines: 80,
  notesFreshLines: 200,
  notesEarlierLines: 10,
  summaryLines: 20_000,
  summarySuggestions: 200,
  organizeNotes: 50,
  organizeNoteChars: 200_000, // text notes; PDFs are limited by the request size
  questionChars: 2_000,
  answerChars: 20_000,
  askChars: 500,
  memoryChars: 8_000,
  /** Screenshot: base64 JPEG/PNG, longest side at most screenEdge pixels. */
  screenBase64Chars: 3_000_000,
  screenEdge: 1_568,
  translateLines: 6,
  translateLineChars: 1_000,
} as const;

/**
 * The transcript lines a live answer is written from: at least the last `suggestMinLines` lines, with a start
 * that only moves forward in steps of the same size. The window grows from 40 to 79 lines and then jumps ahead
 * 40, so consecutive answers begin with the same lines and the server reads those from the prompt cache
 * instead of paying full price for them on every answer. (A window that slides by one line per answer would
 * change its first line every time, and nothing after a changed line can be read from the cache.)
 */
export function suggestWindow<T>(lines: T[]): T[] {
  const step = LIMITS.suggestMinLines;
  if (lines.length <= step) return lines;
  return lines.slice(Math.floor((lines.length - step) / step) * step);
}

/** Tokens an image of this size costs the model (the provider's published approximation). */
export const imageTokens = (width: number, height: number) => Math.ceil((width * height) / 750);

const TierSchema = z.enum(['fast', 'pro']);
/** Pro summaries and practice: thorough (deepest) or balanced (about half the credits). Ignored on Fast. */
const DepthSchema = z.enum(['thorough', 'balanced']).default('thorough');
const ModeSchema = z.enum(['client', 'job', 'interview', 'sales', 'custom']);
const StyleSchema = z.enum(['simple', 'professional']);
const RequestId = z.string().uuid('requestId must be a UUID.');
const SessionRef = z.string().max(64).default('');

export const TranscriptLineSchema = z.object({
  source: z.enum(['me', 'them']),
  text: z.string().max(LIMITS.lineChars),
  at: z.number(),
  speaker: z.number().int().min(0).max(32).optional(),
});

const ProfileInput = z.object({ mode: ModeSchema, brain: z.string().max(LIMITS.brainChars, 'This profile is too long. Split it into two profiles.') });
const Voice = z.string().max(LIMITS.voiceChars).default('');
const Context = z.string().max(LIMITS.contextChars).default('');
/** The language the call is in (a speech code such as 'ur' or 'es-419'; 'multi' = several). Optional for older apps. */
const CallLang = z.string().refine(isCallLanguage, 'Unknown call language.').optional();
/** Write notes and summaries in this language ('' = the language of the conversation). */
const WriteIn = z.string().refine((v) => v === '' || isTranslateLanguage(v), 'Unknown language.').default('');

/** POST /v1/suggest → text/event-stream of SuggestEvent. POST /v1/suggest/warm → 204 (loads the prompt cache). */
export const ScreenSchema = z.object({
  mediaType: z.enum(['image/jpeg', 'image/png']),
  data: z.string().min(1).max(LIMITS.screenBase64Chars, 'The screenshot is too large.').regex(/^[A-Za-z0-9+/]+=*$/, 'Invalid screenshot.'),
  width: z.number().int().min(1).max(LIMITS.screenEdge),
  height: z.number().int().min(1).max(LIMITS.screenEdge),
});
export type Screen = z.infer<typeof ScreenSchema>;

export const SuggestBody = z.object({
  requestId: RequestId,
  sessionRef: SessionRef,
  tier: TierSchema,
  /** auto: they finished speaking · manual: the hotkey/button · prefetch: answer prepared for a predicted question. */
  trigger: z.enum(['auto', 'manual', 'prefetch']),
  profile: ProfileInput,
  context: Context,
  lines: z.array(TranscriptLineSchema).max(LIMITS.suggestLines),
  style: StyleSchema,
  voice: Voice,
  webSearch: z.boolean(),
  /** Something the user typed or picked ("What did they ask?", "Shorter"). */
  ask: z.string().max(LIMITS.askChars).default(''),
  /** What is on the user's screen right now (slides, a document, a coding question). */
  screen: ScreenSchema.optional(),
  /** Notes from earlier calls with the same person or company (kept on the user's PC, sent per call). */
  memory: z.string().max(LIMITS.memoryChars).default(''),
  callLanguage: CallLang,
}).refine((b) => b.lines.length > 0 || b.ask.trim() || b.screen, { message: 'Nothing to answer yet.', path: ['lines'] });
export const SuggestWarmBody = z.object({
  requestId: RequestId,
  sessionRef: SessionRef,
  tier: TierSchema,
  profile: ProfileInput,
  context: Context,
  style: StyleSchema,
  voice: Voice,
  webSearch: z.boolean(),
  memory: z.string().max(LIMITS.memoryChars).default(''),
  callLanguage: CallLang,
});

/** POST /v1/translate → { translations }. Short lines from the other side, into the user's own language. */
export const TranslateBody = z.object({
  requestId: RequestId,
  sessionRef: SessionRef,
  target: z.string().refine(isTranslateLanguage, 'Unknown language.'),
  lines: z
    .array(z.object({ id: z.string().max(64), text: z.string().min(1).max(LIMITS.translateLineChars) }))
    .min(1)
    .max(LIMITS.translateLines),
});
export const TranslateResponse = z.object({ translations: z.array(z.object({ id: z.string(), text: z.string() })) });

export const SuggestEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('status'), status: z.enum(['thinking', 'searching', 'writing']) }),
  z.object({ type: z.literal('delta'), text: z.string() }),
  z.object({ type: z.literal('reset') }),
  z.object({ type: z.literal('searched') }),
  z.object({ type: z.literal('done'), firstTokenMs: z.number().finite().nonnegative().optional(), refused: z.boolean().optional() }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type SuggestEvent = z.infer<typeof SuggestEventSchema>;

export const LiveNotesSchema = z.object({
  signals: z.array(ConversationSignalSchema).max(8).optional(),
  summary: z.string().max(6_000),
  keyPoints: z.array(z.string().max(2_000)).max(50),
  decisions: z.array(z.string().max(2_000)).max(50).optional(),
  myActions: z.array(z.string().max(2_000)).max(50),
  othersActions: z.array(z.string().max(2_000)).max(50),
  openQuestions: z.array(z.string().max(2_000)).max(50),
});

/** POST /v1/notes → { notes } */
export const NotesBody = z.object({
  requestId: RequestId,
  sessionRef: SessionRef,
  mode: ModeSchema,
  context: Context,
  memory: z.string().max(LIMITS.memoryChars).optional(),
  current: LiveNotesSchema.nullable(),
  earlier: z.array(TranscriptLineSchema).max(LIMITS.notesEarlierLines),
  fresh: z.array(TranscriptLineSchema).min(1).max(LIMITS.notesFreshLines),
  callLanguage: CallLang,
  writeIn: WriteIn,
});
export const NotesResponse = z.object({ notes: LiveNotesSchema });

export const CallSummarySchema = z.object({
  title: z.string(),
  summary: z.string(),
  keyPoints: z.array(z.string()),
  decisions: z.array(z.string()),
  myActions: z.array(z.string()),
  othersActions: z.array(z.string()),
  followUpEmail: z.string(),
  brainFacts: z.array(z.string()),
  answerReview: z.array(
    z.object({ question: z.string(), howIAnswered: z.string(), verdict: z.enum(['strong', 'ok', 'weak']), better: z.string() }),
  ),
});

/** POST /v1/summary → CallSummary. Fast by default; Pro on request (uses more credits). */
export const SummaryBody = z.object({
  requestId: RequestId,
  sessionRef: SessionRef,
  tier: TierSchema.default('fast'),
  depth: DepthSchema,
  profile: ProfileInput,
  context: Context,
  lines: z.array(TranscriptLineSchema).min(2, 'Not enough was said for a summary.').max(LIMITS.summaryLines),
  notes: LiveNotesSchema.extend({ updatedAt: z.number().optional() }).nullable(),
  suggestions: z.array(z.object({ at: z.number(), text: z.string().max(2_000) })).max(LIMITS.summarySuggestions).default([]),
  style: StyleSchema,
  voice: Voice,
  callLanguage: CallLang,
  writeIn: WriteIn,
});

/** POST /v1/organize → OrganizeResponse */
export const OrganizeBody = z.object({
  requestId: RequestId,
  language: z.string().max(10).regex(/^[a-z]{2}(?:-[A-Z]{2})?$/).optional(),
  /** Organizing is always Pro: thorough, or balanced at about half the credits. */
  depth: DepthSchema,
  profile: z.object({ name: z.string().max(120), mode: ModeSchema, brain: z.string().max(LIMITS.brainChars * 2) }),
  notes: z
    .array(z.object({ kind: z.enum(['text', 'pdf', 'image']), title: z.string().max(200), content: z.string(), mediaType: z.enum(['image/png', 'image/jpeg', 'image/webp', 'image/gif']).optional() }))
    .max(LIMITS.organizeNotes)
    .refine((ns) => ns.every((n) => n.kind !== 'text' || n.content.length <= LIMITS.organizeNoteChars), 'A note is too long. Split it up.')
    .refine(ns => ns.every(n => n.kind !== 'pdf' || (n.content.length <= 14_000_000 && /^[A-Za-z0-9+/]*={0,2}$/.test(n.content))), 'A PDF is invalid or larger than 10 MB.')
    .refine(ns => ns.every(n => n.kind !== 'image' || validImageBase64(n.content, n.mediaType)), 'An image is invalid or larger than 5 MB.'),
});
export const OrganizeResponse = z.object({ brain: z.string(), conflicts: z.array(z.string()), gaps: z.array(z.string()) });

const PracticeKindSchema = z.enum(['mixed', 'technical', 'behavioural', 'coding', 'tough']);

/** POST /v1/practice/questions → { questions } */
export const PracticeQuestionsBody = z.object({
  requestId: RequestId,
  tier: TierSchema,
  depth: DepthSchema,
  kind: PracticeKindSchema,
  /** Who the AI plays: the profile's call type. Older apps send none and get an interview. */
  callType: ModeSchema.default('interview'),
  n: z.number().int().min(1).max(10),
  profile: z.object({ brain: z.string().max(LIMITS.brainChars) }),
  jobDescription: z.string().max(LIMITS.jobDescriptionChars).default(''),
  avoid: z.array(z.string().max(600)).max(20).default([]),
  /** Practise in this language (questions, spoken answer, feedback). */
  language: CallLang,
});
export const PracticeQuestionsResponse = z.object({ questions: z.array(z.string()) });

/** POST /v1/practice/feedback → { feedback } (raw "SCORE / GOOD / IMPROVE / BETTER ANSWER" text; parse with parseFeedback) */
export const PracticeFeedbackBody = z.object({
  requestId: RequestId,
  tier: TierSchema,
  depth: DepthSchema,
  kind: PracticeKindSchema,
  callType: ModeSchema.default('interview'),
  question: z.string().min(1).max(LIMITS.questionChars),
  answer: z.string().max(LIMITS.answerChars),
  profile: z.object({ brain: z.string().max(LIMITS.brainChars) }),
  jobDescription: z.string().max(LIMITS.jobDescriptionChars).default(''),
  style: StyleSchema,
  voice: Voice,
  language: CallLang,
});
export const PracticeFeedbackResponse = z.object({ feedback: z.string() });

/**
 * POST /v1/stats/call → 204. Sent once when a call stops: counts only (never words or audio), so the costs of
 * a call can be measured: how much audio was skipped as silence or held back as speaker echo, and how often
 * prepared answers were used.
 */
const Seconds = z.number().min(0).max(24 * 3600);
const Count = z.number().int().min(0).max(100_000);
export const CallStatsBody = z.object({
  sessionRef: z.string().min(1).max(64),
  seconds: Seconds, // how long the call lasted
  sentSeconds: Seconds, // audio sent for transcription, both sides together
  skippedSeconds: Seconds, // audio not sent: silence and held-back echo
  echoSkippedSeconds: Seconds, // part of skippedSeconds that was speaker echo on the mic
  speakers: z.boolean(), // the user was on speakers at some point (the echo guard switched on)
  answers: Count, // answers written during the call (automatic and asked for)
  preparedMade: Count, // answers prepared ahead for predicted questions
  preparedUsed: Count, // prepared answers that were shown because the question came
});

export type SuggestBody = z.input<typeof SuggestBody>;
export type CallStatsBody = z.input<typeof CallStatsBody>;
export type SuggestWarmBody = z.input<typeof SuggestWarmBody>;
export type TranslateBody = z.input<typeof TranslateBody>;
export type NotesBody = z.input<typeof NotesBody>;
export type SummaryBody = z.input<typeof SummaryBody>;
export type OrganizeBody = z.input<typeof OrganizeBody>;
export type PracticeQuestionsBody = z.input<typeof PracticeQuestionsBody>;
export type PracticeFeedbackBody = z.input<typeof PracticeFeedbackBody>;
export type OrganizeResult = z.infer<typeof OrganizeResponse>;

export type RequestCodeBody = z.infer<typeof RequestCodeBody>;
export type VerifyBody = z.infer<typeof VerifyBody>;
export type VerifyResponse = z.infer<typeof VerifyResponse>;
export type SessionInfo = z.infer<typeof SessionInfo>;
export type MetaResponse = z.infer<typeof MetaResponse>;
export type ApiErrorBody = z.infer<typeof ApiErrorSchema>;
