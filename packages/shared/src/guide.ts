/**
 * Guided profile setup: a few specific questions per call type, asked one per screen, instead of a blank box.
 * The words (question, example, note title) live in the app's translations under guide.<mode>.<slot>.*;
 * this file holds the structure both apps share.
 */
import type { Mode } from './modes';

export interface GuideStep {
  /** Stable name of what is asked for (cv, jd, pricing…). Phase 2 reuses saved answers by slot. */
  slot: string;
  /** One line (a role, a client) or a longer text. */
  input: 'short' | 'long';
  optional?: boolean;
  /** Offer "Attach a file" on this step (a CV, a price list). */
  files?: boolean;
  /** The answer also names the profile ("Senior PM at Acme"), when the user hasn't named it. */
  names?: boolean;
  /** The same for every profile of this kind (a CV, prices): saved to My info and offered to the next profile. */
  reusable?: boolean;
}

/** The My info slot a guided answer is saved under: per call type, since "projects" means different things. */
export const librarySlot = (mode: Mode, slot: string): string => `${mode}.${slot}`;

export const GUIDE: Record<Mode, GuideStep[]> = {
  client: [
    { slot: 'client', input: 'short', optional: true, names: true },
    { slot: 'services', input: 'long', reusable: true },
    { slot: 'projects', input: 'long', files: true },
    { slot: 'approvals', input: 'long', optional: true, reusable: true },
  ],
  job: [
    { slot: 'role', input: 'long', reusable: true },
    { slot: 'projects', input: 'long', files: true },
    { slot: 'people', input: 'long', optional: true, reusable: true },
  ],
  interview: [
    { slot: 'role', input: 'short', optional: true, names: true },
    { slot: 'cv', input: 'long', files: true, reusable: true },
    { slot: 'jd', input: 'long', optional: true, files: true },
    { slot: 'story', input: 'long', optional: true, reusable: true },
  ],
  sales: [
    { slot: 'offer', input: 'long', reusable: true },
    { slot: 'pricing', input: 'long', files: true, reusable: true },
    { slot: 'objections', input: 'long', optional: true, reusable: true },
    { slot: 'proof', input: 'long', optional: true, files: true, reusable: true },
  ],
  custom: [{ slot: 'anything', input: 'long', files: true }],
};

/** The note a guided answer becomes: its label as the first line, so it is also the note's title. */
export function guideNote(label: string, answer: string): string {
  return `${label.trim()}\n\n${answer.trim()}`;
}
