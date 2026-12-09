/**
 * Live suggestions, client side. Decides when to ask (the other side finished speaking, the hotkey, or a typed
 * request), sends the recent transcript and profile to ClariPrompt, and turns the streamed events into
 * Suggestion updates. Prompts, models and web lookups happen on the server.
 *
 * Prepared answers: when an answer arrives, answers to the questions it predicts they will ask next are
 * written in the background (Fast only, where they cost a fraction of a credit). If they then ask one of those,
 * the prepared answer is shown at once.
 */
import { LIMITS, suggestWindow, type Screen, type SuggestEvent } from '@clariprompt/shared/api';
import { parseSuggestion } from '@clariprompt/shared/suggestion';
import { countWords, isQuestion, wordsOf } from '@clariprompt/shared/text';
import type { AnswerStyle, AutoSuggest, Profile, Source, Suggestion, Tier } from '@clariprompt/shared/types';
import { ServiceError } from './http';
import { suggest, warmSuggest } from './features';
import { matchPrepared } from './prefetch';
import { after, cancel, type Timer } from './timers';

export interface TranscriptLine {
  source: Source;
  text: string;
  at: number;
  speaker?: number; // panel mode: which voice on the "them" side
}

export interface SuggesterOptions {
  refreshContext?: () => Promise<{ profile: Profile; memory: string; revision: string }>;
  tier: Tier;
  profile: Profile;
  context: string;
  webSearch: boolean;
  answerStyle: AnswerStyle;
  voiceProfile: string;
  sessionRef: string;
  /** Notes from earlier calls with the same person ('' = none). */
  memory?: string;
  /** Prepare answers to predicted questions (Fast only). */
  prefetch?: boolean;
  /** What the call is in (speech code), so answers come in that language. */
  callLanguage?: string;
  /** When answers appear by themselves (default 'turn'). */
  autoSuggest?: AutoSuggest;
  getTranscript: () => TranscriptLine[];
  emit: (s: Suggestion) => void;
}

/** A request the user typed or picked, optionally with a screenshot. */
export interface AskRequest {
  ask?: string;
  screen?: Screen;
}

// Wait this long after a question or request, in case they keep going. The speech service already waits
// ~300 ms of silence before it reports the end of a sentence, so this is on top of that.
const DEBOUNCE_MS = 300;
// A statement only gets an answer once they have really finished: a longer pause with nobody speaking.
// Without it every sentence of a long explanation would start (and pay for) a new answer.
const END_OF_TURN_MS = 1_500;
const MAX_PREPARED = 2;
// After an automatic answer, a statement this soon after it is part of the same moment ("Thanks, bye!"):
// another answer would just repeat it. Questions are still answered.
const REPEAT_MS = 6_000;
// They kept talking this much after a statement: the answer being written for it is out of date.
const CONTINUED_WORDS = 4;

// English requests that expect an answer without a question mark ("Tell me about…", "Walk me through…").
const REQUEST = /\b(tell|walk|talk|take) (me|us)\b|\b(describe|explain|share|elaborate|introduce yourself|go ahead|your turn|over to you)\b/i;

/** They asked something or asked for something: answer straight away. */
export function asksForAnswer(text: string): boolean {
  return isQuestion(text) || REQUEST.test(text);
}

// English pleasantries, acknowledgements and goodbyes: nothing for the user to answer.
const SOCIAL = new Set(('yeah yes yep yup no nope ok okay sure right alright cool great good nice perfect fine awesome '
  + 'got it understood understand oh ah hmm mm uh um so well i you we can see hear thanks thank much very lot '
  + 'appreciate it bye goodbye have a day one evening night weekend same here too man cheers sounds that makes sense '
  + "absolutely exactly totally definitely and the is it's it’s that's that’s i'm i’m all talk soon later take care").split(' '));
const CLOSING = /\b(bye|goodbye|take care|talk (to you )?(soon|later)|see you|have a (good|great|nice|lovely|wonderful) (day|one|evening|night|weekend)|nice (talking|speaking|meeting|chatting))\b/i;
const socialOnly = (text: string) => wordsOf(text).every((w) => SOCIAL.has(w));

