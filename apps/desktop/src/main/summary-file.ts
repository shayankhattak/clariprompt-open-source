import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { insertSummary } from '@clariprompt/app/engine/summary';
import type { CallSummary } from '@clariprompt/shared/types';

/** Put the summary right after the header of a saved Markdown transcript. */
export function insertSummaryIntoFile(file: string, s: CallSummary): void {
  if (!existsSync(file)) return;
  writeFileSync(file, insertSummary(readFileSync(file, 'utf8'), s));
}
