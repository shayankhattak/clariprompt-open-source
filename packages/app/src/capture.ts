/**
 * Dual audio capture inside Chromium (no native modules, so it works with Smart App Control on):
 *   "me"   = microphone   (getUserMedia)
 *   "them" = the call     (getDisplayMedia)
 *            desktop app: Windows system output, handed over by the main process without a dialog
 *            browser app: the tab or screen the user picks in the browser's own sharing dialog
 * Both are downmixed to mono, resampled to 16 kHz by the AudioContext, and emitted as
 * 100 ms Int16 PCM chunks — the format streaming speech-to-text expects.
 */

import type { Source } from '@clariprompt/shared/types';

export type { Source };

export interface Chunk {
  source: Source;
  pcm: Int16Array; // 16 kHz mono, 1600 samples (100 ms)
  rms: number; // 0..1, for level meters / silence detection
}

export const SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 1600;

// Desktop: loaded from a Blob URL, because worklet modules can't be fetched from file:// pages.
// Browser app: the website's security policy forbids blob scripts, so its build writes this to a file
// and points setWorkletUrl() at it.
export const WORKLET_SOURCE = `
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Int16Array(${CHUNK_SAMPLES});
    this.n = 0;
    this.sumSq = 0;
  }
  process(inputs) {
    const input = inputs[0];
    const chs = input ? input.length : 0;
    const len = chs ? input[0].length : 128; // no input frames → emit silence to keep timing aligned
    for (let i = 0; i < len; i++) {
      let s = 0;
      for (let c = 0; c < chs; c++) s += input[c][i];
      if (chs) s /= chs;
      if (s > 1) s = 1; else if (s < -1) s = -1;
      this.sumSq += s * s;
      this.buf[this.n++] = s * 0x7fff;
      if (this.n === this.buf.length) {
        const rms = Math.sqrt(this.sumSq / this.n);
        this.port.postMessage({ pcm: this.buf, rms }, [this.buf.buffer]);
        this.buf = new Int16Array(${CHUNK_SAMPLES});
        this.n = 0;
        this.sumSq = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
`;

let workletUrl: string | null = null;
export function setWorkletUrl(url: string): void {
  workletUrl = url;
}

export interface CaptureOptions {
  /** Practice mode: microphone only. */
  micOnly?: boolean;
  /** Browser app: the user chooses what to share in the browser's dialog. */
  picker?: boolean;
  /** The call audio ended by itself (the user pressed the browser's "Stop sharing"), or no microphone is left. */
  onEnded?: (source: Source) => void;
  /** Microphone to use ('' or missing = the default). Falls back to the default when it isn't there. */
  micDeviceId?: string;
  /** The microphone went away mid-call and another one took over (its name). */
  onMicSwitched?: (label: string) => void;
}

/** Why capture could not start, phrased for the customer. */
function explain(e: unknown, what: 'mic' | 'call'): Error {
  const name = e instanceof DOMException ? e.name : '';
  if (what === 'mic') {
    if (name === 'NotAllowedError') return new Error('Microphone access is blocked. Allow the microphone for ClariPrompt (the icon at the left of the address bar), then start again.');
    if (name === 'NotFoundError') return new Error('No microphone was found. Plug one in or check your sound settings, then start again.');
  } else {
    if (name === 'NotAllowedError') return new Error("Nothing was shared, so ClariPrompt can't hear the other side. Start again and choose the tab or screen your call is in.");
    if (name === 'InvalidStateError') return new Error('The sharing dialog could not open. Click Start listening again.');
  }
  return e instanceof Error ? e : new Error(String(e));
}

const NO_CALL_AUDIO =
  'No call audio was shared. Start again, choose the tab your call is in and turn on “Also share tab audio”. ' +
  'For a call in a desktop app (Windows), choose Entire screen and turn on “Also share system audio”.';

export class DualCapture {
  private generation=0;
  private starting=false;
  private ctx?: AudioContext;
  private streams: MediaStream[] = [];
  private micInput?: { src: MediaStreamAudioSourceNode; node: AudioWorkletNode };
  labels: Record<Source, string> = { me: '', them: '' };

  constructor(
    private readonly onChunk: (chunk: Chunk) => void,
    private readonly opts: CaptureOptions = {},
  ) {}

