import { eligibleSources, INTAKE_LIMITS, isReview, type IntakeAction, type IntakeBundle } from '@clariprompt/shared/intake';
import type { Profile, ProDepth } from '@clariprompt/shared/types';
import { organize } from './features';
import { assertOrganizationFits } from '@clariprompt/shared/organization-input';
import { validatePdfBase64 } from '@clariprompt/shared/pdf';
import { LIMITS, OrganizeBody } from '@clariprompt/shared/api';

export interface IntakeRepository {
  read(profileId: string): Promise<IntakeBundle>;
  act(profileId: string, action: IntakeAction): Promise<IntakeBundle>;
  profile(profileId: string): Promise<Profile>;
  depth(): Promise<ProDepth>;
  language?(): Promise<string>;
}

/** The accepted review, in section order, is sent as the existing knowledge; earlier corrections carry forward. */
export function currentReviewText(bundle: IntakeBundle): string {
  return eligibleSources(bundle).filter(isReview).sort((a, b) => a.createdAt - b.createdAt || a.sectionIndex - b.sectionIndex).map(v => v.content).join('');
}
/** Primary sources only: accepted reviews are organize input as knowledge, never as notes to re-summarize. */
export function organizableSources(bundle: IntakeBundle) {
  return eligibleSources(bundle).filter(v => !isReview(v));
}
/** Keep whole lines; report the cut so the review screen can warn instead of hiding it. */
export function boundedOrganized(brain: string): { brain: string; truncated: boolean } {
  if (brain.length <= INTAKE_LIMITS.organizedChars) return { brain, truncated: false };
  const cut = brain.lastIndexOf('\n', INTAKE_LIMITS.organizedChars - 1);
  return { brain: brain.slice(0, cut > INTAKE_LIMITS.organizedChars / 2 ? cut + 1 : INTAKE_LIMITS.organizedChars), truncated: true };
}

/** No retries here: a dropped response can already have been charged by the existing API. */
export async function organizeIntake(repo: IntakeRepository, profileId: string): Promise<IntakeBundle> {
  const [before, profile, depth] = await Promise.all([repo.read(profileId), repo.profile(profileId), repo.depth()]);
  const sources = organizableSources(before), knowledge = currentReviewText(before);
  const language = await repo.language?.() ?? 'en';
  if (!sources.length) throw Error('Add a source that is allowed to use AI first. Local-only information stays on this device.');
  const jobId = crypto.randomUUID(), revision = before.session.revision;
  // Reject malformed/oversized batches before reserving a job or making a paid request. Later batches carry the first
  // batch's result as their knowledge, so they are checked with room for the largest allowed knowledge text.
  const laterBrain = 'x'.repeat(LIMITS.brainChars * 2);
  for (let offset = 0; offset < sources.length; offset += LIMITS.organizeNotes) {
    const notes = sources.slice(offset, offset + LIMITS.organizeNotes).map(v => ({ kind: v.kind, title: v.title, content: v.content, ...(v.mediaType ? { mediaType: v.mediaType } : {}) }));
    const brain = offset === 0 ? knowledge : laterBrain;
    assertOrganizationFits({ name: profile.name, mode: profile.mode, brain }, notes);
    OrganizeBody.parse({ requestId: jobId, depth, profile: { name: profile.name, mode: profile.mode, brain }, notes });
    for (const source of notes) if (source.kind === 'pdf') await validatePdfBase64(source.content);
  }
  await repo.act(profileId, { type: 'start-job', id: jobId, revision });
  try {
    // Bounded batches (at most two for 100 sources). IDs remain stable for each attempted batch; never retry automatically.
    let brain = knowledge; const gaps: string[] = [], conflicts: string[] = [];
    for (let offset = 0; offset < sources.length; offset += LIMITS.organizeNotes) {
      const batch = sources.slice(offset, offset + LIMITS.organizeNotes);
      const current = await repo.read(profileId);
      if (current.session.revision !== revision || current.session.job?.id !== jobId || current.session.quarantined) throw Error('Sources or privacy choices changed. Start again only after reviewing the current inputs.');
      const result = await organize({ depth, language, profile: { name: profile.name, mode: profile.mode, brain }, notes: batch.map(v => ({ kind: v.kind, title: v.title, content: v.content, ...(v.mediaType ? { mediaType: v.mediaType as 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' } : {}) })) }, offset === 0 ? jobId : crypto.randomUUID());
      brain = result.brain;
      gaps.push(...result.gaps); conflicts.push(...result.conflicts);
    }
    const latestProfile = await repo.profile(profileId);
    if (latestProfile.mode !== profile.mode || latestProfile.name !== profile.name) throw Error('The call type or profile name changed while organizing. Your input was preserved; review the current profile before another attempt.');
    const bounded = boundedOrganized(brain);
    return repo.act(profileId, { type: 'end-job', id: jobId, revision, state: 'applied', error: '', result: { brain: bounded.brain, truncated: bounded.truncated, gaps: [...new Set(gaps)].slice(0, 6), conflicts: [...new Set(conflicts)].slice(0, 100) } });
  } catch (error) {
    // Keep data, and never imply that a network error means no credits were used.
    await repo.act(profileId, { type: 'end-job', id: jobId, revision, state: 'outcome-unknown', error: 'Processing did not finish here. It may have used credits. Your sources are saved; retry only when you choose.' }).catch(() => undefined);
    throw error;
  }
}
