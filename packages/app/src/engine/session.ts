/**
 * A listening session: two speech streams (me / them), live suggestions, and the saved transcript.
 * Where the call is kept is the host's business (CallStore): SQLite and a Markdown file on the desktop,
 * IndexedDB in the browser app.
 */
import type { Mode } from '@clariprompt/shared/modes';
import { transcriptMarkdown, type TranscriptLabels } from '@clariprompt/shared/transcript';
import type {
  AnswerStyle,
  AutoSuggest,
  CallSummary,
  EchoStatus,
  LiveNotes,
  LiveSnapshot,
  ProDepth,
  Profile,
  Source,
  StreamHealth,
  Suggestion,
  Tier,
  TranscriptLineView,
  TranscriptUpdate,
  TranslationUpdate,
} from '@clariprompt/shared/types';
import type { CallLanguage, TranslateLanguage } from '@clariprompt/shared/languages';
import { EchoGuard } from './echo-guard';
import { echoPrefix, isEcho, isEchoedOpening } from './echo-text';
import { callStats } from './features';
import { NotesTaker, type NotedLine } from './notes';
import { rmsOf } from './silence-gate';
import { SpeechStream } from './speech';
import { Suggester, type AskRequest, type TranscriptLine } from './suggester';
import { summarizeCall } from './summary';
import { Translator } from './translator';
import { dropLeadingWords, wordsOf } from '@clariprompt/shared/text';

/** A call as it is saved to History. Saved repeatedly while the call runs (same id), then once at the end. */
export interface CallRecord {
  id: string;
  startedAt: number;
  endedAt: number;
  profileId: string | null;
  profileName: string | null;
  mode: Mode | null;
  context: string;
  /** Who the call was with, as the user entered it ('' = not given). */
  counterpart: string;
  transcript: TranscriptLine[];
  suggestions: { at: number; text: string }[];
  notes: LiveNotes | null;
  /** Where the readable transcript went (desktop: a Markdown file), or null. */
  file: string | null;
}

export interface CallStore {
  saveCall(call: CallRecord): void | Promise<void>;
  /** End of the call: keep a readable copy of the transcript. Returns where it went, or null. */
  writeTranscript(startedAt: Date, markdown: string): string | null | Promise<string | null>;
  setSummary(callId: string, summary: CallSummary, file: string | null): void | Promise<void>;
}

export interface SessionEvents {
  onUpdate(u: TranscriptUpdate): void;
  onSuggestion(s: Suggestion): void;
  onNotes(n: LiveNotes): void;
  onError(message: string): void;
  /** Non-fatal information, e.g. credits running low. */
  onNotice(message: string): void;
  /** A line from the other side in the user's own language (only when translation is on). */
  onTranslation?(t: TranslationUpdate): void;
  /** One side's live transcript is reconnecting, live again, or has stopped (see reconnect()). */
  onStream?(h: StreamHealth): void;
  /** The user is on speakers (the mic hears the call), or no longer; and whether they dismissed the banner. */
  onEcho?(e: EchoStatus): void;
}

export interface SuggestConfig {
  refreshContext?: () => Promise<{ profile: Profile; memory: string; revision: string }>;
  tier: Tier;
  profile: Profile;
  context: string;
  webSearch: boolean;
  answerStyle: AnswerStyle;
  voiceProfile: string;
  liveNotes: boolean;
  /** Notes from earlier calls with the same person ('' = none). */
  memory?: string;
  /** Prepare answers to predicted questions (Fast only). */
  prefetch?: boolean;
  /** Notes and summary in this language ('' = the call's language). */
  writeIn?: string;
  /** When answers appear by themselves (default 'turn'). */
  autoSuggest?: AutoSuggest;
}