/**
 * Small talk: only pleasantries ("Yeah, I can see it", "Same here, thank you so much"), or a goodbye with no
 * real question in it. A short "Alright?" doesn't count as a question.
 */
export function isSmallTalk(text: string): boolean {
  if (socialOnly(text)) return true;
  if (!CLOSING.test(text)) return false;
  const questions = text.split(/(?<=[.!?？؟])\s+/).filter(isQuestion);
  return questions.every(socialOnly);
}

const NOTE_LINE = /^\s*NOTE:(.*)$/m;
const REPEATED_NOTE = 0.6; // share of a warning's words already in one shown earlier

/** The NOTE line of an answer, or "" (a search note is a fact, not a warning). */
function noteOf(text: string): string {
  const note = NOTE_LINE.exec(text)?.[1]?.trim() ?? '';
  return /^searched:/i.test(note) ? '' : note;
}

const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';

interface Prepared {
  question: string;
  text: string;
  done: boolean;
  abort: AbortController;
}

export class Suggester {
  private tier: Tier;
  private timer?: Timer;
  private current?: { id: number; abort: AbortController; close: () => void; statement: boolean };
  /** Warnings already shown in this call: the same one again is noise ("the knowledge base has no …"). */
  private notesShown: Set<string>[] = [];
  /** When the last automatic answer finished (0 = none yet). */
  private lastAutoAt = 0;
  private counter = 0;
  private prepared: Prepared[] = [];
  private stopped = false;
  private warmAbort?: AbortController;
  private contextVersion = 0;
  private profileRevision = '';
  private async refreshContext(): Promise<string> {
    if (!this.o.refreshContext) return '';
    const next = await this.o.refreshContext();
    if (next.revision !== this.profileRevision) { this.dropPrepared(); this.contextVersion++; this.profileRevision = next.revision; }
    this.o.profile = next.profile; this.o.memory = next.memory;
    return next.revision;
  }
  /** For cost measurement: answers written, answers prepared ahead (finished with text), and prepared ones used. */
  private readonly counts = { answers: 0, preparedMade: 0, preparedUsed: 0 };

  stats(): { answers: number; preparedMade: number; preparedUsed: number } {
    return { ...this.counts };
  }

  constructor(private readonly o: SuggesterOptions) {
    this.tier = o.tier;
  }

  private base() {
    return {
      sessionRef: this.o.sessionRef,
      tier: this.tier,
      profile: { mode: this.o.profile.mode, brain: this.o.profile.brain.slice(0, LIMITS.brainChars) },
      context: this.o.context.slice(0, LIMITS.contextChars),
      style: this.o.answerStyle,
      voice: this.o.voiceProfile.slice(0, LIMITS.voiceChars),
      webSearch: this.o.webSearch,
      memory: (this.o.memory ?? '').slice(0, LIMITS.memoryChars),
      ...(this.o.callLanguage ? { callLanguage: this.o.callLanguage } : {}),
    };
  }

  /** The recent transcript, with a start that stays put for many answers so the server can cache it. */
  private lines() {
    return suggestWindow(this.o.getTranscript()).map((l) => ({ ...l, text: l.text.slice(0, LIMITS.lineChars) }));
  }

  /** Switch Fast ↔ Pro mid-call. The next suggestion uses the new tier; its cache is warmed now. */
  setTier(tier: Tier): void {
    if (tier === this.tier) return;
    this.tier = tier;
    this.dropPrepared();
    void this.warm();
  }

  /** Before the first question: load the knowledge base into the server's prompt cache. */
  async warm(): Promise<void> {
    if (this.stopped) return;
    try { await this.refreshContext(); } catch { return; }
    if (this.stopped) return;
    this.warmAbort?.abort();
    this.warmAbort = new AbortController();
    await warmSuggest(this.base(), this.warmAbort.signal).catch(() => {
      /* warming is an optimisation; the first answer is just a little slower */
    });
  }

