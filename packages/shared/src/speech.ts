/**
 * Speech recognition timing, shared by the relay (the provider's parameters) and the apps (the silence gate),
 * so the two can never drift apart.
 */

/** The provider ends a sentence (speech_final) after this much silence. */
export const ENDPOINTING_MS = 300;
/** The provider reports UtteranceEnd after a gap of this much silence in the audio it receives. */
export const UTTERANCE_END_MS = 1_000;
/** One capture chunk: the gate hears the end of speech up to this late. */
export const CAPTURE_CHUNK_MS = 100;

/**
 * Silence still sent after speech stops, before the gate closes (and sends Finalize). Audio is billed per
 * second sent, so this is kept short, but always longer than UTTERANCE_END_MS by a chunk: the provider must
 * receive the whole gap to report UtteranceEnd. An utterance is closed by any of three signals (speech_final
 * after ENDPOINTING_MS, the answer to Finalize when the gate closes, UtteranceEnd), and with this hangover
 * all three still arrive; Finalize does not depend on the gap at all.
 */
export const SILENCE_HANGOVER_MS = UTTERANCE_END_MS + CAPTURE_CHUNK_MS;
