import { LIMITS } from './api';
import type { Mode } from './modes';

export const ORGANIZE_MAX_REQUEST_BYTES = 30 * 1024 * 1024;
export const ORGANIZE_MAX_NOTES = LIMITS.organizeNotes;
export const MAX_TEXT_NOTE_CHARS = LIMITS.organizeNoteChars;
export interface OrganizationNote { kind: 'text' | 'pdf' | 'image'; title: string; content: string; mediaType?: string }
export interface OrganizationProfile { name: string; mode: Mode; brain: string }
export interface OrganizationSnapshot { profile: OrganizationProfile & { organizedAt: number | null }; notes: (OrganizationNote & { id: number })[] }
export function assertOrganizationUnchanged(expected: OrganizationSnapshot, profile: OrganizationSnapshot['profile'], notes: (OrganizationNote & { id: number })[]): void {
  if (profile.name !== expected.profile.name || profile.mode !== expected.profile.mode || profile.brain !== expected.profile.brain || profile.organizedAt !== expected.profile.organizedAt || expected.notes.some(original => {
    const current = notes.find(note => note.id === original.id);
    return !current || current.kind !== original.kind || current.title !== original.title || current.content !== original.content;
  })) throw new Error('This profile or its source notes changed while organizing. Your edits were preserved. Review them before organizing again.');
}
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

/** Exact UTF-8 JSON size, including escaping, base64, envelope and a UUID request ID. */
export function organizationRequestBytes(profile: OrganizationProfile, notes: readonly OrganizationNote[]): number {
  const envelope = bytes({ requestId: '00000000-0000-4000-8000-000000000000', depth: 'thorough', profile: { name: profile.name, mode: profile.mode, brain: profile.brain }, notes: [] });
  return envelope + notes.reduce((sum, note) => sum + bytes({ kind: note.kind, title: note.title, content: note.content, ...(note.mediaType ? { mediaType: note.mediaType } : {}) }), 0) + Math.max(0, notes.length - 1);
}

/** Admission and paid-request preflight share the server's actual limits. Never discard old notes. */
export function assertOrganizationFits(profile: OrganizationProfile, notes: readonly OrganizationNote[]): void {
  if (profile.name.length > 120 || notes.some(note => note.title.length > 200)) throw new Error('A profile or source-note title is too long to organize. Shorten it, or reimport the source with a shorter filename.');
  if (profile.brain.length > LIMITS.brainChars * 2) throw new Error('This profile is too long to organize. Save a copy and shorten its existing knowledge before trying again.');
  if (notes.some(note => note.kind === 'text' && note.content.length > LIMITS.organizeNoteChars)) throw new Error('A pending text note exceeds 200,000 characters. Save a copy and split it into smaller notes.');
  if (notes.length > LIMITS.organizeNotes) throw new Error(`This profile can organize up to ${LIMITS.organizeNotes} pending notes at a time. Organize the current notes before adding more. If an older import already exceeds this limit, move some pending notes to another profile or remove them after saving a copy.`);
  if (organizationRequestBytes(profile, notes) > ORGANIZE_MAX_REQUEST_BYTES) throw new Error('These pending documents and the existing profile exceed the 30 MB organization request limit after encoding. Organize the current notes first, or use smaller documents in another profile. Keep a copy before removing pending notes.');
}
