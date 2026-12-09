/** Shared device preferences plus personal voice settings in the current account's data directory. */
import { app } from 'electron';
import { dataDir } from './paths';
import { createSettingsStore } from './settings-store';

const store=createSettingsStore(
  ()=>app.getPath('userData'),
  ()=>dataDir(),
);
export const getSettings=store.get;
export const updateSettings=store.set;
