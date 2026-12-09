import type { Mode } from './modes';
import type { CallLanguage, TranslateLanguage } from './languages';

export type Source = 'me' | 'them';

export interface Profile {
  id: string;
  name: string;
  mode: Mode;
  brain: string; // organized knowledge base (Markdown), editable by the user
  conflicts: string[];
  gaps: string[];
  organizedAt: number | null;
  createdAt: number;
  /** Notes added since the last organize. Filled in by profile lists only; never stored. */
  unorganized?: number;
  /** Runtime-only eligibility metadata; source policy remains authoritative. */
  restrictedHistory?: boolean;
}

export interface Note {
  id: number;
  profileId: string;
  kind: 'text' | 'pdf';
  title: string;
  preview: string;
  organized: boolean;
  createdAt: number;
  /** Set when the note is a copy of a My info item; editing that item updates this note too. */
  documentId?: string | null;
}

/**
 * My info: something entered once (a CV, a price list) and reused in any number of profiles. Each profile
 * that uses it holds a linked note with the same text; editing the item updates those notes.
 */
export interface LibraryItem {
  id: string;
  /** Which guided question it answers ("interview.cv"), so new profiles can offer it; null when saved by hand. */
  slot: string | null;
  /** A PDF is kept as is (and can be replaced, not edited); text can be edited. */
  kind: 'text' | 'pdf';
  title: string;
  /** The text (first line = title), or a base64 PDF. */
  content: string;
  createdAt: number;
  updatedAt: number;
  /** Profiles that use it, by name. */
  usedBy: { id: string; name: string }[];
}

export const isSource = (v: unknown): v is Source => v === 'me' || v === 'them';

/** A suggested reply, streamed: many updates, then one with done=true. */
export interface Suggestion {
  id: number;
  text: string; // raw "SAY: … / POINTS: … / NOTE: …" text so far
  status: 'thinking' | 'searching' | 'writing' | 'done';
  searched: boolean; // the web was checked for this one
  done: boolean;
  trigger: 'auto' | 'manual';
  firstTokenMs?: number; // trigger → first word
  error?: string;
  /** Prepared before they asked (a predicted question): shown instantly. */
  prepared?: boolean;
  /** What the user typed or picked, when this answers a request rather than the conversation. */
  ask?: string;
  /** The other side's line this answer responds to, so the screen never shows it under a newer question. */
  question?: string;
  /** The answer used a screenshot of the user's screen. */
  screen?: boolean;
  /** Cancelled before it finished: a newer question replaced it, or the call stopped. */
  superseded?: boolean;
}

/** What customers choose between. The models behind each tier live only in the main process. */
export const TIERS = {
  fast: { label: 'Fast', hint: 'Instant answers · uses fewer credits' },
  pro: { label: 'Pro', hint: 'Deeper, sharper answers · uses more credits' },
} as const;
export type Tier = keyof typeof TIERS;
export const isTier = (v: unknown): v is Tier => v === 'fast' || v === 'pro';

/**
 * How deep Pro goes for after-call summaries and practice (live answers are not affected).
 * thorough = the deepest model · balanced = a model that costs about half as many credits.
 */
export type ProDepth = 'thorough' | 'balanced';
export const isProDepth = (v: unknown): v is ProDepth => v === 'thorough' || v === 'balanced';

/** The signed-in ClariPrompt account, as reported by the service. */
export interface AccountInfo {
  id: string;
  email: string;
  plan: string; // e.g. "ClariPrompt Monthly"; '' = no active subscription
  credits: {
    included: number; // left this billing month
    includedTotal: number; // monthly allowance
    purchased: number; // top-up balance, spent after included credits
    resetsAt: number | null; // epoch ms of the next monthly reset
  };
  /** Subscription status from the payment provider: active, past_due (payment failed, retrying), cancelled (until endsAt)… */
  subscription?: { status: string; renewsAt: number | null; endsAt: number | null;product?:string;priceCents?:number;interval?:'monthly'|'annual';provider?:string } | null;
  trial?: {endsAt:number;creditsRemaining?:number;secondsRemaining:number;exhausted:boolean;startingPaid:boolean}|null;
  canTopup?: boolean;
  /** The newest call-consent confirmation given (see consent.ts); absent = none. */
  consentAck?: number;
}

