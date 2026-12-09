/** How many transcript lines are rendered at once. Long calls keep every line, but only one window is in the DOM. */
export const TRANSCRIPT_WINDOW = 100;

/**
 * The slice of the transcript to render. A null offset follows the latest lines; a fixed offset keeps the reader's
 * place while new lines arrive.
 */
export function transcriptWindow(length: number, offset: number | null, size = TRANSCRIPT_WINDOW): { start: number; end: number } {
  const start = offset === null ? Math.max(0, length - size) : Math.max(0, Math.min(offset, Math.max(0, length - 1)));
  return { start, end: Math.min(length, start + size) };
}

/** The window offset that contains a given line, for jumping from notes to the transcript. */
export const windowFor = (index: number, size = TRANSCRIPT_WINDOW) => Math.floor(Math.max(0, index) / size) * size;
