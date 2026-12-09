import { useEffect, useRef, useState } from 'react';
import { RELEASE_NOTES, type ReleaseState } from '@clariprompt/shared/release-notes';
import { t } from '../i18n';
import { Alert } from './ui';

function NotesDialog({ version, onClose }: { version: string; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const notes = RELEASE_NOTES.find(r => r.version === version);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => { ref.current?.close(); opener?.focus(); };
  }, []);
  async function dismiss() {
    if (busy) return;
    setBusy(true); setError('');
    try { await window.clariprompt.releases?.dismiss(version); onClose(); }
    catch { setError(t('release.saveError')); }
    finally { setBusy(false); }
  }
  return <dialog ref={ref} className="modal release-notes" aria-labelledby="release-notes-title" onCancel={e => { e.preventDefault(); void dismiss(); }}>
    <div className="eyebrow">ClariPrompt {version}</div><h2 id="release-notes-title">{t('release.title')}</h2>
    <ul>{notes?.items.map(key => <li key={key}>{t(key)}</li>)}</ul>
    {error && <Alert>{error}</Alert>}
    {error && <button className="btn" onClick={onClose}>{t('common.close')}</button>}
    <button className="btn btn-primary" disabled={busy} onClick={() => void dismiss()}>{t('release.done')}</button>
  </dialog>;
}

export function WhatsNewNotice({ running }: { running: boolean }) {
  const [release, setRelease] = useState<ReleaseState | null>(null);
  useEffect(() => {
    let active = true;
    void window.clariprompt.releases?.state().then(state => { if (active && state.unread && RELEASE_NOTES.some(r => r.version === state.version)) setRelease(state); }, () => undefined);
    return () => { active = false; };
  }, []);
  return release && !running ? <NotesDialog version={release.version} onClose={() => setRelease(null)} /> : null;
}

export function WhatsNewButton() {
  const [version, setVersion] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let active = true;
    void window.clariprompt.releases?.state().then(state => { if (active && RELEASE_NOTES.some(r => r.version === state.version)) setVersion(state.version); }, () => undefined);
    return () => { active = false; };
  }, []);
  return version ? <><button className="btn btn-ghost" onClick={() => setOpen(true)}>{t('release.title')}</button>{open && <NotesDialog version={version} onClose={() => setOpen(false)} />}</> : null;
}