  private accept(stream:MediaStream,generation:number):MediaStream {
    if(generation!==this.generation){for(const track of stream.getTracks())track.stop();throw new Error('Audio setup was cancelled. Start listening again when you are ready.');}
    this.streams.push(stream);return stream;
  }
  /** The chosen microphone, or the default one when it is missing (unplugged, renamed). */
  private async openMic(deviceId: string | undefined): Promise<MediaStream> {
    const processing = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    if (deviceId) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: { ...processing, deviceId: { exact: deviceId } }, video: false });
      } catch (e) {
        const name = e instanceof DOMException ? e.name : '';
        if (name !== 'OverconstrainedError' && name !== 'NotFoundError') throw e;
      }
    }
    return navigator.mediaDevices.getUserMedia({ audio: processing, video: false });
  }

  private async mic(generation:number): Promise<MediaStream> {
    const friendly = this.opts.picker || this.opts.micOnly;
    const mic = await this.openMic(this.opts.micDeviceId).catch((e) => { throw friendly ? explain(e, 'mic') : e; });
    this.accept(mic,generation);
    this.watchMic(mic, generation);
    this.labels.me = mic.getAudioTracks()[0]?.label ?? 'Microphone';
    return mic;
  }

  /** When the microphone disappears (a headset switched off), carry on with the default one if there is one. */
  private watchMic(mic: MediaStream, generation: number): void {
    mic.getAudioTracks()[0]?.addEventListener('ended', () => {
      if (generation !== this.generation || !this.streams.length) return;
      void this.switchMic(mic, generation).catch(() => {
        if (generation === this.generation && this.streams.length) this.opts.onEnded?.('me');
      });
    });
  }

  private async switchMic(old: MediaStream, generation: number): Promise<void> {
    const input = this.micInput;
    if (!input || !this.ctx) throw new Error('No audio graph');
    const next = await this.openMic(undefined);
    if (generation !== this.generation || !this.ctx) {
      for (const t of next.getTracks()) t.stop();
      return;
    }
    this.streams = this.streams.filter((s) => s !== old);
    this.streams.push(next);
    input.src.disconnect();
    const src = this.ctx.createMediaStreamSource(next);
    src.connect(input.node);
    this.micInput = { src, node: input.node };
    this.watchMic(next, generation);
    this.labels.me = next.getAudioTracks()[0]?.label || 'Microphone';
    this.opts.onMicSwitched?.(this.labels.me);
  }

  /** The other side of the call. Only the audio is kept; the picture is dropped at once. */
  private async call(generation:number): Promise<MediaStream> {
    // Browser app: ask for the call's sound untouched (no echo or noise processing meant for microphones),
    // offer system audio, and leave ClariPrompt's own tab out of the list.
    const request = this.opts.picker
      ? {
          video: true,
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
          systemAudio: 'include',
          selfBrowserSurface: 'exclude',
          surfaceSwitching: 'include',
        }
      : { video: true, audio: true };
    const display = await navigator.mediaDevices
      .getDisplayMedia(request as DisplayMediaStreamOptions)
      .catch((e) => { throw this.opts.picker ? explain(e, 'call') : e; });
    this.accept(display,generation);
    for (const t of display.getVideoTracks()) {
      t.stop();
      display.removeTrack(t);
    }
    const audio = display.getAudioTracks()[0];
    if (!audio) throw new Error(this.opts.picker ? NO_CALL_AUDIO : 'System audio (loopback) is not available on this PC.');
    audio.addEventListener('ended', () => { if (generation === this.generation && this.streams.length) this.opts.onEnded?.('them'); });
    return display;
  }

  async start(): Promise<void> {
    if(this.starting || this.streams.length || this.ctx)throw new Error('Audio capture is already starting or active.');
    this.starting=true;
    const generation=++this.generation;
    try {
      await this.begin(generation);
      if(generation!==this.generation)throw new Error('Audio setup was cancelled.');
    } catch (e) {
      await this.stop();
      throw e;
    }finally{this.starting=false;}
  }

  private async begin(generation:number): Promise<void> {
    if (this.opts.micOnly) {
      const mic = await this.mic(generation);
      const sink = await this.setupGraph();
      if (generation !== this.generation) throw new Error('Audio setup was cancelled.');
      this.attach('me', mic, sink);
      return;
    }
    // Browser app: the sharing dialog must open straight from the click, before anything else is awaited.
    let mic: MediaStream;
    let display: MediaStream;
    if (this.opts.picker) {
      display = await this.call(generation);
      mic = await this.mic(generation);
    } else {
      mic = await this.mic(generation);
      display = await this.call(generation);
    }

    this.labels = {
      me: mic.getAudioTracks()[0]?.label ?? 'Microphone',
      them: display.getAudioTracks()[0]?.label || 'System audio',
    };

    const sink = await this.setupGraph();
    if (generation !== this.generation) throw new Error('Audio setup was cancelled.');
    this.attach('me', mic, sink);
    this.attach('them', display, sink);
  }

  /** AudioContext + worklet; returns the muted sink the capture nodes connect to. */
  private async setupGraph(): Promise<AudioNode> {
    this.ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
    if (workletUrl) {
      await this.ctx.audioWorklet.addModule(workletUrl);
    } else {
      const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      try {
        await this.ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    // The worklets must be connected to the destination to be pulled by the graph; route through a muted gain.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    mute.connect(this.ctx.destination);
    return mute;
  }

  private attach(source: Source, stream: MediaStream, sink: AudioNode): void {
    const ctx = this.ctx!;
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'pcm-capture');
    node.port.onmessage = (e: MessageEvent<{ pcm: Int16Array; rms: number }>) =>
      this.onChunk({ source, pcm: e.data.pcm, rms: e.data.rms });
    src.connect(node);
    node.connect(sink);
    if (source === 'me') this.micInput = { src, node };
  }

  async stop(): Promise<void> {
    this.generation++;
    const streams = this.streams;
    this.streams = []; // first, so stopping the tracks is not reported as the call ending by itself
    for (const s of streams) for (const t of s.getTracks()) t.stop();
    const ctx=this.ctx;this.ctx=undefined;this.micInput=undefined;
    if(ctx && ctx.state!=='closed')await ctx.close();
  }
}