/** How a call is heard, independent of suggestions. */
export interface ListenOptions {
  sessionOnly?: boolean;
  context?: string;
  /** Panel mode: tell voices apart on the "them" side. */
  diarize?: boolean;
  /** Move this account's live call here from another device. */
  takeover?: boolean;
  language?: CallLanguage;
  /** Also show the other side's words in this language. */
  translateTo?: TranslateLanguage | '';
  /** Who the call is with (saved with the call, so later calls with them can recall it). */
  counterpart?: string;
  /** Transcript-only calls (no profile): keep running notes anyway. */
  liveNotes?: boolean;
  /** Transcript-only calls: how a summary is written, and in which language ('' = the call's). */
  answerStyle?: AnswerStyle;
  voiceProfile?: string;
  writeIn?: string;
  /** Words for the readable transcript, in the user's language (English by default). */
  labels?: TranscriptLabels;
}

interface Recent {
  id: string;
  source: Source;
  text: string;
  words: string[];
  at: number;
  speaker?: number;
  /** When its final text arrived: about when it ended. A long line still echoes at its end. */
  heardAt: number;
}

const ECHO_WINDOW_MS = 10_000;
// Echoes thrown away from the transcript before the user counts as being on speakers. One could be chance
// (the user repeating what they heard); two close together means the mic hears the speakers.
const ECHO_PROOF_HITS = 2;
const ECHO_PROOF_MS = 120_000;
// Saves during the call are batched: each one rewrites the whole call, so not after every sentence.
const SAVE_EVERY_MS = 2_000;
// Words in any script: the echo check must work for Arabic, Hindi, Chinese… not only a–z.
const words = (t: string) => wordsOf(t);

export class LiveSession {
  private readonly streams: Record<Source, SpeechStream>;
  private readonly utterances = new Map<string, TranscriptLine>();
  private readonly suggestions: { at: number; text: string }[] = [];
  private readonly startedAt = new Date();
  /** Groups this call's usage on the server (credits per call). */
  readonly sessionRef = crypto.randomUUID();
  private readonly suggester?: Suggester;
  private readonly notesTaker?: NotesTaker;
  private readonly translator?: Translator;
  private readonly counterpart: string;
  private readonly language: CallLanguage;
  private lastSuggestion: Suggestion | null = null;
  private profileRevision: string | null = null;
  private async refreshProfile(): Promise<{ profile: Profile; memory: string; revision: string }> {
    if (!this.suggest?.refreshContext) throw Error('No live profile context is available.');
    const next = await this.suggest.refreshContext();
    if (this.profileRevision !== null && next.revision !== this.profileRevision) {
      this.suggestions.length = 0; this.lastSuggestion = null; this.notesTaker?.invalidate();
    }
    this.profileRevision = next.revision; this.suggest.profile = next.profile; this.suggest.memory = next.memory;
    return next;
  }
  private savedFile: string | null = null;
  private readonly callId = crypto.randomUUID();
  private saved = false; // the call is in History
  private recent: Recent[] = [];
  private saveTimer?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private endedAt: number | null = null;
  private readonly listen: ListenOptions;
  private readonly health: Record<Source, StreamHealth> = { me: { source: 'me', state: 'live' }, them: { source: 'them', state: 'live' } };
  private readonly echoGuard = new EchoGuard();
  private echoHits: number[] = [];
  private echo: EchoStatus = { speakers: false, dismissed: false };
  private everSpeakers = false;

