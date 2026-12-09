/**
 * Stops paying twice for the other person's voice when the user is on speakers.
 *
 * Without headphones the microphone hears the call coming out of the speakers. That copy was transcribed (and
 * billed) on the mic stream too, then thrown away as an echo. Once echoes have been seen (the session decides,
 * from the transcript), the guard is switched on: while the other side is talking, the mic must be clearly
 * louder than the echo it normally hears before its silence gate opens. The user talking over them is usually
 * much louder at the mic than the echo is, so it still gets through; a quiet reply over loud audio may lose its
 * first words, which is why the user is told and offered headphones.
 *
 * With headphones nothing is heard while they talk: the guard notices (`echoGone`) and the session switches it
 * off again. When in doubt it lets audio through: missing the user's words is worse than paying for an echo.
 *
 * Levels are RMS of 16 kHz mono Int16 PCM, 0..1, as computed by rmsOf().
 */

/** Far-end audio counts as "them talking" above this level. */
const FAR_MIN = 0.01;
/** How long after the far end was loud it still counts: speaker → room → mic delay plus the room's echo tail. */
const HOLD_MS = 400;
/** The mic must be this many times louder than the expected echo to count as the user speaking (~+9.5 dB). */
const MARGIN = 3;
/** Never demand more than this level of the mic: a normal speaking voice always gets through. */
const MAX_MIN_LEVEL = 0.08;
/** The silence gate's own floor: a mic below it would not open the gate anyway. */
const MIC_SILENT = 0.006;
/**
 * "The echo has gone" after this much of them talking into a silent mic. Each chunk where the mic does hear
 * something while they talk takes back GONE_PENALTY times its length, so a steady echo never gets there.
 */
const GONE_AFTER_MS = 15_000;
const GONE_PENALTY = 5;
/**
 * The echo coupling (mic level ÷ far level while only the echo is heard) follows the lower edge of what the mic
 * hears: it falls quickly to an echo-only reading and rises only slowly, so the user talking over them for a
 * while does not teach the guard that their voice is "echo".
 */
const FALL = 0.3;
const RISE = 0.005;

export class EchoGuard {
  private on = false;
  private far: { at: number; level: number }[] = [];
  private coupling = 0;
  private quietMs = 0;

  get active(): boolean {
    return this.on;
  }

  activate(): void {
    if (this.on) return;
    this.on = true;
    this.coupling = 0;
    this.quietMs = 0;
  }

  deactivate(): void {
    this.on = false;
  }

  /** A chunk of the other side's audio (always fed, so the far level is ready the moment the guard switches on). */
  farChunk(level: number, now: number): void {
    this.far = this.far.filter((f) => now - f.at < HOLD_MS);
    if (level >= FAR_MIN) this.far.push({ at: now, level });
  }

  private farLevel(now: number): number {
    let max = 0;
    for (const f of this.far) if (now - f.at < HOLD_MS && f.level > max) max = f.level;
    return max;
  }

  /**
   * For a chunk of microphone audio: the level it must exceed to count as the user speaking (0 = no extra
   * requirement). Also learns the echo level, and watches for the echo disappearing.
   */
  micChunk(level: number, ms: number, now: number): { minLevel: number; echoGone: boolean } {
    if (!this.on) return { minLevel: 0, echoGone: false };
    const far = this.farLevel(now);
    if (far < FAR_MIN) return { minLevel: 0, echoGone: false };

    const ratio = level / far;
    if (this.coupling === 0) this.coupling = ratio;
    else this.coupling += (ratio - this.coupling) * (ratio < this.coupling ? FALL : RISE);

    // Headphones plugged in (or the speakers turned off): the mic stays silent while they talk.
    this.quietMs = level < MIC_SILENT ? this.quietMs + ms : Math.max(0, this.quietMs - ms * GONE_PENALTY);
    const echoGone = this.quietMs >= GONE_AFTER_MS;
    if (echoGone) this.quietMs = 0;
    return { minLevel: Math.min(MAX_MIN_LEVEL, this.coupling * far * MARGIN), echoGone };
  }
}
