import { VOICE_STYLE, type VoiceAnswer, type VoiceDraft, type VoiceSessionStatus } from '@clariprompt/shared/voice-style';
import type { TranscriptUpdate } from '@clariprompt/shared/types';
import { request } from './http';
import { AnswerListener } from './answer-listener';

export interface VoiceStyleApi {
  start(requestId: string): Promise<VoiceSessionStatus & { question: string }>;
  turn(sessionRef: string, answers: VoiceAnswer[]): Promise<{ question: string; usage: VoiceSessionStatus }>;
  draft(sessionRef: string, answers: VoiceAnswer[]): Promise<VoiceDraft & { usage: VoiceSessionStatus }>;
  status(sessionRef: string): Promise<VoiceSessionStatus>;
  end(sessionRef: string): Promise<VoiceSessionStatus>;
  cancel(): void;
  listenStart(sessionRef: string): Promise<void>;
  listenStop(): Promise<string>;
  sendAudio(pcm: ArrayBuffer): void;
  onUpdate(cb: (u: TranscriptUpdate) => void): () => void;
  onError(cb: (message: string) => void): () => void;
}

/** Runs in the browser host or Electron main process, never exposing desktop credentials to React. */
export class VoiceStyleClient implements VoiceStyleApi {
  private controller?: AbortController;
  private listener?: AnswerListener;
  private listenGeneration = 0;
  private updates = new Set<(u: TranscriptUpdate) => void>();
  private errors = new Set<(s: string) => void>();
  private post<T>(action: string, body: object, cancellable = false): Promise<T> {
    if (cancellable) { this.controller?.abort(); this.controller = new AbortController(); }
    return request<T>(`/v1/voice-style/${action}`, { method: 'POST', auth: true, body, timeoutMs: 60_000, signal: cancellable ? this.controller?.signal : undefined });
  }
  start = (requestId: string) => this.post<VoiceSessionStatus & { question: string }>('start', { requestId, confirm: true, maxCredits: VOICE_STYLE.maxCredits });
  turn = (sessionRef: string, answers: VoiceAnswer[]) => this.post<{ question: string; usage: VoiceSessionStatus }>('turn', { sessionRef, answers, requestId: crypto.randomUUID() }, true);
  draft = (sessionRef: string, answers: VoiceAnswer[]) => this.post<VoiceDraft & { usage: VoiceSessionStatus }>('draft', { sessionRef, answers, requestId: crypto.randomUUID() }, true);
  status = (sessionRef: string) => this.post<VoiceSessionStatus>('status', { sessionRef });
  end = (sessionRef: string) => this.post<VoiceSessionStatus>('end', { sessionRef });
  cancel = () => { this.controller?.abort(); void this.listenStop().catch(() => undefined); };
  onUpdate = (cb: (u: TranscriptUpdate) => void) => { this.updates.add(cb); return () => { this.updates.delete(cb); }; };
  onError = (cb: (s: string) => void) => { this.errors.add(cb); return () => { this.errors.delete(cb); }; };
  async listenStart(sessionRef: string) {
    const generation = ++this.listenGeneration;
    const previous = this.listener;
    this.listener = undefined;
    await previous?.stop();
    if (generation !== this.listenGeneration) return;
    const listener = new AnswerListener(u => this.updates.forEach(cb => cb(u)), s => this.errors.forEach(cb => cb(s)), { purpose: 'voice_style', sessionRef });
    this.listener = listener;
    try { await listener.open(); }
    catch (e) { if (this.listener === listener) this.listener = undefined; await listener.stop(); throw e; }
  }
  async listenStop() {
    this.listenGeneration++;
    const listener = this.listener;
    this.listener = undefined;
    return listener ? listener.stop() : '';
  }
  sendAudio = (pcm: ArrayBuffer) => this.listener?.audio(new Uint8Array(pcm));
}