  constructor(
    private readonly events: SessionEvents,
    private readonly store: CallStore,
    private readonly suggest?: SuggestConfig,
    listen: ListenOptions = {},
  ) {
    const { diarize = false, takeover = false, language = 'en', translateTo = '' } = listen;
    this.listen = listen;
    this.counterpart = (listen.counterpart ?? '').trim().slice(0, 120);
    this.language = language;
    const getTranscript = () => this.transcript();
    const getNotedLines = (): NotedLine[] =>
      [...this.utterances.entries()].map(([id, l]) => ({ ...l, id })).sort((a, b) => a.at - b.at);
    if (translateTo) {
      this.translator = new Translator({
        target: translateTo,
        sessionRef: this.sessionRef,
        emit: (t) => events.onTranslation?.(t),
        onNotice: events.onNotice,
      });
    }
    if (suggest) {
      this.suggester = new Suggester({
        ...suggest,
        refreshContext: suggest.refreshContext ? () => this.refreshProfile() : undefined,
        callLanguage: language,
        sessionRef: this.sessionRef,
        getTranscript,
        emit: (s) => {
          const final = s.text.trim();
          if (s.done && final && !s.superseded && !/SAY:\s*—\s*$/.test(final)) {
            this.suggestions.push({ at: Date.now(), text: final });
          }
          if (!this.lastSuggestion || s.id >= this.lastSuggestion.id) this.lastSuggestion = s;
          if (s.done) this.checkpoint();
          events.onSuggestion(s);
        },
      });
    }
    if (!listen.sessionOnly && (suggest ? suggest.liveNotes : listen.liveNotes)) {
      this.notesTaker = new NotesTaker({
        mode: suggest?.profile.mode ?? 'custom',
        context: suggest?.context ?? listen.context ?? '',
        memory: suggest ? [(suggest.memory || '').slice(0, 5000), suggest.profile.brain ? 'PROFILE FACTS:\n' + suggest.profile.brain.slice(0, 2900) : ''].filter(Boolean).join('\n\n') : undefined,
        refreshMemory: suggest?.refreshContext ? async () => { const next = await this.refreshProfile(); return { memory: [next.memory.slice(0, 5000), next.profile.brain.slice(0, 2900)].filter(Boolean).join('\n\n'), revision: next.revision }; } : undefined,
        sessionRef: this.sessionRef,
        getTranscript: getNotedLines,
        callLanguage: language,
        writeIn: suggest?.writeIn ?? listen.writeIn ?? '',
        emit: (n) => { events.onNotes(n); this.checkpoint(); },
      });
    }
    const onUpdate = (update: TranscriptUpdate) => {
      const u = this.filterEcho(update);
      if (!u) return;
      if (u.final) this.checkpoint();
      this.events.onUpdate(u);
      // The user started answering: no need for a pending automatic answer. Without headphones the mic also
      // picks up the other side, so words that echo what they just said don't count as the user speaking.
      if (u.source === 'me' && u.text && !u.final && !this.echoesThem(u.text)) this.suggester?.onMeSpeaking();
      if (u.source === 'them' && u.text) {
        if (u.final) {
          this.suggester?.onThemFinal(u.text);
          this.translator?.add(u.id, u.text);
        } else this.suggester?.onThemSpeaking(u.text);
      }
    };
    // Silence is skipped before it is sent: transcription is billed per second of audio.
    const common = { sessionRef: this.sessionRef, purpose: 'call' as const, takeover, skipSilence: true, language };
    const status = (source: Source) => (state: StreamHealth['state'], message?: string) => this.setHealth({ source, state, ...(message ? { message } : {}) });
    this.streams = {
      me: new SpeechStream('me', onUpdate, events.onError, { ...common, onNotice: events.onNotice, onStatus: status('me') }),
      them: new SpeechStream('them', onUpdate, events.onError, { ...common, diarize, onStatus: status('them') }),
    };
  }

  /** Record a side's transcript health; screens hear about changes only. */
  private setHealth(h: StreamHealth): void {
    const prev = this.health[h.source];
    this.health[h.source] = h;
    if (prev.state !== h.state || prev.message !== h.message) this.events.onStream?.(h);
  }

  /** This call's id in History. */
  get id(): string {
    return this.callId;
  }
  get sessionOnly(): boolean { return this.listen.sessionOnly === true; }

  /** Sides whose transcript is not live right now. */
  streamHealth(): StreamHealth[] {
    return Object.values(this.health).filter((h) => h.state !== 'live');
  }

  /**
   * Start stopped transcripts again (the Reconnect button). `takeover` moves the account's live call here
   * from another device. Rejects with the reason when it still can't connect.
   */
  async reconnect(takeover = false): Promise<void> {
    if (this.stopped) throw new Error('Listening has stopped.');
    for (const source of ['me', 'them'] as const) {
      const stream = this.streams[source];
      if (!stream.isStopped) continue;
      this.setHealth({ source, state: 'reconnecting' });
      try {
        await stream.restart(takeover);
        this.setHealth({ source, state: 'live' });
      } catch (e) {
        this.setHealth({ source, state: 'stopped', message: e instanceof Error ? e.message : String(e) });
        throw e;
      }
    }
  }

