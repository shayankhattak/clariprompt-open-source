import { useScreenState } from './navigation';
import { ScreenMetrics } from './ScreenKit';
import { DocumentLimits } from './DocumentLimits';
import { WorkspaceArt } from './WorkspaceArt';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { MODES, type Mode } from '@clariprompt/shared/modes';
import type { LibraryItem, Note, Profile } from '@clariprompt/shared/types';
import { cleanError } from '../liveState';
import type { Navigate } from './App';
import { Alert, confirmLeave, Icon, PageHead, prefs, useUnsavedChanges, type IconName, askConfirm } from './ui';
import { GuidedSetup, guideDoneKey, hasGuideDraft } from './GuidedSetup';
import { GapQuestions, KnowledgeEditor } from './KnowledgeEditor';
import { LibraryView } from './LibraryView';
import { ProfileIntakeView } from './ProfileIntakeView';
import { guideNote } from '@clariprompt/shared/guide';
import { formatDate, t, tn } from '../i18n';

export const MODE_ICON: Record<Mode, IconName> = { client: 'users', interview: 'target', job: 'briefcase', sales: 'tag', custom: 'chat' };

export function ProfilesView({ onNavigate }: { onNavigate: Navigate }) {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [selectedId, setSelectedId] = useScreenState<string | null>('profiles.selected', null);
  const [creating, setCreating] = useState(false);
  const [justCreated, setJustCreated] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryCount, setLibraryCount] = useState(0);
  const [search, setSearch] = useScreenState<string>('profiles.search', '');
  const loadGeneration = useRef(0);

  const reload = useCallback(async (selectId?: string) => {
    const generation = ++loadGeneration.current;
    setLoadError('');
    try {
      const [list, library] = await Promise.all([window.clariprompt.profiles.list(), window.clariprompt.library.list().catch(() => [])]);
      if (generation !== loadGeneration.current) return;
      setProfiles(list);
      setLibraryCount(library.length);
      setSelectedId((cur) => selectId ?? (list.some((p) => p.id === cur) ? cur : (list[0]?.id ?? null)));
    } catch (e) { if (generation === loadGeneration.current) setLoadError(cleanError(e)); }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  if (!profiles) return <div className="page"><PageHead icon="folder" title={t('profiles.title')} sub={t('profiles.subShort')} />{loadError ? <><Alert>{loadError}</Alert><button className="btn" onClick={() => void reload()}>{t('common.tryAgain')}</button></> : <p role="status">{t('profiles.loading')}</p>}</div>;
  const selected = profiles.find((p) => p.id === selectedId) ?? null;
  const showNew = creating || profiles.length === 0;
  const Editor = window.clariprompt.intake ? ProfileIntakeView : ProfileEditor;

  const select = (id: string) => {
    if (id === selectedId && !creating && !libraryOpen) return;
    if (!confirmLeave()) return;
    setCreating(false);
    setLibraryOpen(false);
    setJustCreated(null);
    setSelectedId(id);
  };
  const openLibrary = () => {
    if (libraryOpen || !confirmLeave()) return;
    setCreating(false);
    setLibraryOpen(true);
  };

  return (
    <div className="page wide profiles-page" data-screen="profiles">
      <PageHead icon="folder" title={t('profiles.title')} sub={t('profiles.sub')}>
        {profiles.length > 0 && (
          <button className="btn btn-primary" onClick={() => { if (confirmLeave()) { setLibraryOpen(false); setCreating(true); } }}>
            <Icon name="plus" size="sm" /> {t('profiles.new')}
          </button>
        )}
      </PageHead>
      {profiles.length > 0 && <ScreenMetrics items={[
        { icon: 'folder', label: t('profiles.title'), value: profiles.length },
        { icon: 'checkCircle', label: t('profiles.statusReadyTitle'), value: profiles.filter(p => p.brain.trim() && !p.unorganized).length },
        { icon: 'book', label: t('library.title'), value: libraryCount },
      ]} />}
      {loadError && <Alert>{loadError}</Alert>}
      <div className={profiles.length ? 'two-pane profiles-workbench' : 'profile-first'}>
        {profiles.length > 0 && (
          <aside className="list-pane">
            <div className="input-icon profile-search"><Icon name="search" size="sm" /><input type="search" aria-label={t('profiles.search')} placeholder={t('profiles.search')} value={search} onChange={e => setSearch(e.target.value)} /></div>
            <div className="list-scroll">
              <button className={`list-item library-entry ${libraryOpen && !creating ? 'active' : ''}`} aria-current={libraryOpen && !creating ? 'true' : undefined} onClick={openLibrary}>
                <span className="mode-dot custom"><Icon name="star" size="sm" /></span>
                <span className="list-item-body">
                  <div className="list-item-title">{t('library.title')}</div>
                  <div className="list-item-meta">{tn('library.count', libraryCount)}</div>
                </span>
              </button>
              {profiles.filter(p => `${p.name} ${t(`mode.${p.mode}.label`)}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map((p) => {
                const active = p.id === selectedId && !creating && !libraryOpen;
                const empty = !p.brain.trim() && !p.unorganized;
                return (
                  <button key={p.id} className={`list-item ${active ? 'active' : ''}`} aria-current={active ? 'true' : undefined} onClick={() => select(p.id)}>
                    <span className={`mode-dot ${p.mode}`}>
                      <Icon name={MODE_ICON[p.mode]} size="sm" />
                    </span>
                    <span className="list-item-body">
                      <div className="list-item-title">{p.name}</div>
                      <div className="list-item-meta">
                        {p.name !== t(`mode.${p.mode}.label`) && t(`mode.${p.mode}.label`)}
                        {empty ? <span className="badge warn">{t('common.empty')}</span> : p.unorganized ? <span className="badge brand">{t('profiles.badgeUpdate')}</span> : null}
                      </div>
                    </span>
                  </button>
                );
              })}
              {search && !profiles.some(p => `${p.name} ${t(`mode.${p.mode}.label`)}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())) && <div className="collection-no-match"><Icon name="search" /><p>{t('design.searchEmpty', { query: search })}</p><button className="btn btn-sm btn-ghost" onClick={() => setSearch('')}>{t('design.clearSearch')}</button></div>}
            </div>
          </aside>
        )}

        <section style={{ minWidth: 0 }}>
          {showNew ? (
            <NewProfile
              first={profiles.length === 0}
              onCreated={async (p) => {
                setCreating(false);
                setJustCreated(p.id);
                await reload(p.id);
              }}
              onCancel={profiles.length ? () => setCreating(false) : undefined}
            />
          ) : libraryOpen ? (
            <LibraryView onOpenProfile={select} onChanged={() => void reload()} />
          ) : selected ? (
            <Editor
              key={selected.id}
              profile={selected}
              focusOnMount={justCreated === selected.id}
              onSaved={() => reload(selected.id)}
              onDeleted={() => reload()}
              onDuplicated={async (copy) => {
                setJustCreated(copy.id);
                await reload(copy.id);
              }}
              onUseInCall={() => {
                if (!confirmLeave()) return;
                prefs.set('live.profileId', selected.id);
                onNavigate('live');
              }}
            />
          ) : null}
        </section>
      </div>
    </div>
  );
}

