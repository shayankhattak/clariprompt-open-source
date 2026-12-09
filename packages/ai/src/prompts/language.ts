/**
 * Language rules shared by every prompt, so ClariPrompt works the same in Urdu, Spanish or Japanese as in
 * English. The output labels the app parses (SAY:, POINTS:, SCORE:…) always stay in English.
 */
import { callLanguageName } from '@clariprompt/shared/languages';

/** What to say about the language of the call itself. */
export function callLanguageLine(callLanguage?: string): string {
  if (callLanguage === 'multi') return 'The speakers may use several languages and switch between them.';
  const name = callLanguageName(callLanguage);
  return name && name !== 'English' ? `The call is in ${name}.` : '';
}

/** The language for spoken answers: always the language the conversation is happening in. */
export function answerLanguageRule(callLanguage?: string): string {
  const name = callLanguageName(callLanguage);
  const fallback = name && name !== 'English' ? name : 'English';
  return `Write SAY, POINTS, CUES and NEXT in the language the other side is speaking right now (${fallback} unless the transcript shows another language), in natural, correctly spelled spoken ${fallback === 'English' ? 'language' : fallback} with its usual script. Keep the labels SAY:, POINTS:, CUES:, NEXT: and NOTE: in English.`;
}

/** The language for notes and summaries: the user's choice, or the conversation's. */
export function writtenLanguageRule(writeIn: string, callLanguage?: string): string {
  if (writeIn) return `Write every text field in ${writeIn}, whatever language the call was in. Keep names, numbers, product names and short quotes as they were said.`;
  const name = callLanguageName(callLanguage);
  return name && name !== 'English'
    ? `Write every text field in ${name}, the language of the call, using its usual script.`
    : 'Write every text field in the main language of the conversation (English if unclear).';
}