  /** True when mic words are (mostly) what the other side said in the last few seconds. */
  private echoesThem(text: string): boolean {
    const w = words(text);
    const now = Date.now();
    return this.recent.some((r) => r.source === 'them' && now - r.at < ECHO_WINDOW_MS + 30_000 && isEcho(w, r.words));
  }

  /** The other side's recent words, oldest first: an echo can run across two of their lines. */
  private heardWords(): string[] {
    return this.recent.filter((r) => r.source === 'them').sort((a, b) => a.at - b.at).flatMap((r) => r.words);
  }

  /** True when a mic line is wholly the other side's words coming back through the speakers. */
  private wholeEcho(w: string[], at: number): boolean {
    // Their words in order and then more: the user answering straight after, not all echo (the share of
    // shared words alone would throw away a reply that reuses the question's words).
    const k = echoPrefix(w, this.heardWords());
    if (k > 0) return k === w.length;
    return this.recent.some((r) => r.source === 'them' && (isEcho(w, r.words) || isEchoedOpening(w, r.words, r.at - at)));
  }

  /**
   * Records final utterances and keeps the other side's voice out of the user's lines. A mic line that is all
   * echo is dropped; one that starts with the echo and then has the user's reply keeps only the reply. Their
   * line can arrive after the mic copy, so recent mic lines are checked again when it does. Returns the
   * update to pass on (maybe shortened), or null if it was swallowed.
   */
  private filterEcho(u: TranscriptUpdate): TranscriptUpdate | null {
    if (!u.final || !u.text) return u;
    const now = Date.now();
    this.recent = this.recent.filter((r) => now - r.heardAt < ECHO_WINDOW_MS);
    if (u.source === 'me') {
      const w = words(u.text);
      if (this.wholeEcho(w, u.at)) {
        this.events.onUpdate({ ...u, text: '' }); // retract the interim line in the UI
        this.echoSeen();
        return null;
      }
      const k = echoPrefix(w, this.heardWords());
      if (k > 0) {
        u = { ...u, text: dropLeadingWords(u.text, k) };
        this.echoSeen();
      }
    } else {
      this.recent.push({ id: u.id, source: u.source, text: u.text, words: words(u.text), at: u.at, speaker: u.speaker, heardAt: now });
      for (const r of this.recent.filter((x) => x.source === 'me')) {
        if (this.wholeEcho(r.words, r.at)) {
          this.utterances.delete(r.id);
          this.recent = this.recent.filter((x) => x !== r);
          this.events.onUpdate({ id: r.id, source: 'me', text: '', final: true, at: r.at });
          this.echoSeen();
          continue;
        }
        const k = echoPrefix(r.words, this.heardWords());
        if (k === 0) continue;
        r.text = dropLeadingWords(r.text, k);
        r.words = words(r.text);
        this.utterances.set(r.id, { source: 'me', text: r.text, at: r.at, speaker: r.speaker });
        this.events.onUpdate({ id: r.id, source: 'me', text: r.text, final: true, at: r.at });
        this.echoSeen();
      }
      this.utterances.set(u.id, { source: u.source, text: u.text, at: u.at, speaker: u.speaker });
      return u;
    }
    this.recent.push({ id: u.id, source: u.source, text: u.text, words: words(u.text), at: u.at, speaker: u.speaker, heardAt: now });
    this.utterances.set(u.id, { source: u.source, text: u.text, at: u.at, speaker: u.speaker });
    return u;
  }

  async start(): Promise<void> {
    try {
      await Promise.all([this.streams.me.open(), this.streams.them.open()]);
    } catch (e) {
      await this.closeStreams();
      throw e;
    }
    void this.suggester?.warm();
    this.notesTaker?.start();
  }

