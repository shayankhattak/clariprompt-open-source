/**
 * What the screens need from whatever is hosting them, as `window.clariprompt`.
 *   Desktop app: Electron's preload script forwards each call to the main process.
 *   Browser app: implemented in the page itself (apps/web/src/app).
 * The screens never talk to the network, storage or windows directly.
 */
import type { Mode } from '@clariprompt/shared/modes';
import type { PracticeKind } from '@clariprompt/shared/practice';
import type { IntegrationResult, IntegrationsPatch, IntegrationsView, IntegrationTarget } from '@clariprompt/shared/integrations';
import type { VoiceStyleApi } from './engine/voice-style';
import { t } from './i18n';
import type { DraftStore, FeedbackDetails, FeedbackInput, FeedbackItem, Screenshot } from '@clariprompt/shared/feedback';
import type { ReleaseState } from '@clariprompt/shared/release-notes';
import type { PublicServiceStatus } from '@clariprompt/shared/service-status';
import type { BookingSettings } from '@clariprompt/shared/scheduling';
import type { WorkflowAction, WorkflowState, SchedulerState } from '@clariprompt/shared/workflow';
import type { CalendarsApi } from '@clariprompt/shared/calendars';
import type { IntakeAction, IntakeBundle, IntakeSession, UsePolicy } from '@clariprompt/shared/intake';
import type {
  AccountState,
  AppSettings,
  CallDetail,
  CallListItem,
  CallListOptions,
  CallPatch,
  CallSummary,
  EchoStatus,
  HotkeyAction,
  HotkeyStatus,
  LiveNotes,
  LiveSnapshot,
  LibraryItem,
  Note,
  OverlayStyle,
  Profile,
  Source,
  StartOptions,
  StreamHealth,
  Suggestion,
  Tier,
  TranscriptUpdate,
  TranslationUpdate,
} from '@clariprompt/shared/types';

export type WebPage = 'plans' | 'topup' | 'manage' | 'help' | 'consent' | 'report' | 'privacy' | 'terms' | 'download' | 'status';

export interface Health {
  account: AccountState;
  hideFromShare: boolean;
  tier: Tier;
}

/** What differs between hosts. The screens adapt their wording and hide what a host can't do. */
export interface Platform {
  /** Device-owned workspace with personal provider keys and no hosted account. */
  local?: boolean;
  kind: 'desktop' | 'web';
  /** False in the Store client: checkout and purchase navigation stay on the website. */
  payments?: boolean;
  /** Live calls work here (the browser app needs Chrome or Edge on a computer). */
  live: boolean;
  /** A small always-on-top window is available. */
  floating: boolean;
  /** Answers can look at the user's screen (desktop: a screenshot taken on request). */
  screen?: boolean;
}

/** A request typed or picked during a call. */
export interface AskOptions {
  ask?: string;
  /** Include a screenshot of the screen the pointer is on. */
  screen?: boolean;
}

type Off = () => void;

/** Automatic updates of the installed desktop app. */
export interface UpdateState {
  channel?: 'store' | 'installer' | 'manual';
  currentVersion?: string;
  progress?: number;
  checkedAt?: number;
  /** False in development and in builds published without an update feed: the download page is the way to update. */
  supported: boolean;
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error';
  /** The version being downloaded or ready to install. */
  version?: string;
  /** Builds that can't update themselves (unsigned installer): a newer release to download from the website. */
  available?: string;
}

