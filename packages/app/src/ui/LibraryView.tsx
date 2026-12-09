import { SectionIntro } from './ScreenKit';
import { WorkspaceArt } from './WorkspaceArt';
import { Fragment, useCallback, useEffect, useState } from 'react';
import type { LibraryItem } from '@clariprompt/shared/types';
import { cleanError } from '../liveState';
import { Alert, Icon, useUnsavedChanges, askConfirm } from './ui';
import { formatDate, t, tn } from '../i18n';

/**
 * My info: what the user entered once and reuses in many profiles. Editing an item here updates every
 * profile that uses it; removing it leaves each profile its own copy.
 */
export function LibraryView({ onOpenProfile, onChanged }: { onOpenProfile: (id: string) => void; onChanged: () => void }) {
  const [items, setItems] = useState<LibraryItem[] | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const load = useCallback(async () => {
    try { setItems(await window.clariprompt.library.list()); }
    catch (e) { setError(cleanError(e)); setItems([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const editedItem = editing && items?.find((d) => d.id === editing.id);
  useUnsavedChanges((!!editedItem && editing!.text.trim() !== editedItem.content) || draft.trim() !== '');

  async function act(fn: () => Promise<void>) {
    setBusy(true); setError(''); setInfo('');
    try { await fn(); }
    catch (e) { setError(cleanError(e)); }
    finally { setBusy(false); }
  }

  const saveEdit = () => act(async () => {
    if (!editing) return;
    const { profiles } = await window.clariprompt.library.update(editing.id, editing.text);
    setInfo(profiles ? tn('library.updatedIn', profiles) : t('profiles.saved'));
    setEditing(null);
    await load();
    onChanged();
  });

  const remove = async (item: LibraryItem) => {
    if (!(await askConfirm(t('library.removeConfirm', { title: item.title }), { danger: true, confirmLabel: t('common.delete') }))) return;
    void act(async () => {
      await window.clariprompt.library.remove(item.id);
      await load();
      onChanged();
    });
  };

  const add = () => act(async () => {
    await window.clariprompt.library.create(null, draft);
    setDraft('');
    setInfo(t('library.added'));
    await load();
  });

  if (!items) return <p role="status">{t('common.loading')}</p>;

  return (
    <div className="library-view" data-screen="library">
      <SectionIntro icon="book" title={t('library.title')} description={t('library.sub')} art="library" />
      <div className="library-toolbar"><span className="badge">{tn('library.count', items.length)}</span><div className="input-icon"><Icon name="search" size="sm" /><input type="search" aria-label={t('library.title')} placeholder={t('library.title')} value={search} onChange={e => setSearch(e.target.value)} /></div></div>
      <p className="visually-hidden" role="status">{info}</p>
      {info && <p className="small text-2" aria-hidden="true" style={{ margin: 0 }}><Icon name="check" size="sm" className="muted" /> {info}</p>}
      {error && <Alert>{error}</Alert>}

      {items.length === 0 && <div className="card library-empty"><WorkspaceArt kind="library" /><p className="muted" style={{ margin: 0 }}>{t('library.empty')}</p></div>}
      {search && !items.some(d => `${d.title} ${d.kind === 'text' ? d.content : ''}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())) && <div className="card library-empty"><WorkspaceArt kind="library" /><div><p>{t('design.searchEmpty', { query: search })}</p><button className="btn btn-sm" onClick={() => setSearch('')}>{t('design.clearSearch')}</button></div></div>}

      {items.filter(d => `${d.title} ${d.kind === 'text' ? d.content : ''}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map((d) => {
        const open = editing?.id === d.id;
        return (
          <section key={d.id} className="card lib-item" aria-labelledby={`lib-${d.id}`}>
            <div className="card-head" style={{ marginBottom: open ? 12 : 6 }}>
              <span className="card-icon"><Icon name="file" /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <h3 id={`lib-${d.id}`}>{d.title}</h3>
                <div className="sub">
                  {d.usedBy.length ? (
                    <>
                      {t('library.usedIn')}{' '}
                      {d.usedBy.map((p, i) => (
                        <Fragment key={p.id}>
                          {i > 0 && ', '}
                          <button type="button" className="text-button" onClick={() => onOpenProfile(p.id)}>{p.name}</button>
                        </Fragment>
                      ))}
                    </>
                  ) : t('library.unused')}
                  {' · '}{t('library.updated', { date: formatDate(d.updatedAt) })}
                </div>
              </div>
              {!open && (
                <>
                  {d.kind === 'text' && (
                    <button className="btn btn-sm" disabled={busy || !!editing} onClick={() => setEditing({ id: d.id, text: d.content })}>
                      <Icon name="pen" size="sm" /> {t('library.edit')}
                    </button>
                  )}
                  <button className="btn btn-sm btn-danger-ghost" disabled={busy} aria-label={t('library.removeAria', { title: d.title })} onClick={() => remove(d)}>
                    <Icon name="trash" size="sm" />
                  </button>
                </>
              )}
            </div>
            {open ? (
              <>
                <textarea aria-labelledby={`lib-${d.id}`} aria-describedby={`lib-hint-${d.id}`} rows={10} value={editing.text} disabled={busy} onChange={(e) => setEditing({ id: d.id, text: e.target.value })} />
                <p id={`lib-hint-${d.id}`} className="tiny muted" style={{ marginTop: 6 }}>{t('library.editHint')}</p>
                <div className="row wrap" style={{ marginTop: 10 }}>
                  <button className="btn btn-primary" disabled={busy || !editing.text.trim() || editing.text.trim() === d.content} onClick={() => void saveEdit()}>{t('profiles.saveChanges')}</button>
                  <button className="btn btn-ghost" disabled={busy} onClick={() => setEditing(null)}>{t('common.cancel')}</button>
                </div>
              </>
            ) : (
              <p className="note-preview" style={{ margin: 0 }}>
                {d.kind === 'pdf' ? `PDF · ${Math.round((d.content.length * 0.75) / 1024)} KB` : d.content.split('\n').slice(1).join(' ').trim().slice(0, 220)}
              </p>
            )}
          </section>
        );
      })}

      <section className="card library-composer" aria-labelledby="lib-add">
        <h3 id="lib-add">{t('library.addTitle')}</h3>
        <p id="lib-add-hint" className="small muted" style={{ margin: '2px 0 10px' }}>{t('library.addHint')}</p>
        <textarea aria-labelledby="lib-add" aria-describedby="lib-add-hint" rows={5} value={draft} disabled={busy} onChange={(e) => setDraft(e.target.value)} />
        <button className="btn btn-primary" style={{ marginTop: 10 }} disabled={busy || !draft.trim()} onClick={() => void add()}>
          <Icon name="star" size="sm" /> {t('library.saveNote')}
        </button>
      </section>
    </div>
  );
}
