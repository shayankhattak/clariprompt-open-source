import { useEffect, useRef, useState } from 'react';
import type { Profile } from '@clariprompt/shared/types';
import { cleanError } from '../liveState';
import { Alert, Icon } from './ui';
import { t } from '../i18n';
import { tx } from '../i18n/rich';

/** Paste a job description into the selected profile right before a call. It is added and learned in one step. */
export function JobDescriptionDialog({ profile, onClose, onDone }: { profile: Profile; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'' | 'adding' | 'organizing'>('');
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ ok: boolean; message: string } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { dialog.current?.close(); opener?.focus(); };
  }, []);

  async function add() {
    setError('');
    try {
      setBusy('adding');
      await window.clariprompt.notes.add(profile.id, `JOB DESCRIPTION (target role for my next interview)\n\n${text}`);
    } catch (e) {
      setError(cleanError(e));
      setBusy('');
      return;
    }
    // Added: it already counts in calls. Learning it makes answers link the CV to the role.
    try {
      setBusy('organizing');
      await window.clariprompt.profiles.organize(profile.id);
      setDone({ ok: true, message: t('jd.doneOrganized') });
    } catch (e) {
      setDone({ ok: false, message: t('profiles.savedNotUpdated', { error: cleanError(e) }) });
    } finally {
      setBusy('');
      onDone();
    }
  }

  return (
      <dialog ref={dialog} className="modal job-context-dialog" aria-labelledby="job-dialog-title" aria-busy={!!busy} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
        <div className="card-head">
          <span className="card-icon">
            <Icon name="briefcase" />
          </span>
          <div style={{ flex: 1 }}>
            <h2 id="job-dialog-title">{t('jd.title')}</h2>
            <div className="sub">{tx('jd.sub', { name: <b>{profile.name}</b> })}</div>
          </div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} disabled={busy !== ''} title={t('common.close')} aria-label={t('common.close')}>
            <Icon name="x" />
          </button>
        </div>
        <textarea
          aria-label={t('jd.aria')}
          autoFocus
          rows={12}
          maxLength={8000}
          placeholder={t('jd.placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy !== '' || !!done}
        />
        {error && <div style={{ marginTop: 12 }}><Alert>{error}</Alert></div>}
        <div className="row" style={{ marginTop: 16 }}>
          {done ? (
            <>
              <div style={{ flex: 1 }}><Alert kind={done.ok ? 'success' : 'warn'}>{done.message}</Alert></div>
              <button className="btn btn-primary" onClick={onClose}>{t('common.done')}</button>
            </>
          ) : (
            <>
              <span className="small muted" style={{ flex: 1 }}>{t('jd.hint')}</span>
              <button className="btn btn-primary" disabled={!text.trim() || busy !== ''} onClick={() => void add()}>
                {busy ? <span className="spinner" /> : <Icon name="plus" size="sm" />}
                {busy === 'organizing' ? t('profiles.organizing') : busy === 'adding' ? t('jd.adding') : t('jd.addOrganize')}
              </button>
            </>
          )}
        </div>
      </dialog>
  );
}