export interface AccountState {
  signedIn: boolean;
  account: AccountInfo | null;
  offline?: boolean; // the service couldn't be reached; `account` is the last known state
  updateRequired?: boolean;
}

/** simple = everyday spoken English, short sentences, easy words · professional = polished business English */
export type AnswerStyle = 'simple' | 'professional';

export interface AppSettings {
  tier: Tier; // live answers: Fast or Pro
  proDepth: ProDepth; // Pro summaries and practice: thorough, or balanced at about half the credits
  answerStyle: AnswerStyle; // how suggested answers sound
  voiceProfile: string; // the user's own speaking patterns + example sentences; '' = none
  webSearch: boolean; // check the web for public facts the knowledge base lacks
  overlay: boolean; // show the compact overlay automatically during calls
  overlayStyle: OverlayStyle; // side panel, or transparent answer-only strip under the webcam
  cameraPos: { x: number; y: number } | null; // where the under-camera strip was dragged; null = top centre
  hideFromShare: boolean; // exclude ClariPrompt windows from screen sharing / recording
  liveNotes: boolean; // keep running meeting notes during calls
  panelMode: boolean; // tell interviewers apart on the other side
  language: CallLanguage; // what the call is in ('multi' = several, auto-detected)
  translateTo: TranslateLanguage | ''; // show the other side's words in this language too; '' = off
  writeIn: TranslateLanguage | ''; // notes and summaries in this language; '' = the language of the call
  uiLanguage: string; // the app's own screens: a UI_LANGUAGES code, or '' to match the computer
  prefetchAnswers: boolean; // prepare answers to the questions they will probably ask next (Fast only)
  meetingDetect: boolean; // offer to start listening when a meeting app opens a call
  autoSuggest: AutoSuggest; // when answers appear without being asked for
  micDeviceId: string; // microphone to use; '' = the computer's default
  hotkeys: Hotkeys; // desktop: global shortcuts ('' = off)
  closeToTray: boolean; // desktop: closing the window keeps ClariPrompt in the notification area
  launchAtLogin: boolean; // desktop: start (in the notification area) when Windows starts
  panelBounds: { x: number; y: number; width: number; height: number } | null; // desktop: where the side panel was left
  retentionDays: number; // delete calls older than this many days; 0 = keep everything
  wipeOnSignOut: boolean; // desktop: remove this account's local data when signing out
}

/**
 * turn      = after the other side finishes: at once for a question or request, after a longer pause otherwise
 * questions = only when they ask a question or make a request
 * off       = only when asked (hotkey, Suggest button, typed request)
 */
export type AutoSuggest = 'turn' | 'questions' | 'off';
export const isAutoSuggest = (v: unknown): v is AutoSuggest => v === 'turn' || v === 'questions' || v === 'off';

export const HOTKEY_ACTIONS = ['toggle', 'suggest', 'overlay', 'screen'] as const;
export type HotkeyAction = (typeof HOTKEY_ACTIONS)[number];
/** Electron accelerators, e.g. "CommandOrControl+Shift+L"; '' = turned off. */
export type Hotkeys = Record<HotkeyAction, string>;
export const DEFAULT_HOTKEYS: Hotkeys = {
  toggle: 'CommandOrControl+Shift+L',
  suggest: 'CommandOrControl+Shift+Space',
  overlay: 'CommandOrControl+Shift+H',
  screen: 'CommandOrControl+Shift+Y',
};
/** 'ok' = registered, 'taken' = another app holds it, 'off' = turned off, 'idle' = only active during calls. */
export type HotkeyStatus = 'ok' | 'taken' | 'off' | 'idle';

