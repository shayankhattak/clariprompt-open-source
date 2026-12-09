/**
 * One live-transcription stream (one per audio source) through the ClariPrompt speech relay.
 *  - The stream counts as open only when the relay says "ready" (sign-in, credits and the one-call rule are
 *    checked first), so starting a call fails cleanly with the real reason.
 *  - If the connection drops (network blip, server restart), it reconnects by itself and buffers up to
 *    10 seconds of audio meanwhile. Stops that need the user (signed out, no credits, another device) don't
 *    reconnect; they report why.
 * Input: 16 kHz mono Int16 PCM. Output: TranscriptUpdate events grouped into utterances.
 */
import type { Source, StreamHealth, TranscriptUpdate } from '@clariprompt/shared/types';
import { service } from './http';
import { SilenceGate } from './silence-gate';

const PATH = '/v1/speech/listen';
const MAX_BUFFER_BYTES = 10 * 32_000; // 10 s of audio kept while reconnecting
// About a minute and a half in all: long enough for a Wi-Fi switch or a router restart.
const RETRY_DELAYS_MS = [500, 1_000, 2_000, 4_000, 8_000, 15_000, 15_000, 15_000, 15_000, 15_000];

/** Relay close codes that need the user, with what to tell them. Others are retried. */
const FINAL_CLOSES: Record<number, string> = {
  4001: 'Your session ended. Please sign in again.',
  4002: "You're out of credits. Top up in Account to keep transcribing.",
  4003: 'ClariPrompt is listening on another device.',
  4004: 'Live transcript stopped.',
  4006: 'Your trial usage has ended. Open Account to start your paid plan now, or wait for scheduled billing.',
  4005: 'ClariPrompt is paused right now. Try again shortly.',
};

interface DgResult {
  type: 'Results';
  is_final?: boolean;
  speech_final?: boolean;
  from_finalize?: boolean; // answer to our Finalize request (sent when a stretch of speech closes)
  channel?: { alternatives?: { transcript?: string; words?: { speaker?: number }[] }[] };
}
type RelayMessage = DgResult | { type: 'ClariPrompt'; event: 'ready' | 'low_credits'; minutesLeft?: number } | { type: string };

export interface SpeechOptions {
  diarize?: boolean; // label different voices (panel interviews)
  sessionRef?: string; // the call this stream belongs to ('' for practice)
  purpose?: 'call' | 'practice' | 'voice_style';
  /** Relay notices, e.g. "about 3 minutes of credits left". */
  onNotice?: (message: string) => void;
  /** How the session travels on the socket. Default: the host's (desktop: token subprotocol; browser: cookie). */
  protocols?: () => string[] | undefined;
  /** Default: the host's app version. */
  version?: string;
  /** Take the account's live call over from another device (first connection only). */
  takeover?: boolean;
  /** Tests point this at a local relay. */
  baseUrl?: string;
  accountId?: string;
  /** Don't send silent stretches (they are billed like speech). Calls and practice turn this on. */
  skipSilence?: boolean;
  /** Recognition language: 'en' (default), a supported language code, or 'multi' for mixed languages. */
  language?: string;
  /**
   * Health changes (reconnecting, live again, stopped). When given, stops are reported here with their reason
   * instead of through onError, so a call screen can offer to reconnect.
   */
  onStatus?: (state: StreamHealth['state'], message?: string) => void;
}

export class SpeechStream {
  private ws?: WebSocket;
  private buffer: Uint8Array[] = [];
  private bufferBytes = 0;
  private keepAlive?: ReturnType<typeof setInterval>;
  private ready = false;
  private everReady = false; // takeover applies to the first connection only
  private closing = false;
  private stopped = false; // no more reconnecting
  private attempt = 0;
  private closedWaiters: (() => void)[] = [];
  private readonly accountId: string | undefined;
  private readonly protocols: string[] | undefined;
  private readonly gate: SilenceGate | null;

  // current utterance
  private finals: string[] = [];
  private interim = ''; // words heard but not final yet
  private utteranceId: string | null = null;
  private utteranceAt = 0;
  private counter = 0;
  private speakerVotes = new Map<number, number>(); // diarization: word count per speaker in this utterance

  constructor(
    private readonly source: Source,
    private readonly emit: (u: TranscriptUpdate) => void,
    private readonly onError: (message: string) => void,
    private readonly opts: SpeechOptions,
  ) {
    this.accountId = opts.accountId ?? (opts.baseUrl ? undefined : service().accountId?.());
    const protocols = (opts.protocols ?? service().socketProtocols)();
    this.protocols = protocols ? [...protocols] : undefined;
    this.gate = opts.skipSilence ? new SilenceGate() : null;
  }

  /** Seconds of audio sent and skipped as silence (zero skipped when skipping is off). */
  usage(): { sentSeconds: number; skippedSeconds: number; echoSkippedSeconds: number } {
    return { sentSeconds: this.gate?.sentSeconds ?? 0, skippedSeconds: this.gate?.skippedSeconds ?? 0, echoSkippedSeconds: this.gate?.echoSkippedSeconds ?? 0 };
  }

