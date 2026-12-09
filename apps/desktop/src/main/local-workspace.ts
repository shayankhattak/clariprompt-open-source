import { app } from 'electron';
import { createLocalWorkspace } from './local-workspace-store';
export const localWorkspace = createLocalWorkspace(() => app.getPath('userData'));
