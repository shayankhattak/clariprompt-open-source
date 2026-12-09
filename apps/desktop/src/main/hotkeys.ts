/**
 * Global shortcuts, chosen in Settings → Shortcuts. Start/stop works from any app all the time; the others only
 * while a call is running, so ClariPrompt doesn't hold on to keys other apps use (Word, Excel…) between calls.
 * Electron says when another app already owns a shortcut; the status is shown next to each one.
 */
import { globalShortcut } from 'electron';
import { HOTKEY_ACTIONS, type HotkeyAction, type Hotkeys, type HotkeyStatus } from '@clariprompt/shared/types';

export type HotkeyHandlers = Record<HotkeyAction, () => void>;
export type HotkeyState = Record<HotkeyAction, HotkeyStatus>;

const registered = new Map<HotkeyAction, string>();
let state: HotkeyState = { toggle: 'off', suggest: 'off', overlay: 'off', screen: 'off' };

export const hotkeyState = (): HotkeyState => state;

/**
 * Register what should be active now. `call`: a call is running; `answers`: it has a profile (screen reading).
 * Returns the new status of every action.
 */
export function applyHotkeys(keys: Hotkeys, active: { call: boolean; answers: boolean }, handlers: HotkeyHandlers): HotkeyState {
  const wanted = (action: HotkeyAction): boolean =>
    action === 'toggle' ? true : action === 'screen' ? active.call && active.answers : active.call;
  const next = { ...state };
  for (const action of HOTKEY_ACTIONS) {
    const accelerator = keys[action];
    const current = registered.get(action);
    if (current && (current !== accelerator || !wanted(action))) {
      globalShortcut.unregister(current);
      registered.delete(action);
    }
    if (!accelerator) next[action] = 'off';
    else if (!wanted(action)) next[action] = 'idle';
    else if (registered.get(action) === accelerator) next[action] = 'ok';
    else {
      let ok = false;
      try {
        ok = globalShortcut.register(accelerator, handlers[action]);
      } catch {
        ok = false; // Electron rejects shortcuts it can't parse
      }
      if (ok) registered.set(action, accelerator);
      next[action] = ok ? 'ok' : 'taken';
    }
  }
  state = next;
  return state;
}

export function releaseHotkeys(): void {
  for (const accelerator of registered.values()) globalShortcut.unregister(accelerator);
  registered.clear();
}
