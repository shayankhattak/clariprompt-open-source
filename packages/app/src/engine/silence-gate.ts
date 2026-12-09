/**
 * Skips silence before it leaves the PC. Speech-to-text is billed per second of audio sent, and in a call
 * each side is quiet for much of the time, so not sending the quiet stretches cuts the cost of a call.
 *
 * - Pre-roll: the last few hundred milliseconds before speech are kept and sent with it, so first syllables
 *   are not clipped.
 * - Hangover: audio keeps flowing for a while after speech stops, so the recognizer still hears the pause it
 *   needs to close the utterance (endpointing and utterance-end detection). Its length is SILENCE_HANGOVER_MS,
 *   tied to the provider's utterance-end setting; when it ends the stream sends Finalize, which closes the
 *   utterance whatever the recognizer has detected.
 * - The loudness threshold follows the background noise level, so a noisy room does not hold the gate open
 *   forever and a very quiet microphone is not cut off. When unsure it sends: missing words is worse than
 *   paying for a little silence.
 *
 * Input: 16 kHz mono Int16 little-endian PCM chunks.
 */

import { SILENCE_HANGOVER_MS } from '@clariprompt/shared/speech';

export interface SilenceGateOptions {
  /** Audio kept from before speech starts. */
  preRollMs?: number;
  /** Audio still sent after speech stops. Longer than the recognizer's utterance-end window. */
  hangoverMs?: number;
  /** Below this RMS level (0..1) audio is always treated as quiet. */
  minThreshold?: number;
}

export interface GateResult {
  /** Chunks to send now, oldest first. */
  send: Uint8Array[];
  /** True once, when a stretch of speech has just closed: a good moment to ask the recognizer to finalize. */
  closed: boolean;
}

const BYTES_PER_MS = 32; // 16 kHz × 2 bytes

/** RMS of Int16 little-endian PCM, 0..1. */
export function rmsOf(pcm: Uint8Array): number {
  const n = pcm.byteLength >> 1;
  if (!n) return 0;
  const view = new DataView(pcm.buffer, pcm.byteOffset, n * 2);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const s = view.getInt16(i * 2, true) / 0x8000;
    sum += s * s;
  }
  return Math.sqrt(sum / n);
}

export class SilenceGate {
  private readonly preRollMs: number;
  private readonly hangoverMs: number;
  private readonly minThreshold: number;
  private floor = 0.003; // running estimate of the background noise level
  private open = false;
  private quietMs = 0;
  private preRoll: Uint8Array[] = [];
  private preRollBytes = 0;
  /** Seconds of audio sent and skipped, for usage reporting. */
  sentSeconds = 0;
  skippedSeconds = 0;
  /** Part of skippedSeconds that was sound held back as speaker echo (would have been sent without the guard). */
  echoSkippedSeconds = 0;

  constructor(o: SilenceGateOptions = {}) {
    this.preRollMs = o.preRollMs ?? 400;
    this.hangoverMs = o.hangoverMs ?? SILENCE_HANGOVER_MS;
    this.minThreshold = o.minThreshold ?? 0.006;
  }

  get speaking(): boolean {
    return this.open;
  }

  /**
   * `minLevel`: an extra level the audio must exceed to count as speech (the echo guard sets it while the other
   * side is talking and the mic hears them through the speakers; 0 = none).
   */
  push(pcm: Uint8Array, minLevel = 0): GateResult {
    const ms = pcm.byteLength / BYTES_PER_MS;
    const rms = rmsOf(pcm);
    const aboveNoise = rms > Math.max(this.minThreshold, this.floor * 3);
    const loud = aboveNoise && rms > minLevel;
    // Follow the noise floor quickly while quiet and very slowly while loud, so steady noise (a fan, music)
    // eventually stops counting as speech instead of holding the gate open for the whole call. An echo held
    // back by minLevel is sound, not background noise: it must not raise the floor and deafen the gate after.
    const rate = aboveNoise ? 0.0005 : 0.05;
    this.floor = Math.min(0.05, Math.max(0.0005, this.floor + (rms - this.floor) * rate));
    if (aboveNoise && !loud && !this.open) this.echoSkippedSeconds += ms / 1000;

    if (loud) {
      this.quietMs = 0;
      if (!this.open) {
        this.open = true;
        const send = [...this.preRoll, pcm];
        this.sentSeconds += (this.preRollBytes + pcm.byteLength) / BYTES_PER_MS / 1000;
        this.skippedSeconds -= this.preRollBytes / BYTES_PER_MS / 1000; // pre-roll was counted as skipped
        this.preRoll = [];
        this.preRollBytes = 0;
        return { send, closed: false };
      }
      this.sentSeconds += ms / 1000;
      return { send: [pcm], closed: false };
    }

    if (this.open) {
      this.quietMs += ms;
      this.sentSeconds += ms / 1000;
      if (this.quietMs >= this.hangoverMs) {
        this.open = false;
        this.quietMs = 0;
        return { send: [pcm], closed: true };
      }
      return { send: [pcm], closed: false };
    }

    this.skippedSeconds += ms / 1000;
    this.preRoll.push(pcm);
    this.preRollBytes += pcm.byteLength;
    while (this.preRoll.length > 1 && this.preRollBytes - this.preRoll[0].byteLength >= this.preRollMs * BYTES_PER_MS) {
      this.preRollBytes -= this.preRoll.shift()!.byteLength;
    }
    return { send: [], closed: false };
  }
}