  /** Speaker with the most words in the current utterance (diarization), if any. */
  private get speaker(): number | undefined {
    let best: number | undefined;
    let max = 0;
    for (const [s, n] of this.speakerVotes) if (n > max) [best, max] = [s, n];
    return best;
  }

  private url(takeover = false): string {
    const params = new URLSearchParams({ purpose: this.opts.purpose ?? 'call', session: this.opts.sessionRef ?? '', version: this.opts.version ?? service().version });
    params.set('source', this.source);
    if (this.accountId) params.set('account', this.accountId);
    if (this.opts.diarize) params.set('diarize', 'true');
    if (this.opts.language && this.opts.language !== 'en') params.set('language', this.opts.language);
    if (takeover) params.set('takeover', '1');
    return `${this.opts.baseUrl ?? service().apiBase.replace(/^http/, 'ws')}${PATH}?${params}`;
  }

  /** Connects and waits for "ready". Rejects with a customer-facing reason. */
  open(): Promise<void> {
    return this.connect();
  }

  private connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      // Desktop: the session token travels in the WebSocket subprotocol, ['token', <token>].
      // Browser app: no subprotocol; the browser sends the website's session cookie with the handshake.
      let ws: WebSocket;
      const sessionSignal = this.opts.baseUrl ? undefined : service().sessionSignal?.();
      try {
        sessionSignal?.throwIfAborted();
        const protocols = this.protocols;
        const url = this.url(!!this.opts.takeover && !this.everReady);
        const factory = this.opts.baseUrl ? undefined : service().createSocket;
        ws = factory ? factory(url, protocols) : protocols ? new WebSocket(url, protocols) : new WebSocket(url);
      } catch (e) {
        reject(e);
        return;
      }
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      const abort = () => { this.stopped = true; ws.close(); };
      sessionSignal?.addEventListener('abort', abort, { once: true });
      let settled = false;

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        let msg: RelayMessage;
        try {
          msg = JSON.parse(ev.data) as RelayMessage;
        } catch {
          return;
        }
        if (msg.type === 'ClariPrompt') {
          const m = msg as { event: string; minutesLeft?: number };
          if (m.event === 'ready' && !settled) {
            settled = true;
            const recovered = this.everReady;
            this.ready = true;
            this.everReady = true;
            this.attempt = 0;
            if (recovered) this.opts.onStatus?.('live');
            this.flush();
            this.keepAlive = setInterval(() => this.sendJson({ type: 'KeepAlive' }), 5000);
            resolve();
          } else if (m.event === 'low_credits') {
            const n = m.minutesLeft ?? 0;
            this.opts.onNotice?.(n <= 0 ? 'Credits are about to run out.' : `About ${n} minute${n === 1 ? '' : 's'} of credits left.`);
          }
          return;
        }
        this.handle(msg);
      };

      ws.onclose = (ev) => {
        sessionSignal?.removeEventListener('abort', abort);
        clearInterval(this.keepAlive);
        this.ready = false;
        // A clean finish has flushed every final word; after a drop, keep what was still being recognised.
        this.endUtterance(!this.closing && ev.code !== 1000);
        const finalReason = FINAL_CLOSES[ev.code];
        if (!settled) {
          // Never got "ready": this attempt failed.
          settled = true;
          if (finalReason || this.closing) {
            this.stopped = true;
            this.notifyClosed();
            reject(new Error(ev.reason || finalReason || "Couldn't start the live transcript."));
            return;
          }
          reject(new Error(ev.reason || "Can't reach ClariPrompt for the live transcript. Check your internet connection."));
          return;
        }
        if (this.closing || ev.code === 1000) {
          this.stopped = true;
          this.notifyClosed();
          return;
        }
        if (finalReason) {
          this.stopped = true;
          this.notifyClosed();
          this.fail(ev.reason || finalReason);
          return;
        }
        this.opts.onStatus?.('reconnecting');
        void this.reconnect(); // 4010 (server restarting), 1006 (network), 1011 (provider)…
      };
      ws.onerror = () => {
        /* onclose follows with the details */
      };
    });
  }

  private async reconnect(): Promise<void> {
    while (!this.stopped && !this.closing) {
      if (this.attempt >= RETRY_DELAYS_MS.length) {
        this.stopped = true;
        this.notifyClosed();
        this.fail(`The live transcript (${this.source === 'me' ? 'your mic' : 'call audio'}) stopped. Check your internet connection.`);
        return;
      }
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[this.attempt++]));
      if (this.stopped || this.closing) return;
      try {
        await this.connect();
        return;
      } catch (e) {
        // Stopped by the user while reconnecting: that is not an error.
        if (this.closing) return;
        if (this.stopped) {
          this.fail(e instanceof Error ? e.message : String(e));
          return;
        }
      }
    }
  }

  private fail(message: string): void {
    if (this.opts.onStatus) this.opts.onStatus('stopped', message);
    else this.onError(message);
  }

  /** True when this stream has stopped for good (it no longer reconnects by itself). */
  get isStopped(): boolean {
    return this.stopped && !this.closing;
  }

  /**
   * Start again after a stop (the user pressed Reconnect). With takeover, the account's live call moves here
   * from another device. Rejects with the reason when the relay still refuses.
   */
  async restart(takeover = false): Promise<void> {
    if (this.closing) throw new Error('Listening has stopped.');
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    const wanted = this.opts.takeover;
    const everReady = this.everReady;
    if (takeover) {
      this.opts.takeover = true;
      this.everReady = false; // takeover is only sent while not yet connected
    }
    try {
      await this.connect();
      if (takeover) this.opts.onStatus?.('live'); // otherwise "ready" has already said so
    } catch (e) {
      this.stopped = true;
      if (takeover) this.everReady = everReady;
      throw e;
    } finally {
      this.opts.takeover = wanted;
    }
  }

  /** `minLevel`: see SilenceGate.push (the echo guard's requirement while the other side is talking). */
  send(pcm: Uint8Array, minLevel = 0): void {
    if (this.closing || this.stopped) return;
    if (!this.gate) return this.sendAudio(pcm);
    const { send, closed } = this.gate.push(pcm, minLevel);
    for (const chunk of send) this.sendAudio(chunk);
    // Speech just stopped and no more audio follows for now: ask for the final words straight away.
    if (closed && this.ready) this.sendJson({ type: 'Finalize' });
  }

  private sendAudio(pcm: Uint8Array): void {
    if (this.ready && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(pcm);
      return;
    }
    // Not connected (yet): keep the most recent audio.
    this.buffer.push(pcm);
    this.bufferBytes += pcm.byteLength;
    while (this.bufferBytes > MAX_BUFFER_BYTES && this.buffer.length) this.bufferBytes -= this.buffer.shift()!.byteLength;
  }

  private flush(): void {
    for (const chunk of this.buffer) this.ws?.send(chunk);
    this.buffer = [];
    this.bufferBytes = 0;
  }

  /** Ask the relay to flush remaining results, then close. No reconnecting after this. */
  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    const ws = this.ws;
    if (!ws || this.stopped) return;
    // Waiting between reconnect attempts: there is no socket to wait for.
    if (ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      this.stopped = true;
      this.notifyClosed();
      this.endUtterance(true);
      return;
    }
    const closed = new Promise<void>((r) => this.closedWaiters.push(r));
    // Ask a ready relay to flush the last words; a connection still being set up has none, so just close it.
    if (ws.readyState === WebSocket.OPEN && this.ready) this.sendJson({ type: 'CloseStream' });
    else ws.close();
    const timeout = new Promise<void>((r) => setTimeout(r, 3000));
    await Promise.race([closed, timeout]);
    if (ws.readyState !== WebSocket.CLOSED) ws.close();
    this.endUtterance(true);
  }

  private notifyClosed(): void {
    this.closedWaiters.splice(0).forEach((r) => r());
  }

  private sendJson(msg: object): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private handle(msg: RelayMessage): void {
    if (msg.type === 'Results') {
      const r = msg as DgResult;
      const alt = r.channel?.alternatives?.[0];
      const text = alt?.transcript?.trim() ?? '';
      this.interim = r.is_final ? '' : text;
      if (r.is_final && text) {
        this.finals.push(text);
        if (this.opts.diarize) {
          for (const w of alt?.words ?? []) {
            if (typeof w.speaker === 'number') this.speakerVotes.set(w.speaker, (this.speakerVotes.get(w.speaker) ?? 0) + 1);
          }
        }
      }
      const combined = [...this.finals, r.is_final ? '' : text].filter(Boolean).join(' ');
      if (combined) {
        if (!this.utteranceId) {
          this.utteranceId = `${this.source}-${++this.counter}`;
          this.utteranceAt = Date.now();
        }
        this.emit({ id: this.utteranceId, source: this.source, text: combined, final: false, at: this.utteranceAt, speaker: this.speaker });
      }
      if (r.speech_final || (r.from_finalize && r.is_final)) this.endUtterance();
    } else if (msg.type === 'UtteranceEnd') {
      this.endUtterance();
    }
  }

  /** Closes the current utterance. `withInterim` keeps words not yet final (the connection is gone). */
  private endUtterance(withInterim = false): void {
    if (!this.utteranceId) return;
    const text = [...this.finals, withInterim ? this.interim : ''].filter(Boolean).join(' ');
    this.emit({ id: this.utteranceId, source: this.source, text, final: true, at: this.utteranceAt, speaker: this.speaker });
    this.utteranceId = null;
    this.finals = [];
    this.interim = '';
    this.speakerVotes.clear();
  }
}