export interface ClariPromptApi {
  providers?: import('@clariprompt/shared/providers').ProvidersApi;
  workspace?: import('./engine/workspace').ProfessionalWorkspaceApi;
  followUps?: import('@clariprompt/shared/follow-ups').FollowUpsApi;
  calendars?: CalendarsApi;
  workflow?: {
    get(): Promise<WorkflowState>;
    act(action: WorkflowAction): Promise<WorkflowState>;
    scheduler(): Promise<SchedulerState>;
    configure(settings: BookingSettings): Promise<void>;
    sync(): Promise<SchedulerState>;
    disconnect(): Promise<void>;
    cancelBooking(id: string): Promise<void>;
    openUrl(url: string): Promise<void>;
  };
  feedback: {
    diagnostics(): Promise<FeedbackDetails>; submit(input: FeedbackInput): Promise<{ id: string }>;
    draft: DraftStore;
    list(before?: string): Promise<{ items: FeedbackItem[]; next: string | null }>;
    screenshot(id: string): Promise<Screenshot>;
  };
  releases?: { state(): Promise<ReleaseState>; dismiss(version: string): Promise<void> };
  serviceStatus: { get(): Promise<PublicServiceStatus> };
  voiceStyle: VoiceStyleApi;
  platform: Platform;
  reportSelftest(result: unknown): void;
  account: {
    /** Browser Google redirect flow. Desktop clients retain their existing email-code sign-in. */
    google?: {
      available():Promise<boolean>;
      pending():Promise<{email:string}>;
      start():void;
      verify(code:string):Promise<AccountState>;
    };
    state(): Promise<AccountState>;
    requestCode(email: string): Promise<void>;
    verify(email: string, code: string): Promise<AccountState>;
    signOut(): Promise<AccountState>;
    /** Record that the user will tell call participants and get their agreement (see @clariprompt/shared/consent). */
    acknowledgeConsent(version: number): Promise<AccountState>;
    onChanged(cb: (s: AccountState) => void): Off;
  };
  /** Desktop only: the app updates itself. Absent in the browser, which is always current. */
  updates?: {
    state(): Promise<UpdateState>;
    /** Look for an update now. */
    check(): Promise<UpdateState>;
    /** Store: open this app's Store page. Signed installer: restart into a downloaded update. */
    install(): Promise<void>;
    onState(cb: (s: UpdateState) => void): Off;
  };
  web: {
    /** Open a ClariPrompt web page (pricing, credits, account, help, privacy, terms). */
    open(page: WebPage): Promise<void>;
  };
  settings: {
    get(): Promise<AppSettings>;
    set(patch: Partial<AppSettings>): Promise<AppSettings>;
  };
  window: {
    setAlwaysOnTop(on: boolean): Promise<void>;
    showMain(): Promise<void>;
  };
  health: {
    check(): Promise<Health>;
  };
  overlay: {
    setOpacity(v: number): Promise<void>;
    toggle(): Promise<void>;
    hide(): Promise<void>;
    visible(): Promise<boolean>;
    setStyle(style: OverlayStyle): Promise<AppSettings>;
    onStyle(cb: (style: OverlayStyle) => void): Off;
    recenter(): Promise<void>;
    /** Under-camera strip: true while the pointer is over its controls (otherwise clicks pass through). */
    setInteractive(on: boolean): void;
  };
  live: {
    /** profileId: '' = transcript only (no suggestions). */
    start(profileId: string, context: string, options?: StartOptions): Promise<void>;
    suggestNow(): void;
    /** A typed request or quick action, optionally looking at the screen. Errors (e.g. no screenshot) reject. */
    ask(o: AskOptions): Promise<void>;
    onTranslation(cb: (t: TranslationUpdate) => void): Off;
    /** Desktop: the user clicked a "call detected" notification for this meeting app. */
    onMeeting?(cb: (app: string) => void): Off;
    /** Desktop: the call window of the running call closed (offer to stop listening). */
    onMeetingEnded?(cb: (app: string) => void): Off;
    setTier(tier: Tier): Promise<AppSettings>;
    snapshot(): Promise<LiveSnapshot>;
    summarize(tier?: Tier): Promise<CallSummary>;
    requestStop(): void;
    onRequestStop(cb: () => void): Off;
    onNotes(cb: (n: LiveNotes) => void): Off;
    onState(cb: (running: boolean) => void): Off;
    onTier(cb: (t: Tier) => void): Off;
    onToggle(cb: () => void): Off;
    onSuggestion(cb: (s: Suggestion) => void): Off;
    /** Where the call was saved, or null when nothing was said. */
    stop(): Promise<string | null>;
    sendAudio(source: Source, pcm: ArrayBuffer): void;
    onUpdate(cb: (u: TranscriptUpdate) => void): Off;
    onError(cb: (message: string) => void): Off;
    onNotice(cb: (message: string) => void): Off;
    /** One side's transcript is reconnecting, live again, or stopped (then reconnect() can start it again). */
    onStream(cb: (h: StreamHealth) => void): Off;
    /** Start stopped transcripts again; `takeover` moves the account's live call here from another device. */
    reconnect(takeover?: boolean): Promise<void>;
    /** The user is on speakers (or not any more): show or hide the headphones banner. */
    onEcho(cb: (e: EchoStatus) => void): Off;
    /** The headphones banner: headphones were connected, or the user carries on without them. */
    echo(action: 'headphones' | 'ignore'): Promise<void>;
  };
  practice: {
    questions(o: { profileId: string; tier: Tier; n: number; kind: PracticeKind; jobDescription: string; avoid?: string[] }): Promise<string[]>;
    /** Raw "SCORE / GOOD / IMPROVE / BETTER ANSWER" text; parse with parseFeedback. */
    feedback(o: { profileId: string; tier: Tier; kind: PracticeKind; question: string; answer: string; jobDescription: string }): Promise<string>;
    listenStart(): Promise<void>;
    sendAudio(pcm: ArrayBuffer): void;
    /** Stops listening and returns the full spoken answer. */
    listenStop(): Promise<string>;
    onUpdate(cb: (u: TranscriptUpdate) => void): Off;
    onError(cb: (message: string) => void): Off;
  };
  intake?: {
    /** Reads without writing once the profile has been migrated to intake storage. */
    read(profileId: string): Promise<IntakeBundle>;
    act(profileId: string, action: IntakeAction): Promise<IntakeBundle>;
    /** Session-only actions (answer/review autosave, claim, finish…) without loading or rewriting the sources. */
    actSession?(profileId: string, action: IntakeAction): Promise<IntakeSession>;
    saveDraft(profileId: string, text: string, expectedRevision: number): Promise<IntakeSession>;
    organize(profileId: string): Promise<IntakeBundle>;
    addFiles(profileId: string, policy: UsePolicy): Promise<{ bundle: IntakeBundle; skipped: string[] }>;
  };
  profiles: {
    list(): Promise<Profile[]>;
    create(mode: Mode, name: string): Promise<Profile>;
    /** `mode` changes the call type; the knowledge base is kept as it is. */
    update(id: string, patch: { name?: string; brain?: string; mode?: Mode }): Promise<Profile>;
    /** A copy with the same knowledge base and notes, under a new name. */
    duplicate(id: string, name: string): Promise<Profile>;
    remove(id: string): Promise<void>;
    organize(id: string): Promise<Profile>;
  };
  calls: {
    list(query: string, options?: CallListOptions): Promise<CallListItem[]>;
    get(id: string): Promise<CallDetail>;
    /** Rename a call or change who it was with. */
    update(id: string, patch: CallPatch): Promise<CallDetail>;
    remove(id: string): Promise<void>;
    summarize(id: string, tier?: Tier): Promise<CallSummary>;
    /** Desktop: reveal the transcript file. Browser app: download it. */
    showFile(id: string): Promise<void>;
    /** Save the call (summary, actions, coaching, transcript) as a Markdown document the user picks a place for. */
    exportMarkdown(id: string): Promise<boolean>;
    /** People and companies of earlier calls, most recent first (for "Who is this call with?"). */
    counterparts(): Promise<string[]>;
  };
  /** My info: things entered once and reused in many profiles (each profile keeps a linked copy as a note). */
  library: {
    list(): Promise<LibraryItem[]>;
    /** `slot` names the guided question it answers ('interview.cv'), so new profiles can offer it. */
    create(slot: string | null, content: string): Promise<LibraryItem>;
    /** New text; every profile using it gets it too (marked to organize again). Returns how many profiles changed. */
    update(id: string, content: string): Promise<{ profiles: number }>;
    /** Removes it from My info; profiles keep their copy. */
    remove(id: string): Promise<void>;
    /** Adds it to a profile (once). */
    use(id: string, profileId: string): Promise<void>;
    /** Saves a text note to My info and links it. */
    saveNote(noteId: number, slot: string | null): Promise<LibraryItem>;
  };
  notes: {
    list(profileId: string): Promise<Note[]>;
    add(profileId: string, text: string): Promise<void>;
    /** Lets the user pick documents; returns the names of files that were skipped, with reasons. */
    addFiles(profileId: string): Promise<string[]>;
    remove(id: number): Promise<void>;
  };
  /**
   * Desktop only: send calls to Slack or a webhook, straight from this PC. Absent in the browser app, whose
   * security policy allows connections to ClariPrompt only.
   */
  integrations?: {
    retry?(id: string): Promise<void>;
    get(): Promise<IntegrationsView>;
    set(patch: IntegrationsPatch): Promise<IntegrationsView>;
    /** Sends a sample summary; rejects with what went wrong. */
    test(target: IntegrationTarget): Promise<void>;
    send(target: IntegrationTarget, callId: string): Promise<void>;
    onResult(cb: (r: IntegrationResult) => void): Off;
  };
  /** Desktop only: global shortcuts and whether each one could be registered. */
  shortcuts?: {
    state(): Promise<Record<HotkeyAction, HotkeyStatus>>;
    onState(cb: (s: Record<HotkeyAction, HotkeyStatus>) => void): Off;
  };
  /** Desktop only: this account's data on this PC as a whole. */
  data?: {
    /** Deletes profiles, notes, calls, transcripts and settings kept for this account on this PC. */
    deleteAll(): Promise<void>;
  };
  /**
   * Browser app only: install ClariPrompt as an app of its own (its own window, Start menu and desktop icon).
   * 'available' = the browser offers it now, 'installed' = running as the installed app, 'manual' = use the
   * browser's own Install command (or it is already installed and this is a tab).
   */
  install?: {
    state(): 'available' | 'installed' | 'manual';
    onChange(cb: () => void): Off;
    /** Shows the browser's install dialog. True when the user installed. */
    prompt(): Promise<boolean>;
  };
  /** A copy of profiles, notes and calls to keep or move (same file format in the browser and desktop apps). */
  backup?: {
    /** Saves a backup file. False when the user cancelled. */
    export(): Promise<boolean>;
    /** Lets the user pick a backup file and merges it in. Returns what was added, as a sentence. */
    import(): Promise<string>;
  };
}

declare global {
  interface Window {
    clariprompt: ClariPromptApi;
    __showSignIn?: () => void; // dev screenshots only
  }
}

/** True in the browser app. */
export const isWeb = (): boolean => window.clariprompt.platform.kind === 'web';
export const isLocal = (): boolean => window.clariprompt.platform.local === true;
export const canPurchase = (): boolean => window.clariprompt.platform.payments !== false;
/** "on this PC" / "in this browser": where the user's data lives. */
export const here = (): string => t(isWeb() ? 'where.browser' : 'where.pc');