  /**
   * The other side is still talking: cancel a pending auto-suggestion. An answer already being written to a
   * statement is dropped too once they clearly carry on, since their next words (often the real question)
   * will get the answer. Answers to questions are kept: the next question replaces them anyway.
   */
  onThemSpeaking(text = ''): void {
    cancel(this.timer);
    if (this.current?.statement && countWords(text) >= CONTINUED_WORDS) this.cancelCurrent();
  }

  /** The user started talking: they are answering already, so a pending automatic answer is not needed. */
  onMeSpeaking(): void {
    cancel(this.timer);
    this.contextVersion++;
    this.dropPrepared(); // the user's reply changes the facts a prepared answer was based on
  }

  /** The other side finished a sentence. */
  onThemFinal(text: string): void {
    cancel(this.timer);
    if (this.stopped) return;
    this.contextVersion++;
    const mode = this.o.autoSuggest ?? 'turn';
    if (mode === 'off') return;
    // Counted per word in any script (Chinese and Japanese have no spaces); any language's question mark.
    const words = countWords(text);
    if (words < 3 && !isQuestion(text)) return; // "okay", "right", "mm-hmm"
    if (isSmallTalk(text)) return; // "Same here, thank you so much", "Have a good day, bye"
    if ((mode === 'turn' || asksForAnswer(text)) && this.usePrepared(text)) return;
    this.dropPrepared(); // a different substantive utterance makes the old prediction stale
    if (asksForAnswer(text)) this.timer = after(DEBOUNCE_MS, () => void this.run('auto'));
    else if (mode === 'turn') {
      if (Date.now() - this.lastAutoAt < REPEAT_MS) return; // just answered this moment
      this.timer = after(END_OF_TURN_MS, () => void this.run('auto', {}, true));
    }
  }

  /** The hotkey, a quick action, or a typed request (optionally with a screenshot). */
  suggestNow(request: AskRequest = {}): void {
    cancel(this.timer);
    void this.run('manual', request);
  }

  stop(): void {
    this.stopped = true;
    this.warmAbort?.abort();
    cancel(this.timer);
    this.cancelCurrent();
    this.dropPrepared();
  }

  /** Abort the answer being written, and close it on screen so it doesn't stay "writing…". */
  private cancelCurrent(): void {
    const c = this.current;
    this.current = undefined;
    if (!c) return;
    c.abort.abort();
    c.close();
  }

  /** The answer as shown: without a warning that repeats one shown earlier in the call. */
  private view(s: Suggestion): Suggestion {
    const words = wordsOf(noteOf(s.text));
    if (words.length < 3) return { ...s };
    const repeated = this.notesShown.some((seen) => words.filter((w) => seen.has(w)).length / words.length >= REPEATED_NOTE);
    return repeated ? { ...s, text: s.text.replace(NOTE_LINE, '').replace(/\n{3,}/g, '\n\n').trim() } : { ...s };
  }

  private dropPrepared(): void {
    for (const p of this.prepared) p.abort.abort();
    this.prepared = [];
  }

  /** They asked a question we prepared for: show that answer now. */
  private usePrepared(said: string): boolean {
    if (this.o.refreshContext) return false;
    const ready = this.prepared.filter((p) => p.done && p.text.trim());
    const i = matchPrepared(said, ready.map((p) => p.question));
    if (i < 0) return false;
    const p = ready[i];
    this.counts.preparedUsed++;
    this.dropPrepared();
    this.cancelCurrent();
    const s: Suggestion = { id: ++this.counter, text: p.text, status: 'done', searched: false, done: true, trigger: 'auto', firstTokenMs: 0, prepared: true, question: said.slice(0, LIMITS.lineChars) };
    this.o.emit(s);
    this.prepare(p.text);
    return true;
  }

