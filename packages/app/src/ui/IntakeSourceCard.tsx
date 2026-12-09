import { useState } from 'react';
import type { IntakeAction, IntakeSource } from '@clariprompt/shared/intake';
import { formatDate, t } from '../i18n';
import { useUnsavedChanges, askConfirm } from './ui';

export function IntakeSourceCard({ source, included, disabled, onAction, onRefresh }: {
  source: IntakeSource; included: boolean; disabled: boolean; onAction: (action: IntakeAction) => Promise<boolean>; onRefresh?: () => Promise<boolean>;
}) {
  const [editing, setEditing] = useState<{ text: string; revision: number } | null>(null);
  const [originalOpen, setOriginalOpen] = useState(false), [versionsOpen, setVersionsOpen] = useState(false);
  useUnsavedChanges(!!editing && editing.text !== source.content);

  function downloadOriginal() {
    const blob = source.kind === 'text'
      ? new Blob([source.content], { type: 'text/plain;charset=utf-8' })
      : new Blob([Uint8Array.from(atob(source.content), c => c.charCodeAt(0))], { type: source.mediaType ?? 'application/pdf' });
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = source.kind === 'text' && !/\.\w{1,5}$/.test(source.title) ? `${source.title}.txt` : source.title; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <article className="card stack-sm">
    <div className="row wrap">
      <strong>{source.title}</strong>
      <span className="badge">{source.policy.processing === 'local-only' ? t('intake.localOnly') : !included ? t('intake.excluded') : t('intake.sourceBacked')}</span>
      <span className="tiny muted">{formatDate(source.updatedAt)}</span>
    </div>
    {editing ? <>
      <label className="field">
        <span>{t('intake.sourceText')}</span>
        <textarea rows={8} value={editing.text} maxLength={200_000} disabled={disabled} onChange={e => setEditing({ ...editing, text: e.target.value })} />
      </label>
      <p className="tiny muted">{t('intake.versionsHint')}</p>
      <div className="row wrap">
        <button className="btn" disabled={disabled || !editing.text.trim()} onClick={() => void onAction({ type: 'edit-source', sourceId: source.id, content: editing.text, expectedRevision: editing.revision }).then(saved => { if (saved) setEditing(null); })}>{t('profiles.saveChanges')}</button>
        <button className="btn btn-ghost" disabled={disabled} onClick={() => setEditing(null)}>{t('common.cancel')}</button>
      </div>
    </> : <>
      <p className="note-preview">{source.kind === 'text' ? source.content.slice(0, 240) : `${source.kind.toUpperCase()} · ${Math.round(source.content.length * .75 / 1024)} KB`}</p>
      <div className="row wrap">
        {source.kind === 'text' && <button className="btn btn-sm" disabled={disabled} onClick={() => setEditing({ text: source.content, revision: source.revision })}>{t('library.edit')}</button>}
      </div>
    </>}
    <details onToggle={e => setOriginalOpen(e.currentTarget.open)}>
      <summary>{t('intake.original')}</summary>
      {originalOpen && <>
        {source.kind === 'text' ? <pre className="intake-original">{source.content}</pre>
          : source.kind === 'image' ? <img src={`data:${source.mediaType};base64,${source.content}`} width={480} height={320} style={{ maxWidth: '100%', objectFit: 'contain' }} alt={source.title} /> : <p className="small muted">{t('intake.reviewHint')}</p>}
        <button className="btn btn-sm" onClick={downloadOriginal}>{t('intake.downloadOriginal')}</button>
      </>}
    </details>
    <details>
      <summary>{t('intake.manageSource')}</summary>
      <div className="stack-sm">
        {source.referenceId && onRefresh && <button className="btn btn-sm" disabled={disabled} onClick={() => void onRefresh()}>{t('intake.refreshSource')}</button>}
        <p className="tiny muted">{t('intake.privacyHint')}</p>
        <button className="btn btn-sm" disabled={disabled} onClick={() => void onAction({ type: 'policy', sourceId: source.id, policy: { ...source.policy, processing: source.policy.processing === 'allowed' ? 'local-only' : 'allowed' } })}>{source.policy.processing === 'allowed' ? t('intake.local') : t('intake.ai')}</button>
        <button className="btn btn-sm btn-ghost" disabled={disabled || !source.policy.context} onClick={() => { void askConfirm(t('intake.forgetConfirm')).then((ok) => { if (ok) void onAction({ type: 'forget', key: `source:${source.id}`, sourceIds: [source.id] }); }); }}>{t('intake.forget')}</button>
        {(!source.policy.context || source.restored) && <button className="btn btn-sm" disabled={disabled} onClick={() => { void askConfirm(t('intake.reintroduceConfirm')).then((ok) => { if (ok) void onAction({ type: 'reintroduce', sourceId: source.id }); }); }}>{t('intake.reintroduce')}</button>}
        <button className="btn btn-sm btn-danger-ghost" disabled={disabled} onClick={() => { void askConfirm(t('intake.removeConfirm'), { danger: true, confirmLabel: t('intake.remove') }).then((ok) => { if (ok) void onAction({ type: 'remove-source', sourceId: source.id }); }); }}>{t('intake.remove')}</button>
      </div>
    </details>
    {source.history.length > 0 && <details onToggle={e => setVersionsOpen(e.currentTarget.open)}>
      <summary>{t('intake.versions')}</summary>
      {versionsOpen && <>
        <p className="tiny muted">{t('intake.versionsHint')}</p>
        {source.history.map(h => <pre key={h.revision} className="intake-original">{formatDate(h.at)} · v{h.revision}{'\n'}{h.content}</pre>)}
        <button className="btn btn-sm btn-danger-ghost" disabled={disabled} onClick={() => { void askConfirm(t('intake.clearVersionsConfirm'), { danger: true }).then((ok) => { if (ok) void onAction({ type: 'clear-history', sourceId: source.id }); }); }}>{t('intake.clearVersions')}</button>
      </>}
    </details>}
  </article>;
}
