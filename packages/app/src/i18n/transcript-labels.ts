import { MODES, type Mode } from '@clariprompt/shared/modes';
import type { TranscriptLabels } from '@clariprompt/shared/transcript';
import type { MessageKey } from './en';

/** The readable transcript's words in a screen language, from that language's texts ({date} and {n} stay). */
export function transcriptLabels(text: (key: MessageKey) => string, locale: string): TranscriptLabels {
  const modes = Object.fromEntries((Object.keys(MODES) as Mode[]).map((m) => [m, text(`mode.${m}.label` as MessageKey)]));
  return {
    locale,
    heading: text('md.heading'),
    profile: text('md.profile'),
    context: text('md.context'),
    with: text('md.with'),
    suggested: text('md.suggested'),
    me: text('common.me'),
    them: text('common.them'),
    speaker: text('md.speaker'),
    modes,
  };
}
