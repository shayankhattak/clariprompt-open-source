/** Practice: one spoken answer. A speech stream on the mic, with final utterances kept in order. */
import type { TranscriptUpdate } from '@clariprompt/shared/types';
import { SpeechStream } from './speech';
import type { SpeechOptions } from './speech';

export class AnswerListener {
  private readonly finals = new Map<string, string>();
  private readonly stream: SpeechStream;

  constructor(
    private readonly onUpdate: (u: TranscriptUpdate) => void,
    onError: (message: string) => void,
    options: SpeechOptions = { purpose: 'practice' },
  ) {
    // Pauses while thinking are not sent: transcription is billed per second of audio.
    this.stream = new SpeechStream('me', (u) => this.update(u), onError, { skipSilence: true, ...options });
  }

  open = () => this.stream.open();
  audio = (pcm: Uint8Array) => this.stream.send(pcm);

  private update(u: TranscriptUpdate) {
    if (u.final) {
      if (u.text) this.finals.set(u.id, u.text);
      else this.finals.delete(u.id);
    }
    this.onUpdate(u);
  }

  /** Flush the stream and return everything said. */
  async stop(): Promise<string> {
    await this.stream.close();
    return [...this.finals.values()].join(' ').trim();
  }
}