  /** Write answers to the questions this answer predicts, in the background. */
  private prepare(answer: string): void {
    this.dropPrepared();
    if (this.o.refreshContext) return;
    if (this.stopped || this.o.autoSuggest === 'off' || !this.o.prefetch || this.tier !== 'fast') return;
    const questions = parseSuggestion(answer).next.slice(0, MAX_PREPARED);
    const lines = this.lines();
    for (const question of questions) {
      const p: Prepared = { question, text: '', done: false, abort: new AbortController() };
      this.prepared.push(p);
      const asked = [...lines, { source: 'them' as const, text: question.slice(0, LIMITS.lineChars), at: Date.now() }].slice(-LIMITS.suggestLines);
      suggest({ ...this.base(), webSearch: false, trigger: 'prefetch', lines: asked }, (e) => {
        if (e.type === 'delta') p.text += e.text;
        else if (e.type === 'reset') p.text = '';
        else if (e.type === 'error') p.text = '';
      }, p.abort.signal)
        .then(() => {
          p.done = true;
          if (p.text.trim()) this.counts.preparedMade++;
        })
        .catch(() => { p.text = ''; p.done = true; }); // a missing prepared answer just means a normal one later
    }
  }

  private async run(trigger: 'auto' | 'manual', request: AskRequest = {}, statement = false): Promise<void> {
    if (this.stopped) return;
    let profileRevision: string;
    try { profileRevision = await this.refreshContext(); } catch { return; }
    if (this.stopped) return;
    this.dropPrepared();
    const lines = this.lines();
    const ask = (request.ask ?? '').trim().slice(0, LIMITS.askChars);
    if (lines.length === 0 && !ask && !request.screen) return;

    this.cancelCurrent(); // a newer question replaces the old suggestion
    this.counts.answers++;
    const id = ++this.counter;
    const contextVersion = this.contextVersion;
    const abort = new AbortController();
    // The line being answered: the other side's latest sentence (a typed request says what it answers instead).
    const question = ask ? undefined : [...lines].reverse().find((l) => l.source === 'them')?.text;
    const s: Suggestion = {
      id, text: '', status: 'thinking', searched: false, done: false, trigger,
      ...(ask ? { ask } : {}), ...(request.screen ? { screen: true } : {}), ...(question ? { question } : {}),
    };
    const close = () => {
      if (s.done) return;
      s.done = true;
      s.status = 'done';
      s.superseded = true;
      this.o.emit(this.view(s));
    };
    this.current = { id, abort, close, statement };
    const isCurrent = () => this.current?.id === id;
    let lastEmit = 0;
    const emit = (force = false) => {
      if (!isCurrent()) return;
      const now = Date.now();
      if (!force && now - lastEmit < 40) return;
      lastEmit = now;
      this.o.emit(this.view(s));
    };
    emit(true);

    const onEvent = (e: SuggestEvent) => {
      switch (e.type) {
        case 'status':
          s.status = e.status;
          return emit(true);
        case 'delta':
          s.text += e.text;
          s.status = 'writing';
          return emit();
        case 'reset':
          s.text = '';
          return emit(true);
        case 'searched':
          s.searched = true;
          return emit(true);
        case 'done':
          s.firstTokenMs = e.firstTokenMs;
          if (e.refused) s.error = 'No suggestion for this one.';
          return;
        case 'error':
          s.error = e.message;
          return;
      }
    };

    try {
      await suggest({ ...this.base(), trigger, lines, ask, ...(request.screen ? { screen: request.screen } : {}) }, onEvent, abort.signal);
      if (this.o.refreshContext && (await this.o.refreshContext()).revision !== profileRevision) { s.text = ''; s.superseded = true; s.error = 'Profile or privacy choices changed. Request a new answer using current information.'; }
    } catch (e) {
      if (isAbort(e) || !isCurrent()) return; // closed by whoever cancelled it
      s.error = e instanceof ServiceError ? e.message : 'Something went wrong. Try again.';
    }
    if (!isCurrent()) return;
    this.current = undefined;
    if (trigger === 'auto') this.lastAutoAt = Date.now();
    s.done = true;
    s.status = 'done';
    const shown = this.view(s);
    const note = wordsOf(noteOf(shown.text));
    if (note.length) this.notesShown.push(new Set(note));
    this.o.emit(shown);
    // Typed requests ("recap", "what's on screen") don't predict the conversation; answers to it do.
    if (!s.error && !ask && !request.screen && contextVersion === this.contextVersion) this.prepare(s.text);
  }
}
