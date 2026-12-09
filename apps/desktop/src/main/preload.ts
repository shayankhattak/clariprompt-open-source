import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { ClariPromptApi, UpdateState } from '@clariprompt/app/bridge';
import type { Mode } from '@clariprompt/shared/modes';
import type { PracticeKind } from '@clariprompt/shared/practice';
import type { IntegrationResult, IntegrationsPatch, IntegrationsView, IntegrationTarget } from '@clariprompt/shared/integrations';
import type {
  AccountState,
  AppSettings,
  CallDetail,
  CallListItem,
  CallListOptions,
  CallPatch,
  CallSummary,
  HotkeyAction,
  HotkeyStatus,
  LibraryItem,
  LiveNotes,
  LiveSnapshot,
  Note,
  OverlayStyle,
  Profile,
  Source,
  StartOptions,
  StreamHealth,
  EchoStatus,
  Suggestion,
  Tier,
  TranscriptUpdate,
  TranslationUpdate,
} from '@clariprompt/shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: ClariPromptApi = {
  providers: {
    status: () => ipcRenderer.invoke('providers:status'),
    save: patch => ipcRenderer.invoke('providers:save', patch),
    remove: provider => ipcRenderer.invoke('providers:remove', provider),
    test: provider => ipcRenderer.invoke('providers:test', provider),
  },
  workspace: {
    sources: { status: () => ipcRenderer.invoke('work:status'), connect: provider => ipcRenderer.invoke('work:connect', provider), disconnect: id => ipcRenderer.invoke('work:disconnect', id), search: input => ipcRenderer.invoke('work:search', input), read: input => ipcRenderer.invoke('work:read', input) },
    records: input => ipcRenderer.invoke('work:records', input), briefing: () => ipcRenderer.invoke('work:briefing'),
    assist: input => ipcRenderer.invoke('work:assist', input), importRemote: input => ipcRenderer.invoke('work:import', input),
    refreshSource: id => ipcRenderer.invoke('work:refresh', id), syncSources: () => ipcRenderer.invoke('work:sync'), exportArtifact: input => ipcRenderer.invoke('work:export', input),
  },
  followUps: {
    queue: input => ipcRenderer.invoke('follow-ups:queue', input),
    list: () => ipcRenderer.invoke('follow-ups:list'),
    cancel: callId => ipcRenderer.invoke('follow-ups:cancel', callId),
  },
  calendars: {
    status: () => ipcRenderer.invoke('calendars:status'), connect: provider => ipcRenderer.invoke('calendars:connect', provider),
    select: (id, selection) => ipcRenderer.invoke('calendars:select', id, selection), disconnect: id => ipcRenderer.invoke('calendars:disconnect', id),
    refresh: id => ipcRenderer.invoke('calendars:refresh', id), retry: id => ipcRenderer.invoke('calendars:retry', id),
    events: (from, to) => ipcRenderer.invoke('calendars:events', from, to), feed: enable => ipcRenderer.invoke('calendars:feed', enable),
  },
  workflow: {
    get: () => ipcRenderer.invoke('workflow:get'), act: action => ipcRenderer.invoke('workflow:act', action),
    scheduler: () => ipcRenderer.invoke('workflow:scheduler'), configure: settings => ipcRenderer.invoke('workflow:configure', settings),
    sync: () => ipcRenderer.invoke('workflow:sync'), disconnect: () => ipcRenderer.invoke('workflow:disconnect'),
    cancelBooking: id => ipcRenderer.invoke('workflow:cancel-booking', id),
    openUrl: url => ipcRenderer.invoke('workflow:open-url', url),
  },
  feedback: {
    draft: { get: () => ipcRenderer.invoke('feedback:draft-get'), set: draft => ipcRenderer.invoke('feedback:draft-set', draft) },
    list: before => ipcRenderer.invoke('feedback:list', before),
    screenshot: id => ipcRenderer.invoke('feedback:screenshot', id),
    diagnostics: () => ipcRenderer.invoke('feedback:diagnostics'),
    submit: input => ipcRenderer.invoke('feedback:submit', input),
  },
  serviceStatus: { get: () => ipcRenderer.invoke('service-status:get') },
  releases: { state: () => ipcRenderer.invoke('releases:state'), dismiss: version => ipcRenderer.invoke('releases:dismiss', version) },
  voiceStyle: {
    start: id => ipcRenderer.invoke('voice-style:start', id),
    turn: (ref, answers) => ipcRenderer.invoke('voice-style:turn', ref, answers),
    draft: (ref, answers) => ipcRenderer.invoke('voice-style:draft', ref, answers),
    status: ref => ipcRenderer.invoke('voice-style:status', ref),
    end: ref => ipcRenderer.invoke('voice-style:end', ref),
    cancel: () => ipcRenderer.send('voice-style:cancel'),
    listenStart: ref => ipcRenderer.invoke('voice-style:listen-start', ref),
    listenStop: () => ipcRenderer.invoke('voice-style:listen-stop'),
    sendAudio: pcm => ipcRenderer.send('voice-style:audio', pcm),
    onUpdate: cb => subscribe('voice-style:update', cb),
    onError: cb => subscribe('voice-style:error', cb),
  },
  platform: { kind: 'desktop', local: true, live: true, floating: true, screen: true, payments: false },
  reportSelftest: (result: unknown): void => ipcRenderer.send('selftest:result', result),
  account: {
    state: (): Promise<AccountState> => ipcRenderer.invoke('account:state'),
    requestCode: (email: string): Promise<void> => ipcRenderer.invoke('account:request-code', email),
    verify: (email: string, code: string): Promise<AccountState> => ipcRenderer.invoke('account:verify', email, code),
    signOut: (): Promise<AccountState> => ipcRenderer.invoke('account:sign-out'),
    acknowledgeConsent: (version: number): Promise<AccountState> => ipcRenderer.invoke('account:consent', version),
    onChanged: (cb: (s: AccountState) => void) => subscribe('account:changed', cb),
  },
  updates: {
    state: (): Promise<UpdateState> => ipcRenderer.invoke('updates:state'),
    check: (): Promise<UpdateState> => ipcRenderer.invoke('updates:check'),
    install: (): Promise<void> => ipcRenderer.invoke('updates:install'),
    onState: (cb: (s: UpdateState) => void) => subscribe('updates:state', cb),
  },
  web: {
    /** Open a ClariPrompt web page (pricing, credits, account, help, privacy, terms) in the browser. */
    open: (page): Promise<void> => ipcRenderer.invoke('web:open', page),
  },
  settings: {
    get: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
    set: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke('settings:set', patch),
  },
  window: {
    setAlwaysOnTop: (on: boolean): Promise<void> => ipcRenderer.invoke('window:always-on-top', on),
    showMain: (): Promise<void> => ipcRenderer.invoke('window:show-main'),
  },
  health: {
    check: () => ipcRenderer.invoke('health:check'),
  },
  overlay: {
    setOpacity: (v: number): Promise<void> => ipcRenderer.invoke('overlay:opacity', v),
    toggle: (): Promise<void> => ipcRenderer.invoke('overlay:toggle'),
    hide: (): Promise<void> => ipcRenderer.invoke('overlay:hide'),
    visible: (): Promise<boolean> => ipcRenderer.invoke('overlay:visible'),
    setStyle: (style: OverlayStyle): Promise<AppSettings> => ipcRenderer.invoke('overlay:set-style', style),
    onStyle: (cb: (style: OverlayStyle) => void) => subscribe('overlay:style', cb),
    recenter: (): Promise<void> => ipcRenderer.invoke('overlay:recenter'),
    /** Under-camera strip: true while the pointer is over its controls (otherwise clicks pass through). */
    setInteractive: (on: boolean): void => ipcRenderer.send('overlay:mouse', on),
  },
  live: {
    /** profileId: '' = transcript only (no suggestions). */
    start: (profileId: string, context: string, options: StartOptions = {}): Promise<void> => ipcRenderer.invoke('live:start', profileId, context, options),
    suggestNow: (): void => ipcRenderer.send('live:suggest-now'),
    ask: (o): Promise<void> => ipcRenderer.invoke('live:ask', o),
    onTranslation: (cb: (t: TranslationUpdate) => void) => subscribe('live:translation', cb),
    onMeeting: (cb: (app: string) => void) => subscribe('live:meeting', cb),
    onMeetingEnded: (cb: (app: string) => void) => subscribe('live:meeting-ended', cb),
    setTier: (tier: Tier): Promise<AppSettings> => ipcRenderer.invoke('live:set-tier', tier),
    snapshot: (): Promise<LiveSnapshot> => ipcRenderer.invoke('live:snapshot'),
    summarize: (tier: Tier = 'fast'): Promise<CallSummary> => ipcRenderer.invoke('live:summarize', tier),
    requestStop: (): void => ipcRenderer.send('live:request-stop'),
    onRequestStop: (cb: () => void) => subscribe('live:request-stop', cb),
    onNotes: (cb: (n: LiveNotes) => void) => subscribe('live:notes', cb),
    onState: (cb: (running: boolean) => void) => subscribe('live:state', cb),
    onTier: (cb: (t: Tier) => void) => subscribe('live:tier', cb),
    onToggle: (cb: () => void) => subscribe('live:toggle', cb),
    onSuggestion: (cb: (s: Suggestion) => void) => subscribe('live:suggestion', cb),
    stop: (): Promise<string | null> => ipcRenderer.invoke('live:stop'),
    sendAudio: (source: Source, pcm: ArrayBuffer): void => ipcRenderer.send('live:audio', source, pcm),
    onUpdate: (cb: (u: TranscriptUpdate) => void) => subscribe('live:update', cb),
    onError: (cb: (message: string) => void) => subscribe('live:error', cb),
    onNotice: (cb: (message: string) => void) => subscribe('live:notice', cb),
    onStream: (cb: (h: StreamHealth) => void) => subscribe('live:stream', cb),
    onEcho: (cb: (e: EchoStatus) => void) => subscribe('live:echo', cb),
    echo: (action: 'headphones' | 'ignore'): Promise<void> => ipcRenderer.invoke('live:echo', action),
    reconnect: (takeover = false): Promise<void> => ipcRenderer.invoke('live:reconnect', takeover),
  },
  practice: {
    questions: (o: {
      profileId: string;
      tier: Tier;
      n: number;
      kind: PracticeKind;
      jobDescription: string;
      avoid?: string[];
    }): Promise<string[]> => ipcRenderer.invoke('practice:questions', o),
    /** Raw "SCORE / GOOD / IMPROVE / BETTER ANSWER" text; parse with parseFeedback. */
    feedback: (o: {
      profileId: string;
      tier: Tier;
      kind: PracticeKind;
      question: string;
      answer: string;
      jobDescription: string;
    }): Promise<string> => ipcRenderer.invoke('practice:feedback', o),
    listenStart: (): Promise<void> => ipcRenderer.invoke('practice:listen-start'),
    sendAudio: (pcm: ArrayBuffer): void => ipcRenderer.send('practice:audio', pcm),
    /** Stops listening and returns the full spoken answer. */
    listenStop: (): Promise<string> => ipcRenderer.invoke('practice:listen-stop'),
    onUpdate: (cb: (u: TranscriptUpdate) => void) => subscribe('practice:update', cb),
    onError: (cb: (message: string) => void) => subscribe('practice:error', cb),
  },
  intake: {
    read: id => ipcRenderer.invoke('intake:read', id),
    act: (id, action) => ipcRenderer.invoke('intake:act', id, action),
    actSession: (id, action) => ipcRenderer.invoke('intake:act-session', id, action),
    saveDraft: (id, text, revision) => ipcRenderer.invoke('intake:draft', id, text, revision),
    organize: id => ipcRenderer.invoke('intake:organize', id),
    addFiles: (id, policy) => ipcRenderer.invoke('intake:files', id, policy),
  },
  profiles: {
    list: (): Promise<Profile[]> => ipcRenderer.invoke('profiles:list'),
    create: (mode: Mode, name: string): Promise<Profile> => ipcRenderer.invoke('profiles:create', mode, name),
    update: (id: string, patch: { name?: string; brain?: string; mode?: Mode }): Promise<Profile> =>
      ipcRenderer.invoke('profiles:update', id, patch),
    duplicate: (id: string, name: string): Promise<Profile> => ipcRenderer.invoke('profiles:duplicate', id, name),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('profiles:delete', id),
    organize: (id: string): Promise<Profile> => ipcRenderer.invoke('profiles:organize', id),
  },
  library: {
    list: (): Promise<LibraryItem[]> => ipcRenderer.invoke('library:list'),
    create: (slot: string | null, content: string): Promise<LibraryItem> => ipcRenderer.invoke('library:create', slot, content),
    update: (id: string, content: string): Promise<{ profiles: number }> => ipcRenderer.invoke('library:update', id, content),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('library:delete', id),
    use: (id: string, profileId: string): Promise<void> => ipcRenderer.invoke('library:use', id, profileId),
    saveNote: (noteId: number, slot: string | null): Promise<LibraryItem> => ipcRenderer.invoke('library:save-note', noteId, slot),
  },
  calls: {
    list: (query: string, options: CallListOptions = {}): Promise<CallListItem[]> => ipcRenderer.invoke('calls:list', query, options),
    get: (id: string): Promise<CallDetail> => ipcRenderer.invoke('calls:get', id),
    update: (id: string, patch: CallPatch): Promise<CallDetail> => ipcRenderer.invoke('calls:update', id, patch),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('calls:delete', id),
    summarize: (id: string, tier: Tier = 'fast'): Promise<CallSummary> => ipcRenderer.invoke('calls:summarize', id, tier),
    showFile: (id: string): Promise<void> => ipcRenderer.invoke('calls:show-file', id),
    exportMarkdown: (id: string): Promise<boolean> => ipcRenderer.invoke('calls:export-md', id),
    counterparts: (): Promise<string[]> => ipcRenderer.invoke('calls:counterparts'),
  },
  integrations: {
    retry: id => ipcRenderer.invoke('integrations:retry', id),
    get: (): Promise<IntegrationsView> => ipcRenderer.invoke('integrations:get'),
    set: (patch: IntegrationsPatch): Promise<IntegrationsView> => ipcRenderer.invoke('integrations:set', patch),
    test: (target: IntegrationTarget): Promise<void> => ipcRenderer.invoke('integrations:test', target),
    send: (target: IntegrationTarget, callId: string): Promise<void> => ipcRenderer.invoke('integrations:send', target, callId),
    onResult: (cb: (r: IntegrationResult) => void) => subscribe('integrations:result', cb),
  },
  shortcuts: {
    state: (): Promise<Record<HotkeyAction, HotkeyStatus>> => ipcRenderer.invoke('shortcuts:state'),
    onState: (cb: (s: Record<HotkeyAction, HotkeyStatus>) => void) => subscribe('shortcuts:state', cb),
  },
  data: {
    deleteAll: (): Promise<void> => ipcRenderer.invoke('data:delete-all'),
  },
  backup: {
    export: (): Promise<boolean> => ipcRenderer.invoke('backup:export'),
    /** Returns what was added, as a sentence ('' when the user cancelled). */
    import: (): Promise<string> => ipcRenderer.invoke('backup:import'),
  },
  notes: {
    list: (profileId: string): Promise<Note[]> => ipcRenderer.invoke('notes:list', profileId),
    add: (profileId: string, text: string): Promise<void> => ipcRenderer.invoke('notes:add', profileId, text),
    addFiles: (profileId: string): Promise<string[]> => ipcRenderer.invoke('notes:add-files', profileId),
    remove: (id: number): Promise<void> => ipcRenderer.invoke('notes:delete', id),
  },
};

contextBridge.exposeInMainWorld('clariprompt', api);