function NewProfile({ first, onCreated, onCancel }: { first: boolean; onCreated: (p: Profile) => void; onCancel?: () => void }) {
  const [mode, setMode] = useState<Mode>('client');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  // Opened from "New profile": move focus into the form so keyboard and screen reader users land on it.
  useEffect(() => {
    if (!first) heading.current?.focus();
  }, [first]);

  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError('');
    // Named after its call type for now: the guided setup can name it ("Senior PM at Acme"), and it can be renamed any time.
    try { onCreated(await window.clariprompt.profiles.create(mode, t(`mode.${mode}.label`))); }
    catch (err) { setError(cleanError(err)); }
    finally { setBusy(false); }
  }

  return (
    <form className="card profile-create" style={{ maxWidth: 960 }} onSubmit={(e) => void create(e)} aria-labelledby="new-profile-title">
      <div className="card-head">
        <span className="card-icon">
          <Icon name="plus" />
        </span>
        <div>
          <h2 id="new-profile-title" ref={heading} tabIndex={-1}>{first ? t('profiles.firstTitle') : t('profiles.new')}</h2>
          <div className="sub">{t('profiles.newSub')}</div>
        </div>
      </div>
      <WorkspaceArt kind="profiles" className="profile-create-art" />
      <fieldset className="mode-fieldset">
        <legend className="field-label">{t('profiles.typeLegend')}</legend>
        <div className="mode-grid">
          {Object.values(MODES).map((m) => (
            <label key={m.id} className={`mode-card ${mode === m.id ? 'on' : ''}`}>
              <input type="radio" className="visually-hidden" name="profile-mode" value={m.id} checked={mode === m.id} onChange={() => setMode(m.id)} />
              <span className={`mode-dot ${m.id}`}>
                <Icon name={MODE_ICON[m.id]} size="sm" />
              </span>
              <span>
                <strong>{t(`mode.${m.id}.label`)}</strong>
                <span className="desc">{t(`mode.${m.id}.description`)}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        {onCancel && <button type="button" className="btn btn-ghost" onClick={onCancel}>{t('common.cancel')}</button>}
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? t('profiles.creating') : t('profiles.continue')} {!busy && <Icon name="arrowRight" size="sm" />}
        </button>
      </div>
      {error && <Alert>{error}</Alert>}
    </form>
  );
}

type Busy = '' | 'adding' | 'organizing' | 'saving';

function ProfileEditor({ profile, focusOnMount, onSaved, onDeleted, onDuplicated, onUseInCall }: {
  profile: Profile;
  focusOnMount: boolean;
  onSaved: () => void;
  onDeleted: () => void;
  onDuplicated: (copy: Profile) => void;
  onUseInCall: () => void;
}) {
  const [name, setName] = useState(profile.name);
  const [notes, setNotes] = useState<Note[]>([]);
  const [draft, setDraft] = useState('');
  const [brain, setBrain] = useState(profile.brain);
  const [busy, setBusy] = useState<Busy>('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [gapAnswers, setGapAnswers] = useState<Record<number, string>>({});
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  // A brand-new profile is built with the guided questions; decided once its notes have loaded.
  const [guide, setGuide] = useState<'unknown' | 'on' | 'off'>(() =>
    profile.brain.trim() || profile.organizedAt || prefs.get(guideDoneKey(profile.id)) === '1' ? 'off' : 'unknown',
  );
  const statusHeading = useRef<HTMLHeadingElement>(null);
  const focusStatus = useRef(false);

  const pendingNotes = notes.filter((n) => !n.organized);
  const pending = pendingNotes.length;
  const pendingCounts = pendingNotes.some((n) => n.kind === 'text'); // raw text notes already reach calls; PDFs only once organized
  const brainDirty = brain !== profile.brain;
  useUnsavedChanges(brainDirty || draft.trim() !== '' || Object.values(gapAnswers).some((a) => a.trim()));

  const loadNotes = useCallback(async () => {
    const list = await window.clariprompt.notes.list(profile.id);
    setNotes(list);
    return list;
  }, [profile.id]);
  useEffect(() => {
    void loadNotes()
      .then((list) => {
        const guideOn = guide === 'on' || (guide === 'unknown' && (list.length === 0 || hasGuideDraft(profile.id)));
        setGuide((g) => (g !== 'unknown' ? g : guideOn ? 'on' : 'off'));
        // Notes added elsewhere (an after-call fact, a job description, a My info edit) or whose learning failed:
        // learn them now, once per visit, instead of asking the customer to press a button.
        // Opening a profile is read-only. Organization is always an explicit paid action.
      })
      .catch((e) => { setGuide((g) => (g === 'unknown' ? 'off' : g)); setError(cleanError(e)); });
  }, [loadNotes, profile.id]);
  useEffect(() => setBrain(profile.brain), [profile.brain]);
  useEffect(() => setName(profile.name), [profile.name]); // renamed elsewhere (guided setup, call type)
  useEffect(() => {
    if (focusOnMount) statusHeading.current?.focus();
  }, [focusOnMount]);
  // After the guide: land on the result ("Ready for calls" or what still needs doing).
  useEffect(() => {
    if (guide === 'off' && focusStatus.current) {
      focusStatus.current = false;
      statusHeading.current?.focus();
    }
  }, [guide]);

  async function run(fn: () => Promise<void>) {
    setError('');
    setInfo('');
    try {
      await fn();
    } catch (e) {
      setError(cleanError(e));
    }
  }

  /** Merges new notes into the knowledge base. Unsaved edits to it are saved first, so they are kept. */
  async function organizeNow() {
    if (brainDirty) await window.clariprompt.profiles.update(profile.id, { brain });
    setBusy('organizing');
    try {
      await window.clariprompt.profiles.organize(profile.id);
    } finally {
      setBusy('');
    }
    await loadNotes();
    onSaved();
  }

  /** After adding something: update straight away. A failure keeps what was added (text already counts in calls). */
  async function updateAfterAdd(addedText: boolean) {
    try {
      await organizeNow();
      setInfo(t('profiles.updated'));
    } catch (e) {
      const reason = cleanError(e);
      setError((prev) => [prev, addedText ? t('profiles.savedNotUpdated', { error: reason }) : reason].filter(Boolean).join(' '));
      await loadNotes().catch(() => undefined);
      onSaved();
    }
  }

  const addAndUpdate = () =>
    run(async () => {
      if (!draft.trim() || busy) return;
      setBusy('adding');
      try {
        await window.clariprompt.notes.add(profile.id, draft);
      } finally {
        setBusy('');
      }
      setDraft('');
      await loadNotes();
      await updateAfterAdd(true);
    });

  const loadLibrary = useCallback(() => window.clariprompt.library.list().then(setLibrary).catch(() => setLibrary([])), []);
  useEffect(() => { void loadLibrary(); }, [loadLibrary]);
  const linked = new Set(notes.map((n) => n.documentId).filter(Boolean));
  const unusedLibrary = library.filter((d) => !linked.has(d.id));

  /** A My info item added to this profile (linked), then merged in like any new note. */
  const addFromLibrary = (id: string) =>
    run(async () => {
      await window.clariprompt.library.use(id, profile.id);
      await loadNotes();
      await loadLibrary();
      await updateAfterAdd(true);
    });

  const saveToLibrary = (noteId: number) =>
    run(async () => {
      await window.clariprompt.library.saveNote(noteId, null);
      await loadNotes();
      await loadLibrary();
      setInfo(t('library.savedNote'));
      onSaved();
    });

  const addFiles = () =>
    run(async () => {
      const skipped = await window.clariprompt.notes.addFiles(profile.id);
      if (skipped.length) setError(t('profiles.skipped', { list: skipped.join('; ') }));
      const list = await loadNotes();
      const added = list.filter((n) => !n.organized);
      if (added.length > pending) await updateAfterAdd(added.some((n) => n.kind === 'text'));
    });

  const update = () =>
    run(async () => {
      await organizeNow();
      setInfo(t('profiles.updated'));
    });

  const saveBrain = () =>
    run(async () => {
      setBusy('saving');
      try {
        await window.clariprompt.profiles.update(profile.id, { brain });
        setInfo(t('profiles.saved'));
      } finally {
        setBusy('');
      }
      onSaved();
    });

  /** Missing facts answered in place: added as notes, then merged in one update. */
  const submitGaps = () =>
    run(async () => {
      setBusy('adding');
      try {
        for (const [i, answer] of Object.entries(gapAnswers)) {
          const gap = profile.gaps[Number(i)];
          if (gap && answer.trim()) await window.clariprompt.notes.add(profile.id, guideNote(gap, answer));
        }
      } finally {
        setBusy('');
      }
      setGapAnswers({});
      await loadNotes();
      await updateAfterAdd(true);
    });

  /** A new call type keeps the knowledge base; a name that was just the old type follows the new one. */
  const changeType = (mode: Mode) =>
    run(async () => {
      const followsType = profile.name === t(`mode.${profile.mode}.label`);
      const newName = t(`mode.${mode}.label`);
      await window.clariprompt.profiles.update(profile.id, followsType ? { mode, name: newName } : { mode });
      if (followsType) setName(newName);
      onSaved();
      // The profile is organized by call type: rebuild it for the new one straight away.
      if (profile.brain.trim()) {
        await organizeNow();
        setInfo(t('profiles.typeChanged'));
      }
    });

  const duplicate = () =>
    run(async () => {
      if (!confirmLeave()) return;
      onDuplicated(await window.clariprompt.profiles.duplicate(profile.id, t('profiles.copyName', { name: profile.name })));
    });

  const finishGuide = (failure?: string) => {
    focusStatus.current = true;
    setGuide('off');
    if (failure) setError(t('profiles.savedNotUpdated', { error: failure }));
    else setInfo(t('profiles.updated'));
    void loadNotes().catch(() => undefined);
    onSaved();
  };

  const working = busy === 'adding' || busy === 'organizing';
  const status: 'busy' | 'pending' | 'ready' | 'empty' = working ? 'busy' : pending > 0 ? 'pending' : profile.brain.trim() ? 'ready' : 'empty';
  const statusTitle = {
    busy: t('profiles.statusBusyTitle'),
    pending: t('profiles.statusPendingTitle', { count: pending }),
    ready: t('profiles.statusReadyTitle'),
    empty: t('profiles.statusEmptyTitle'),
  }[status];
  const statusBody = {
    busy: t('profiles.organizingHint'),
    pending: pendingCounts ? t('profiles.statusPendingBody') : t('profiles.organizeHint'),
    ready: t('profiles.statusReadyBody', { name: profile.name }),
    empty: t('profiles.statusEmptyBody'),
  }[status];

  return (
    <div className="stack profile-editor">
      <div className="detail-head" style={{ marginBottom: 0, alignItems: 'center' }}>
        <span className={`mode-dot ${profile.mode}`} style={{ width: 40, height: 40 }}>
          <Icon name={MODE_ICON[profile.mode]} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="title-edit">
            <input
              className="title-input"
              aria-label={t('profiles.nameAria')}
              title={t('profiles.nameAria')}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              onBlur={() =>
                name !== profile.name &&
                run(async () => {
                  await window.clariprompt.profiles.update(profile.id, { name });
                  onSaved();
                })
              }
            />
            <Icon name="pen" size="sm" className="muted" />
          </div>
          <label className="type-select">
            <span className="visually-hidden">{t('profiles.typeLabel')}</span>
            <select value={profile.mode} disabled={busy !== ''} onChange={(e) => void changeType(e.target.value as Mode)}>
              {(Object.keys(MODES) as Mode[]).map((m) => <option key={m} value={m}>{t(`mode.${m}.label`)}</option>)}
            </select>
          </label>
        </div>
        <button className="btn btn-sm btn-ghost" disabled={busy !== ''} onClick={() => void duplicate()}>
          <Icon name="copy" size="sm" /> {t('profiles.duplicate')}
        </button>
        <button
          className="btn btn-sm btn-danger-ghost"
          onClick={async () =>
            (await askConfirm(t('profiles.deleteConfirm', { name: profile.name }), { danger: true, confirmLabel: t('common.delete') })) &&
            run(async () => {
              await window.clariprompt.profiles.remove(profile.id);
              onDeleted();
            })
          }
        >
          <Icon name="trash" size="sm" /> {t('common.delete')}
        </button>
      </div>

      {/* Always mounted, so screen readers announce progress and results. */}
      <p className="visually-hidden" role="status">{working ? statusTitle : info}</p>
      {error && <Alert>{error}</Alert>}

      {guide === 'on' && (
        <GuidedSetup
          profile={profile}
          notes={notes}
          autoFocus={focusOnMount}
          onNotesChanged={loadNotes}
          onFinished={finishGuide}
          onSkip={() => {
            prefs.set(guideDoneKey(profile.id), '1');
            setGuide('off');
          }}
        />
      )}

      {guide === 'off' && <>
      <section className={`profile-status ps-${status}`} aria-labelledby="profile-status-title" aria-busy={status === 'busy'}>
        <span className="ps-icon">
          {status === 'busy' ? <span className="spinner" /> : <Icon name={status === 'ready' ? 'checkCircle' : status === 'pending' ? 'refresh' : 'plus'} />}
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="profile-status-title" ref={statusHeading} tabIndex={-1}>{statusTitle}</h2>
          <p className="small muted">{statusBody}</p>
        </div>
        {status === 'ready' && (
          <button className="btn btn-primary" onClick={onUseInCall}>
            <Icon name="mic" size="sm" /> {t('profiles.useInCall')}
          </button>
        )}
        {status === 'pending' && (
          <button className="btn btn-primary" onClick={update}>
            <Icon name="wand" size="sm" /> {t('profiles.updateNow')}
          </button>
        )}
      </section>

      {info && <p className="small text-2" aria-hidden="true" style={{ margin: 0 }}><Icon name="check" size="sm" className="muted" /> {info}</p>}

      <section className="card" aria-labelledby="add-info-title">
        <div className="card-head">
          <span className="step" aria-hidden="true">1</span>
          <div style={{ flex: 1 }}>
            <h2 id="add-info-title" className="card-title">{t('profiles.addTitle')}</h2>
            <div className="sub" id="add-info-sub">{t('profiles.addSub')}</div>
          </div>
        </div>
        <textarea
          aria-labelledby="add-info-title"
          aria-describedby="add-info-sub add-info-files"
          rows={5}
          placeholder={t(`mode.${profile.mode}.placeholder`)}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void addAndUpdate();
            }
          }}
        />
        <div className="row wrap" style={{ marginTop: 10 }}>
          <button className="btn btn-primary" disabled={!draft.trim() || busy !== ''} onClick={addAndUpdate}>
            {working ? <span className="spinner" /> : <Icon name="plus" size="sm" />} {t('profiles.addUpdate')}
          </button>
          <button className="btn" disabled={busy !== ''} onClick={addFiles}>
            <Icon name="file" size="sm" /> {t('profiles.attach')}
          </button>
          {unusedLibrary.length > 0 && (
            <label className="add-from-library">
              <span className="visually-hidden">{t('library.addFrom')}</span>
              <select value="" disabled={busy !== ''} onChange={(e) => e.target.value && void addFromLibrary(e.target.value)}>
                <option value="">{t('library.addFrom')}</option>
                {unusedLibrary.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
              </select>
            </label>
          )}
        </div>
        <p id="add-info-files" className="tiny muted" style={{ marginTop: 8 }}><DocumentLimits /></p>
        {notes.length > 0 && (
          <div className="note-list">
            {notes.map((n) => (
              <div key={n.id} className="note-item">
                <Icon name={n.kind === 'pdf' ? 'file' : 'text'} size="sm" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="note-title">
                    {n.title}
                    {n.documentId && <span className="badge"><Icon name="star" size="sm" /> {t('library.badge')}</span>}
                    {!n.organized && <span className="badge brand">{t('profiles.notOrganized')}</span>}
                  </div>
                  <div className="note-preview">{n.preview}</div>
                </div>
                {!n.documentId && (
                  <button
                    className="btn btn-sm btn-ghost btn-icon"
                    aria-label={t('library.saveNoteAria', { title: n.title })}
                    title={t('library.saveNote')}
                    disabled={busy !== ''}
                    onClick={() => void saveToLibrary(n.id)}
                  >
                    <Icon name="star" size="sm" />
                  </button>
                )}
                <button
                  className="btn btn-sm btn-ghost btn-icon"
                  aria-label={t('profiles.deleteNoteAria', { title: n.title })}
                  title={t('profiles.deleteNoteTitle')}
                  disabled={busy !== ''}
                  onClick={async () =>
                    (await askConfirm(t('profiles.deleteNoteConfirm', { title: n.title }), { danger: true, confirmLabel: t('common.delete') })) &&
                    run(async () => {
                      await window.clariprompt.notes.remove(n.id);
                      await loadNotes();
                      onSaved();
                    })
                  }
                >
                  <Icon name="x" size="sm" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="kb-title">
        <div className="card-head">
          <span className="step" aria-hidden="true">2</span>
          <div style={{ flex: 1 }}>
            <h2 id="kb-title" className="card-title">{t('profiles.kbTitle')}</h2>
            <div className="sub" id="kb-sub">{t('profiles.kbSub')}</div>
          </div>
          {profile.organizedAt && <span className="tiny muted">{t('profiles.organizedOn', { date: formatDate(profile.organizedAt) })}</span>}
        </div>
        <div className="stack-sm" style={{ marginBottom: 12 }}>
          {profile.conflicts.length > 0 && (
            <Alert kind="warn">
              <strong>{t('profiles.conflicts')}</strong> {t('profiles.conflictsHint')}
              <ul>{profile.conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </Alert>
          )}
          {profile.gaps.length > 0 && (
            <GapQuestions gaps={profile.gaps} answers={gapAnswers} onAnswers={setGapAnswers} busy={busy !== ''} onSubmit={() => void submitGaps()} />
          )}
        </div>
        <KnowledgeEditor value={brain} onChange={setBrain} describedBy="kb-sub" />
        <div className="row wrap" style={{ marginTop: 10 }}>
          <button className="btn btn-primary" disabled={!brainDirty || busy !== ''} onClick={saveBrain}>{t('profiles.saveChanges')}</button>
          {brainDirty && <button className="btn btn-ghost" onClick={() => setBrain(profile.brain)}>{t('common.discard')}</button>}
          <span className="spacer" />
          {(pending > 0 || profile.brain.trim() !== '') && (
            <button className="btn btn-sm btn-ghost" disabled={busy !== ''} onClick={update} title={t('profiles.organizeHint')}>
              <Icon name="wand" size="sm" /> {pending > 0 ? tn('profiles.organizeN', pending) : t('profiles.reorganize')}
            </button>
          )}
        </div>
      </section>
      </>}
    </div>
  );
}
