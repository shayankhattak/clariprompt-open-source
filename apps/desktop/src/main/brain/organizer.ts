/** Merges a profile's new raw notes into its organized knowledge base, via ClariPrompt. */
import type { Profile } from '@clariprompt/shared/types';
import { organize } from '@clariprompt/app/engine/features';
import { getProfile, pendingNotes, saveOrganized } from '../profiles';
import { getSettings } from '../settings';
import { organizeIntake } from '@clariprompt/app/engine/intake';
import { actIntake, readIntake, savedIntakeSession } from '../intake-store';
import { getProfileForUse } from '../profiles';
import { dataDir } from '../paths';

export async function organizeBrain(profileId: string): Promise<Profile> {
  if (savedIntakeSession(profileId)) {
    const owner = dataDir(), check = () => { if (dataDir() !== owner) throw Error('Your account changed.'); };
    await organizeIntake({ read: async id => { check(); return readIntake(id); }, act: async (id, action) => { check(); return actIntake(id, action); }, profile: async id => { check(); return getProfile(id); }, depth: async () => { check(); return getSettings().proDepth; }, language: async () => getSettings().uiLanguage || 'en' }, profileId);
    return getProfileForUse(profileId);
  }
  const profile = getProfile(profileId);
  const pending = pendingNotes(profileId);
  if (pending.length === 0 && !profile.brain.trim()) throw new Error('Add some information first.');
  const out = await organize({
    depth: getSettings().proDepth,
    profile: { name: profile.name, mode: profile.mode, brain: profile.brain },
    notes: pending.map((n) => ({ kind: n.kind, title: n.title, content: n.content })),
  });
  const current = getProfile(profileId);
  if (current.brain !== profile.brain || current.name !== profile.name || current.organizedAt !== profile.organizedAt) {
    throw new Error('This profile changed while organizing. Your edits were preserved. Please organize again.');
  }
  return saveOrganized(
    profileId,
    out.brain,
    out.conflicts,
    out.gaps,
    pending.map((n) => n.id),
    { profile, notes: pending },
  );
}
