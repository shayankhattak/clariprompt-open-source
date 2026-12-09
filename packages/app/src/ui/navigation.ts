import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { isLocal, isWeb } from '../bridge';
import { useAccount } from './account';
import { confirmLeave } from './ui';

const tabs = ['live', 'practice', 'history', 'profiles', 'settings', 'meetings', 'memory', 'work'] as const;
export type WorkspaceTab = typeof tabs[number];
export function workspaceTab(value: string | null): WorkspaceTab | null {
  return tabs.includes(value as WorkspaceTab) ? value as WorkspaceTab : null;
}

/** The sidebar, in groups: calls, what ClariPrompt knows, the wider workspace. Settings sits apart at the bottom. */
export const NAV_GROUPS: { label: 'nav.groupCalls' | 'nav.groupKnowledge' | 'nav.groupWorkspace'; tabs: WorkspaceTab[] }[] = [
  { label: 'nav.groupCalls', tabs: ['live', 'practice', 'history'] },
  { label: 'nav.groupKnowledge', tabs: ['profiles', 'memory'] },
  { label: 'nav.groupWorkspace', tabs: ['meetings', 'work'] },
];

/** Screens this host offers (the workspace and workflow screens need their bridges). */
export function tabAvailable(tab: WorkspaceTab): boolean {
  if (isLocal() && (tab === 'meetings' || tab === 'work')) return false;
  if (tab === 'work') return !!window.clariprompt.workspace;
  if (tab === 'meetings' || tab === 'memory') return !!window.clariprompt.workflow;
  return true;
}

/** Every available screen in sidebar order, Settings last: Ctrl+1… follows this order. */
export function visibleTabs(): WorkspaceTab[] {
  return [...NAV_GROUPS.flatMap((g) => g.tabs).filter(tabAvailable), 'settings'];
}

/** Account-scoped, tab-lifetime preferences only. Never store unsaved document content here. */
export function useScreenState<T extends string | null>(key: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const { state } = useAccount();
  const storageKey = `workspace.v1:${state.account?.id ?? state.account?.email ?? 'guest'}:${key}`;
  const [value, setValue] = useState<T>(() => {
    try { const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'); return typeof saved === 'string' && saved.length <= 2000 ? saved as T : initial; }
    catch { return initial; }
  });
  useEffect(() => { try { sessionStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* storage is optional */ } }, [storageKey, value]);
  return [value, setValue];
}

/** Web URLs expose only the destination, not private searches or document contents. */
export function useWorkspaceNavigation() {
  const [saved, setSaved] = useScreenState<WorkspaceTab>('tab', 'live');
  const [tab, setTab] = useState<WorkspaceTab>(() => workspaceTab(new URL(location.href).searchParams.get('screen')) ?? workspaceTab(saved) ?? 'live');
  const navigate = (next: WorkspaceTab, replace = false) => {
    setTab(next); setSaved(next);
    if (isWeb()) { const url = new URL(location.href); url.searchParams.set('screen', next); if (url.href !== location.href) history[replace ? 'replaceState' : 'pushState'](null, '', url); }
  };
  useEffect(() => {
    if (!isWeb()) return;
    if (tab !== 'live' || new URL(location.href).searchParams.has('screen')) navigate(tab, true);
    const pop = () => {
      const next = workspaceTab(new URL(location.href).searchParams.get('screen')) ?? 'live';
      if (next !== tab && !confirmLeave()) { const url = new URL(location.href); url.searchParams.set('screen', tab); history.pushState(null, '', url); return; }
      setTab(next); setSaved(next);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [tab]);
  return [tab, navigate] as const;
}