  /** Finalized utterances reach History within a couple of seconds, so a crash loses almost nothing. */
  private checkpoint(): void {
    if (this.stopped || this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      void this.save();
    }, SAVE_EVERY_MS);
  }

  private async save(): Promise<void> {
    if (this.listen.sessionOnly) return;
    if (!this.utterances.size) return;
    try {
      await this.store.saveCall({
        id: this.callId, startedAt: this.startedAt.getTime(), endedAt: this.endedAt ?? Date.now(),
        profileId: this.suggest?.profile.id ?? null, profileName: this.suggest?.profile.name ?? null,
        mode: this.suggest?.profile.mode ?? null, context: this.suggest?.context.trim() ?? this.listen.context?.trim() ?? '', counterpart: this.counterpart,
        transcript: this.transcript(), suggestions: this.suggestions, notes: this.notesTaker?.current() ?? null, file: this.savedFile,
      });
      this.saved = true;
    } catch (error) { this.events.onError(`Could not save call history: ${error instanceof Error ? error.message : String(error)}`); }
  }

  /** Final utterances in order. */
  transcript(): TranscriptLine[] {
    return [...this.utterances.values()].sort((a, b) => a.at - b.at);
  }

  /** State for a window that opens mid-call (the overlay). */
  snapshot(): Omit<LiveSnapshot, 'running' | 'tier'> {
    const lines: TranscriptLineView[] = [...this.utterances.entries()]
      .sort((a, b) => a[1].at - b[1].at)
      .slice(-6)
      .map(([id, l]) => ({ id, source: l.source, text: l.text, final: true, speaker: l.speaker }));
    return {
      hasProfile: !!this.suggest,
      lines,
      suggestion: this.lastSuggestion,
      notes: this.notesTaker?.current() ?? null,
      translations: this.translator?.current() ?? {},
      streams: this.streamHealth(),
    };
  }

  /** Seconds of audio sent and skipped (silence, and speaker echo held back on the mic), both streams together. */
  audioUsage(): { sentSeconds: number; skippedSeconds: number; echoSkippedSeconds: number } {
    const me = this.streams.me.usage();
    const them = this.streams.them.usage();
    return { sentSeconds: me.sentSeconds + them.sentSeconds, skippedSeconds: me.skippedSeconds + them.skippedSeconds, echoSkippedSeconds: me.echoSkippedSeconds };
  }

  /** After the call: summary, saved to history and the transcript file. */
  async summarize(tier: Tier = 'fast', depth: ProDepth = 'thorough'): Promise<CallSummary> {
    if (this.listen.sessionOnly) throw new Error('Session-only calls do not create saved summaries.');
    if (this.suggest?.refreshContext) await this.refreshProfile();
    const lines = this.transcript();
    if (lines.length < 2) throw new Error('Not enough was said for a summary.');
    // Transcript-only calls are summarized without a knowledge base.
    const profile: Profile = this.suggest?.profile ?? {
      id: '', name: 'Call', mode: 'custom', brain: '', conflicts: [], gaps: [], organizedAt: null, createdAt: this.startedAt.getTime(),
    };
    const summary = await summarizeCall({
      profile,
      context: this.suggest?.context ?? this.listen.context ?? '',
      lines,
      notes: this.notesTaker?.current() ?? null,
      suggestions: this.suggestions,
      style: this.suggest?.answerStyle ?? this.listen.answerStyle ?? 'simple',
      voice: this.suggest?.voiceProfile ?? this.listen.voiceProfile ?? '',
      tier,
      depth,
      sessionRef: this.sessionRef,
      callLanguage: this.language,
      writeIn: this.suggest?.writeIn ?? this.listen.writeIn ?? '',
    });
    if (this.saved) await this.store.setSummary(this.callId, summary, this.savedFile);
    return summary;
  }

  audio(source: Source, pcm: Uint8Array): void {
    const now = Date.now();
    const level = rmsOf(pcm);
    if (source === 'them') {
      this.echoGuard.farChunk(level, now);
      this.streams.them.send(pcm);
      return;
    }
    const { minLevel, echoGone } = this.echoGuard.micChunk(level, pcm.byteLength / 32, now);
    this.streams.me.send(pcm, minLevel);
    // Headphones plugged in, or the speakers turned off: nothing to hold back any more.
    if (echoGone) this.setSpeakers(false);
  }

  /** The speakers banner: the user connected headphones, or chose to carry on (the echo guard stays on). */
  echoAction(action: 'headphones' | 'ignore'): void {
    if (action === 'ignore') {
      this.echo = { ...this.echo, dismissed: true };
      this.events.onEcho?.(this.echo);
    } else this.setSpeakers(false);
  }

  /** Echo seen in the transcript: twice within two minutes means the user is on speakers. */
  private echoSeen(): void {
    const now = Date.now();
    this.echoHits = [...this.echoHits.filter((t) => now - t < ECHO_PROOF_MS), now];
    if (this.echoHits.length >= ECHO_PROOF_HITS) this.setSpeakers(true);
  }

  private setSpeakers(on: boolean): void {
    if (on) this.echoGuard.activate();
    else {
      this.echoGuard.deactivate();
      this.echoHits = [];
    }
    if (on) this.everSpeakers = true;
    if (this.echo.speakers === on) return;
    this.echo = { ...this.echo, speakers: on };
    this.events.onEcho?.(this.echo);
  }

  /** The hotkey, a quick action, or a typed request (optionally with a screenshot). */
  suggestNow(request?: AskRequest): void {
    this.suggester?.suggestNow(request);
  }

  setTier(tier: Tier): void {
    this.suggester?.setTier(tier);
  }

  /** Close both streams and save the call. Returns where it was saved (file path or call id), or null if nothing was said. */
  async stop(): Promise<string | null> {
    // Final speech results are still saved while streams drain, but cannot restart paid suggestions.
    this.stopped = true;
    this.suggester?.stop();
    this.notesTaker?.stop();
    this.translator?.stop();
    await this.closeStreams();
    this.endedAt = Date.now();
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    this.reportStats();
    if (this.listen.sessionOnly) {
      this.utterances.clear(); this.suggestions.length = 0; this.lastSuggestion = null;
      this.translator?.clear(); this.recent = [];
      if (this.suggest) { this.suggest.context = ''; this.suggest.profile = { ...this.suggest.profile, brain: '' }; this.suggest.memory = ''; }
      this.listen.context = '';
      return null;
    }
    if (this.utterances.size === 0) return null;

    const markdown = transcriptMarkdown(
      {
        startedAt: this.startedAt.getTime(),
        profileName: this.suggest?.profile.name ?? null,
        mode: this.suggest?.profile.mode ?? null,
        context: this.suggest?.context ?? '',
        counterpart: this.counterpart,
        transcript: this.transcript(),
        suggestions: this.suggestions,
      },
      this.listen.labels,
    );
    this.savedFile = await this.store.writeTranscript(this.startedAt, markdown);
    await this.save();
    // The last stretch of the call reaches the notes in the background, then History is updated once more.
    if (this.notesTaker) void this.notesTaker.update(true).then((changed) => (changed ? this.save() : undefined));
    return this.savedFile ?? this.callId;
  }

  /** Counts for cost measurement (no words, no audio), once per call. Best effort: never holds up stopping. */
  private reportStats(): void {
    const audio = this.audioUsage();
    if (audio.sentSeconds <= 0) return;
    const answers = this.suggester?.stats() ?? { answers: 0, preparedMade: 0, preparedUsed: 0 };
    const round = (n: number) => Math.round(n * 10) / 10;
    void callStats({
      sessionRef: this.sessionRef,
      seconds: round(((this.endedAt ?? Date.now()) - this.startedAt.getTime()) / 1000),
      sentSeconds: round(audio.sentSeconds),
      skippedSeconds: round(Math.max(0, audio.skippedSeconds)),
      echoSkippedSeconds: round(audio.echoSkippedSeconds),
      speakers: this.everSpeakers,
      ...answers,
    }).catch(() => {});
  }

  private async closeStreams(): Promise<void> {
    await Promise.all([this.streams.me.close(), this.streams.them.close()]);
  }
}
