import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { ReleaseState } from '@clariprompt/shared/release-notes';

export function createReleaseStore(directory: () => string, version: string) {
  const file = () => path.join(directory(), 'release-seen.json');
  const save = () => {
    mkdirSync(directory(), { recursive: true });
    writeFileSync(file() + '.tmp', JSON.stringify({ version }), { mode: 0o600 });
    renameSync(file() + '.tmp', file());
  };
  return {
    state(): ReleaseState {
      try {
        const value = JSON.parse(readFileSync(file(), 'utf8'));
        return { version, unread: typeof value.version === 'string' && value.version !== version };
      } catch {
        // Existing users see the new notes once. A fresh install establishes a baseline.
        if (existsSync(path.join(directory(), 'account.json'))) return { version, unread: true };
        save(); return { version, unread: false };
      }
    },
    dismiss(input: string) { if (input !== version) throw new Error('Release version changed.'); save(); },
  };
}
