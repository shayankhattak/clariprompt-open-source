/**
 * Splits a knowledge base into its "## " sections for editing one at a time, and joins it back.
 * Lossless: joining unedited sections returns the exact original text.
 */
export interface Section {
  /** The section's title, or null for any text before the first "## " heading. */
  title: string | null;
  /** The raw heading line including its line break ('' for the text before the first heading). */
  heading: string;
  body: string;
}

export function splitSections(markdown: string): Section[] {
  const sections: Section[] = [];
  const re = /^##[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/gm;
  let last = 0;
  let current: Section = { title: null, heading: '', body: '' };
  for (const m of markdown.matchAll(re)) {
    current.body = markdown.slice(last, m.index);
    if (current.title !== null || current.body !== '') sections.push(current);
    current = { title: m[1], heading: m[0], body: '' };
    last = m.index + m[0].length;
  }
  current.body = markdown.slice(last);
  if (current.title !== null || current.body !== '' || sections.length === 0) sections.push(current);
  return sections;
}

/**
 * The whole text with one section's body replaced, always rebuilt from the sections as they were when editing began.
 * Re-splitting after every keystroke would turn a typed "## " heading into a new section and duplicate text.
 */
export function replaceSection(base: Section[], index: number, text: string): string {
  return joinSections(base.map((x, j) => (j === index ? withSectionText(x, text, j === base.length - 1) : x)));
}

export function joinSections(sections: Section[]): string {
  return sections.map((s) => s.heading + s.body).join('');
}

/** Text without the blank lines around it (indentation of the first line is kept). */
const tidy = (text: string) => text.replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd();

/** The body as shown in an editor: without the blank lines around it. */
export const sectionText = (s: Section): string => tidy(s.body);

/**
 * The section with its body replaced by edited text. Keeps the original spacing around the body, and always
 * leaves a blank line before the next heading so that heading can never run into the edited text.
 */
export function withSectionText(s: Section, text: string, isLast: boolean): Section {
  const lead = s.title === null ? '' : (/^\s*/.exec(s.body)?.[0] ?? '');
  const trail = /\s*$/.exec(s.body)?.[0] ?? '';
  const end = isLast ? trail || '\n' : trail.includes('\n\n') ? trail : '\n\n';
  const body = tidy(text);
  return { ...s, body: body ? lead + body + end : isLast ? '' : '\n' };
}