const MODIFIERS = new Set(['CommandOrControl', 'Control', 'Ctrl', 'Alt', 'Shift', 'Super', 'Meta']);
const NAMED_KEYS = /^(F([1-9]|1[0-9]|2[0-4])|Space|Tab|Backspace|Delete|Insert|Return|Enter|Up|Down|Left|Right|Home|End|PageUp|PageDown|Escape|Plus|num[0-9])$/;
/** A shortcut with at least one modifier and exactly one key, in Electron's accelerator syntax. */
export function isAccelerator(v: unknown): v is string {
  if (typeof v !== 'string' || !v || v.length > 60) return false;
  const parts = v.split('+');
  const key = parts.pop() ?? '';
  if (!parts.length || parts.some((p) => !MODIFIERS.has(p)) || new Set(parts).size !== parts.length) return false;
  return /^[A-Z0-9]$/.test(key) || /^[`\-=[\];',./]$/.test(key) || NAMED_KEYS.test(key);
}
const KEY_NAMES: Record<string, string> = {
  Space: 'Space', Enter: 'Return', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End',
  PageUp: 'PageUp', PageDown: 'PageDown', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
};

/** The shortcut a key press makes, in accelerator syntax; null for a lone modifier or a key without one. */
export function acceleratorFromKey(e: { code: string; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): string | null {
  const code = e.code;
  const key = /^Key[A-Z]$/.test(code) ? code.slice(3) : /^Digit[0-9]$/.test(code) ? code.slice(5) : /^F([1-9]|1[0-9]|2[0-4])$/.test(code) ? code : KEY_NAMES[code];
  if (!key) return null;
  const mods = [e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[];
  const accelerator = [...mods, key].join('+');
  return isAccelerator(accelerator) ? accelerator : null;
}

/**
 * Apply a change of shortcuts: invalid ones are ignored, '' turns one off, and one shortcut can't do two
 * things (a clash keeps the action that already had it).
 */
export function mergeHotkeys(current: Hotkeys, patch: unknown): Hotkeys {
  if (!patch || typeof patch !== 'object') return current;
  const keys = patch as Record<string, unknown>;
  const next = { ...current };
  for (const action of HOTKEY_ACTIONS) if (keys[action] === '' || isAccelerator(keys[action])) next[action] = keys[action] as string;
  const used = new Set<string>();
  for (const action of HOTKEY_ACTIONS) {
    const k = next[action];
    if (!k) continue;
    if (used.has(k)) next[action] = current[action] === k || used.has(current[action]) ? '' : current[action];
    if (next[action]) used.add(next[action]);
  }
  return next;
}

/** "CommandOrControl+Shift+L" → ["Ctrl", "Shift", "L"] for display. */
export const acceleratorKeys = (a: string): string[] => (a ? a.split('+').map((k) => (k === 'CommandOrControl' || k === 'Control' ? 'Ctrl' : k === 'Return' ? 'Enter' : k)) : []);

/** Health of one side's live transcript during a call. */
export interface StreamHealth {
  source: Source;
  state: 'live' | 'reconnecting' | 'stopped';
  /** Why it stopped, for the user. */
  message?: string;
}

/**
 * Speakers detection during a call. speakers = the microphone hears the other side (no headphones), so the
 * mic holds back that echo; dismissed = the user chose to carry on without headphones (hide the banner).
 */
export interface EchoStatus {
  speakers: boolean;
  dismissed: boolean;
}

/** 'panel' = compact side window; 'camera' = transparent answer-only strip at the top centre, under the webcam. */
export type OverlayStyle = 'panel' | 'camera';
export const isOverlayStyle = (v: unknown): v is OverlayStyle => v === 'panel' || v === 'camera';

/** Running notes, updated during the call. */
export interface LiveNotes {
  signals?: import('./intelligence').ConversationSignal[];
  summary: string;
  keyPoints: string[];
  /** Absent in notes created by older versions. */
  decisions?: string[];
  myActions: string[];
  othersActions: string[];
  openQuestions: string[];
  updatedAt: number;
}

/** Generated once after the call. */
export interface CallSummary {
  title: string;
  summary: string;
  keyPoints: string[];
  decisions: string[];
  myActions: string[];
  othersActions: string[];
  followUpEmail: string; // '' when not useful
  brainFacts: string[]; // new facts about the user worth adding to the knowledge base
  answerReview?: AnswerReviewItem[]; // missing on summaries saved before this existed
}

export interface AnswerReviewItem {
  question: string;
  howIAnswered: string;
  verdict: 'strong' | 'ok' | 'weak';
  better: string;
}

export interface TranscriptLineView {
  id: string;
  source: Source;
  text: string;
  final: boolean;
  speaker?: number;
}

/** "Me", "Them", or "Interviewer 2" when several voices are on the other side. */
export function whoLabel(l: { source: Source; speaker?: number }, multiVoice: boolean, long = false): string {
  if (l.source === 'me') return 'Me';
  if (multiVoice && typeof l.speaker === 'number') return long ? `Interviewer ${l.speaker + 1}` : `Them ${l.speaker + 1}`;
  return 'Them';
}

export const hasMultipleVoices = (lines: { source: Source; speaker?: number }[]) =>
  new Set(lines.filter((l) => l.source === 'them' && typeof l.speaker === 'number').map((l) => l.speaker)).size > 1;

/** A saved call, as shown in the History list. */
export interface CallListItem {
  id: string;
  startedAt: number;
  endedAt: number;
  title: string;
  context: string;
  profileId: string | null;
  profileName: string | null;
  mode: Mode | null;
  hasSummary: boolean;
  lineCount: number;
  preview: string;
  /** Who the call was with (person or company), as the user entered it; '' when not given. */
  counterpart: string;
}

export interface CallDetail extends CallListItem {
  transcript: { source: Source; text: string; at: number; speaker?: number }[];
  suggestions: { at: number; text: string }[];
  notes: LiveNotes | null;
  summary: CallSummary | null;
  file: string | null;
  profileExists: boolean;
}

/** State handed to a window that opens mid-call (the overlay). */
export interface LiveSnapshot {
  running: boolean;
  hasProfile: boolean;
  lines: TranscriptLineView[];
  suggestion: Suggestion | null;
  notes: LiveNotes | null;
  tier: Tier;
  /** Translations of recent lines from the other side, by line id. */
  translations?: Record<string, string>;
  /** Transcript health of each side (missing = live). */
  streams?: StreamHealth[];
}

/** A line from the other side in the user's own language. */
export interface TranslationUpdate {
  id: string;
  text: string;
}

/** History list options: newest first, `limit` at a time. */
export interface CallListOptions {
  limit?: number;
  offset?: number;
  /** Only calls made with this profile ('none' = transcript-only calls). */
  profileId?: string;
}

/** What can be changed on a saved call. */
export interface CallPatch {
  title?: string;
  counterpart?: string;
}

/** Options for starting a call beyond the profile and context. */
export interface StartOptions {
  /** Do not persist transcript, summaries or learning for this whole call. */
  sessionOnly?: boolean;
  takeover?: boolean;
  /** Who the call is with: earlier calls with them are recalled during this one. */
  counterpart?: string;
}

/** One utterance as it builds up: interim updates (final=false), then one final update. */
export interface TranscriptUpdate {
  id: string;
  source: Source;
  text: string; // full text of the utterance so far ('' on a final update means "discard")
  final: boolean;
  at: number; // epoch ms when the utterance started
  speaker?: number; // panel mode: which voice on the "them" side (0, 1, …)
}
