import { secureIpc } from './security';
import { BrowserWindow, dialog } from 'electron';
import { isMode, MODES } from '@clariprompt/shared/modes';
import { organizeBrain } from './brain/organizer';
import { createLibraryItem, deleteLibraryItem, listLibrary, saveNoteToLibrary, updateLibraryItem, useLibraryItem } from './library';
import { actIntake, actIntakeSession, openIntake, readIntake, saveIntakeDraft } from './intake-store';
import { IntakeAction, UsePolicy } from '@clariprompt/shared/intake';
import { organizeIntake } from '@clariprompt/app/engine/intake';
import { readIntakeDocument } from '@clariprompt/shared/intake-import';
import { getProfile } from './profiles';
import { getSettings } from './settings';
import { dataDir } from './paths';
import { readFileSync, statSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import {
  addFileNotes,
  addTextNote,
  createProfile,
  deleteNote,
  deleteProfile,
  duplicateProfile,
  listNotes,
  listProfiles,
  updateProfile,
} from './profiles';

const str = (v: unknown, what: string): string => {
  if (typeof v !== 'string') throw new Error(`Invalid ${what}`);
  return v;
};

export function registerProfileIpc(): void {
  secureIpc.handle('intake:read', (_e, id: unknown) => openIntake(str(id, 'profile id')));
  secureIpc.handle('intake:act-session', (_e, id: unknown, action: unknown) => actIntakeSession(str(id, 'profile id'), IntakeAction.parse(action)));
  secureIpc.handle('intake:act', (_e, id: unknown, action: unknown) => actIntake(str(id, 'profile id'), IntakeAction.parse(action)));
  secureIpc.handle('intake:draft', (_e, id: unknown, text: unknown, revision: unknown) => {
    if (!Number.isSafeInteger(revision) || Number(revision) < 0) throw Error('Invalid draft revision.');
    return saveIntakeDraft(str(id, 'profile id'), str(text, 'draft'), Number(revision));
  });
  secureIpc.handle('intake:organize', async (_e, id: unknown) => {
    const owner = dataDir();
    const check = () => { if (dataDir() !== owner) throw Error('Your account changed. Reopen the profile.'); };
    return organizeIntake({ read: async id => { check(); return readIntake(id); }, act: async (id, a) => { check(); return actIntake(id, a); }, profile: async id => { check(); return getProfile(id); }, depth: async () => { check(); return getSettings().proDepth; }, language: async () => getSettings().uiLanguage || 'en' }, str(id, 'profile id'));
  });
  secureIpc.handle('intake:files', async (e, profileId: unknown, rawPolicy: unknown) => {
    const id = str(profileId, 'profile id'), policy = UsePolicy.parse(rawPolicy), owner = dataDir();
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts: Electron.OpenDialogOptions = { title: 'Add profile sources', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documents and images', extensions: ['pdf', 'docx', 'txt', 'md', 'png', 'jpg', 'jpeg', 'webp', 'gif'] }] };
    const chosen = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    const skipped: string[] = [];
    for (const file of chosen.filePaths) {
      if (dataDir() !== owner) throw Error('Your account changed. No more files were imported.');
      try {
        const source = await readIntakeDocument({ name: path.basename(file), size: statSync(file).size, bytes: async () => new Uint8Array(readFileSync(file)), text: async () => readFileSync(file, 'utf8'), base64: async bytes => Buffer.from(bytes).toString('base64'), inflateRaw: async bytes => new Uint8Array(inflateRawSync(bytes, { maxOutputLength: 8 * 1024 * 1024 })) }, id, policy);
        if (dataDir() !== owner) throw Error('Your account changed.');
        actIntake(id, { type: 'capture', operationId: source.id, sources: [source] });
      } catch (error) { skipped.push(`${path.basename(file)}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    return { bundle: readIntake(id), skipped };
  });
  secureIpc.handle('profiles:list', () => listProfiles());

  secureIpc.handle('profiles:create', (_e, mode: unknown, name: unknown) => {
    if (!isMode(mode)) throw new Error('Invalid mode');
    return createProfile(mode, typeof name === 'string' && name.trim() ? name : MODES[mode].label);
  });

  secureIpc.handle('profiles:update', (_e, id: unknown, patch: unknown) => {
    const p = (patch ?? {}) as { name?: unknown; brain?: unknown; mode?: unknown };
    if (p.mode !== undefined && !isMode(p.mode)) throw new Error('Invalid mode');
    return updateProfile(str(id, 'id'), {
      name: typeof p.name === 'string' ? p.name : undefined,
      brain: typeof p.brain === 'string' ? p.brain : undefined,
      mode: isMode(p.mode) ? p.mode : undefined,
    });
  });

  secureIpc.handle('profiles:duplicate', (_e, id: unknown, name: unknown) => duplicateProfile(str(id, 'id'), typeof name === 'string' ? name : ''));

  secureIpc.handle('profiles:delete', (_e, id: unknown) => deleteProfile(str(id, 'id')));

  secureIpc.handle('profiles:organize', (_e, id: unknown) => organizeBrain(str(id, 'id')));

  secureIpc.handle('notes:list', (_e, profileId: unknown) => listNotes(str(profileId, 'profile id')));

  secureIpc.handle('notes:add', (_e, profileId: unknown, text: unknown) => {
    addTextNote(str(profileId, 'profile id'), str(text, 'text'));
  });

  secureIpc.handle('notes:add-files', async (e, profileId: unknown) => {
    const id = str(profileId, 'profile id');
    const win = BrowserWindow.fromWebContents(e.sender);
    const opts: Electron.OpenDialogOptions = {
      title: 'Add documents',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Documents', extensions: ['pdf', 'docx', 'txt', 'md'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled) return [];
    return addFileNotes(id, res.filePaths);
  });

  const slot = (v: unknown): string | null => (typeof v === 'string' && v ? v.slice(0, 100) : null);
  secureIpc.handle('library:list', () => listLibrary());
  secureIpc.handle('library:create', (_e, s: unknown, content: unknown) => createLibraryItem(slot(s), str(content, 'text')));
  secureIpc.handle('library:update', (_e, id: unknown, content: unknown) => updateLibraryItem(str(id, 'id'), str(content, 'text')));
  secureIpc.handle('library:delete', (_e, id: unknown) => deleteLibraryItem(str(id, 'id')));
  secureIpc.handle('library:use', (_e, id: unknown, profileId: unknown) => useLibraryItem(str(id, 'id'), str(profileId, 'profile id')));
  secureIpc.handle('library:save-note', (_e, noteId: unknown, s: unknown) => {
    if (typeof noteId !== 'number') throw new Error('Invalid note id');
    return saveNoteToLibrary(noteId, slot(s));
  });

  secureIpc.handle('notes:delete', (_e, id: unknown) => {
    if (typeof id !== 'number') throw new Error('Invalid note id');
    deleteNote(id);
  });
}
