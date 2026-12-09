import { useScreenState } from './navigation';
import { ScreenMetrics } from './ScreenKit';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { hasMultipleVoices, type CallDetail, type CallListItem, type Profile } from '@clariprompt/shared/types';
import type { IntegrationsView, IntegrationTarget } from '@clariprompt/shared/integrations';
import { formatDate, formatTime, t, tn } from '../i18n';
import { who } from './who';
import { here, isWeb } from '../bridge';
import { cleanError } from '../liveState';
import { NotesPanel } from './NotesPanel';
import { CoachingPanel } from './CoachingPanel';
import { MODE_ICON } from './ProfilesView';
import { SummaryPanel } from './SummaryPanel';
import { Alert, confirmLeave, Empty, Icon, PageHead, useUnsavedChanges, askConfirm } from './ui';

const day = (ms: number) => {
  const d = new Date(ms);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return t('history.today');
  if (d.toDateString() === yesterday.toDateString()) return t('history.yesterday');
  return formatDate(ms, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
};
const time = (ms: number) => formatTime(ms);
const duration = (a: number, b: number) => {
  const m = Math.max(1, Math.round((b - a) / 60000));
  return m < 60 ? t('history.minutes', { m }) : t('history.hours', { h: Math.floor(m / 60), m: m % 60 });
};
const targetLabel = (target: IntegrationTarget) => t(`integ.target.${target}`);
const PAGE = 100;

/** The words of `query` highlighted in `text`. */
function highlight(text: string, query: string): ReactNode {
  const q = query.trim();
  if (q.length < 2) return text;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}

/** Past calls: search, read summaries and transcripts, copy emails, add facts to the knowledge base. */
export function HistoryView({ visible, onRetention }: { visible: boolean; onRetention?: () => void }) {
  const [retentionDays, setRetentionDays] = useState<number | null>(null);
  useEffect(() => { if (visible) window.clariprompt.settings.get().then((s) => setRetentionDays(s.retentionDays ?? 0)).catch(() => setRetentionDays(null)); }, [visible]);
  // How long calls stay here, said where people look for old calls, with the way to change it.
  const sub = <>{t('history.sub', { where: here() })}{retentionDays !== null && <> {retentionDays > 0 ? t('history.keptDays', { days: retentionDays }) : t('history.keptForever')}{onRetention && <> <button type="button" className="text-button" onClick={onRetention}>{t('history.changeRetention')}</button></>}</>}</>;
  const [query, setQuery] = useScreenState<string>('history.query', '');
  const [calls, setCalls] = useState<CallListItem[] | null>(null);
  const [selected, storeSelected] = useState<CallDetail | null>(null);
  const [selectedId, setSelectedId] = useScreenState<string | null>('history.selected', null);
  const detailRequest = useRef(0);
  const setSelected = (call: CallDetail | null) => { ++detailRequest.current; storeSelected(call); setSelectedId(call?.id ?? null); };
  const [error, setError] = useState('');
  const [exported, setExported] = useState('');
  const [sending, setSending] = useState<IntegrationTarget | null>(null);
  const [destinations, setDestinations] = useState<IntegrationsView | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileFilter, setProfileFilter] = useScreenState<string>('history.profile', ''); // '' = all, 'none' = transcript-only, or a profile id
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState<Set<string> | null>(null); // selection mode for deleting several calls
  const [editing, setEditing] = useState<{ title: string; counterpart: string } | null>(null);
  useUnsavedChanges(!!editing && !!selected && (editing.title !== selected.title || editing.counterpart !== selected.counterpart));
  const request = useRef(0);
  useEffect(() => {
    if (!selectedId || detailRequest.current !== 0) return;
    let active = true;
    const version = ++detailRequest.current;
    void window.clariprompt.calls.get(selectedId).then(call => { if (active && detailRequest.current === version) storeSelected(call); }).catch(e => { if (active && detailRequest.current === version) setError(cleanError(e)); });
    return () => { active = false; };
  }, []);

  // Which destinations are connected (desktop), and results of automatic sends that finish in the background.
  useEffect(() => {
    if (!visible) return;
    window.clariprompt.integrations?.get().then(setDestinations).catch(() => setDestinations(null));
    window.clariprompt.profiles.list().then(setProfiles).catch(() => setProfiles([]));
  }, [visible]);
  useEffect(() => window.clariprompt.integrations?.onResult((r) => {
    if (!r.automatic || !r.callId) return;
    if (r.ok) setExported(r.message);
    else setError(r.message);
  }), []);

  const reload = useCallback(async (q: string) => {
    const current = ++request.current;
    setError('');
    try {
      const next = await window.clariprompt.calls.list(q, { limit, ...(profileFilter ? { profileId: profileFilter } : {}) });
      if (current === request.current) setCalls(next);
    } catch (e) {
      if (current === request.current) setError(cleanError(e));
    }
  }, [limit, profileFilter]);

  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => void reload(query), 200);
    return () => clearTimeout(t);
  }, [visible, query, reload]);
  // A new search or filter starts from the first page again.
  useEffect(() => setLimit(PAGE), [query, profileFilter]);

  async function open(id: string) {
    if (!confirmLeave()) return;
    const version = ++detailRequest.current;
    setError('');
    setExported('');
    setEditing(null);
    try {
      const call = await window.clariprompt.calls.get(id);
      if (detailRequest.current === version) setSelected(call);
    } catch (e) {
      setError(cleanError(e));
    }
  }

  async function sendTo(target: IntegrationTarget, c: CallDetail) {
    setError('');
    setExported('');
    setSending(target);
    try {
      await window.clariprompt.integrations!.send(target, c.id);
      setExported(t('history.sentTo', { target: targetLabel(target) }));
    } catch (e) {
      setError(t('history.sendFailed', { target: targetLabel(target), error: cleanError(e) }));
    } finally {
      setSending(null);
    }
  }

  async function exportCall(c: CallDetail) {
    setError('');
    try {
      if (await window.clariprompt.calls.exportMarkdown(c.id)) setExported(isWeb() ? t('history.exportedWeb') : t('history.exported'));
    } catch (e) {
      setError(cleanError(e));
    }
  }

  async function remove(c: CallDetail) {
    if (!(await askConfirm(t('history.deleteConfirm', { title: c.title }), { danger: true, confirmLabel: t('common.delete') }))) return;
    try {
      await window.clariprompt.calls.remove(c.id);
      setSelected(null);
    } catch (e) {
      setError(cleanError(e));
    }
    await reload(query);
  }

  async function removePicked() {
    if (!picked?.size || !(await askConfirm(tn('history.deleteManyConfirm', picked.size), { danger: true, confirmLabel: t('common.delete') }))) return;
    const failed: string[] = [];
    for (const id of picked) {
      try {
        await window.clariprompt.calls.remove(id);
      } catch (e) {
        failed.push(cleanError(e));
      }
    }
    if (selected && picked.has(selected.id) && !failed.length) setSelected(null);
    setPicked(null);
    if (failed.length) setError([...new Set(failed)].join(' '));
    await reload(query);
  }

  async function saveEdit(c: CallDetail) {
    if (!editing) return;
    try {
      setSelected(await window.clariprompt.calls.update(c.id, editing));
      setEditing(null);
      await reload(query);
    } catch (e) {
      setError(cleanError(e));
    }
  }

  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const multiVoice = !!selected && hasMultipleVoices(selected.transcript);
  const groups: { day: string; items: CallListItem[] }[] = [];
  for (const c of calls ?? []) {
    const d = day(c.startedAt);
    if (groups.at(-1)?.day !== d) groups.push({ day: d, items: [] });
    groups.at(-1)!.items.push(c);
  }

  if (!calls) return <div className="page"><PageHead icon="history" title={t('history.title')} />{error ? <><Alert>{error}</Alert><button className="btn" onClick={() => void reload(query)}>{t('common.tryAgain')}</button></> : <p role="status">{t('history.loading')}</p>}</div>;
  if (calls && calls.length === 0 && !query && !profileFilter) {
    return (
      <div className="page">
        <PageHead icon="history" title={t('history.title')} sub={sub} />
        <div className="card">
          <Empty icon="history" title={t('history.empty')}>
            <p>{t('history.emptyBody')}</p>
          </Empty>
        </div>
      </div>
    );
  }

  return (
    <div className="page wide history-page" data-screen="history">
      <PageHead icon="history" title={t('history.title')} sub={sub} />
      <div className="two-pane history-workbench">
        <aside className="list-pane history-index">
          <div className="input-icon">
            <Icon name="search" size="sm" />
            <input aria-label={t('history.searchAria')} type="search" placeholder={t('history.searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="row" style={{ gap: 6, margin: '8px 0' }}>
            <select aria-label={t('history.filterAria')} value={profileFilter} onChange={(e) => setProfileFilter(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
              <option value="">{t('history.allProfiles')}</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="none">{t('history.transcriptOnly')}</option>
            </select>
            {picked ? (
              <>
                <button className="btn btn-sm btn-danger-ghost" disabled={!picked.size} onClick={() => void removePicked()}>
                  <Icon name="trash" size="sm" /> {tn('history.deleteN', picked.size)}
                </button>
                <button className="btn btn-sm btn-ghost" onClick={() => setPicked(null)}>{t('common.cancel')}</button>
              </>
            ) : (
              <button className="btn btn-sm btn-ghost" onClick={() => setPicked(new Set())} title={t('history.selectTitle')}>{t('history.selectMany')}</button>
            )}
          </div>
          <div className="list-scroll">
            {calls?.length === 0 && <p className="small muted" style={{ padding: 8 }}>{query ? t('history.noMatch', { query }) : t('history.noneHere')}</p>}
            {groups.map((g) => (
              <div key={g.day}>
                <div className="list-group">{g.day}</div>
                {g.items.map((c) => (
                  <button
                    key={c.id}
                    className={`list-item ${selected?.id === c.id ? 'active' : ''}`}
                    aria-pressed={picked ? picked.has(c.id) : undefined}
                    onClick={() => (picked ? togglePick(c.id) : void open(c.id))}
                  >
                    {picked && <input type="checkbox" readOnly checked={picked.has(c.id)} tabIndex={-1} aria-hidden="true" />}
                    <span className={`mode-dot ${c.mode ?? ''}`}>
                      <Icon name={c.mode ? MODE_ICON[c.mode] : 'mic'} size="sm" />
                    </span>
                    <span className="list-item-body">
                      <div className="list-item-title">{c.title}</div>
                      <div className="list-item-meta">
                        {time(c.startedAt)} · {duration(c.startedAt, c.endedAt)}
                        {c.counterpart && <> · {c.counterpart}</>}
                        {c.hasSummary && <Icon name="sparkle" size="sm" className="muted" />}
                      </div>
                    </span>
                  </button>
                ))}
              </div>
            ))}
            {calls && calls.length >= limit && (
              <button className="btn btn-sm btn-ghost" style={{ width: '100%', marginTop: 8 }} onClick={() => setLimit((n) => n + PAGE)}>
                {t('history.loadMore')}
              </button>
            )}
          </div>
        </aside>

        <section className="history-detail" data-call-id={selected?.id} style={{ minWidth: 0 }}>
          {error && <div style={{ marginBottom: 12 }}><Alert>{error}</Alert></div>}
          {!selected ? (
            <div className="card">
              <Empty icon="file" title={t('history.select')}>
                <p>{t('history.selectBody')}</p>
              </Empty>
            </div>
          ) : (
            <>
              <ScreenMetrics items={[
                { icon: 'clock', label: t('history.duration'), value: duration(selected.startedAt, selected.endedAt), hint: day(selected.startedAt) },
                { icon: 'chat', label: t('live.transcript'), value: tn('history.lines', selected.transcript.length) },
                { icon: 'folder', label: t('live.profile'), value: selected.profileName || t('history.transcriptOnly') },
              ]} />
              <div className="detail-head">
                <div style={{ flex: 1, minWidth: 0 }}>
                  {editing ? (
                    <form
                      className="stack"
                      style={{ gap: 8, marginBottom: 8 }}
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveEdit(selected);
                      }}
                    >
                      <label className="field">
                        <span className="field-label">{t('history.titleLabel')}</span>
                        <input value={editing.title} maxLength={200} onChange={(e) => setEditing({ ...editing, title: e.target.value })} autoFocus />
                      </label>
                      <label className="field">
                        <span className="field-label">{t('live.with')}</span>
                        <input value={editing.counterpart} maxLength={120} placeholder={t('live.withPlaceholder')} onChange={(e) => setEditing({ ...editing, counterpart: e.target.value })} />
                      </label>
                      <div className="row" style={{ gap: 8 }}>
                        <button type="submit" className="btn btn-sm btn-primary">{t('common.save')}</button>
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>{t('common.cancel')}</button>
                      </div>
                    </form>
                  ) : (
                    <h2>
                      {selected.title}{' '}
                      <button type="button" className="btn btn-sm btn-ghost btn-icon" title={t('history.edit')} aria-label={t('history.edit')} onClick={() => setEditing({ title: selected.title, counterpart: selected.counterpart })}>
                        <Icon name="pen" size="sm" />
                      </button>
                    </h2>
                  )}
                  <div className="detail-meta">
                    <span>{day(selected.startedAt)}, {time(selected.startedAt)}</span>·<span>{duration(selected.startedAt, selected.endedAt)}</span>
                    {selected.mode && t(`mode.${selected.mode}.label`) !== selected.profileName && <span className="badge">{t(`mode.${selected.mode}.label`)}</span>}
                    {selected.profileName ? <span className="badge brand">{selected.profileName}</span> : <span className="badge">{t('history.transcriptOnly')}</span>}
                    {selected.counterpart && (
                      <button type="button" className="badge teal badge-button" title={t('history.allWith')} onClick={() => setQuery(selected.counterpart)}>
                        <Icon name="user" size="sm" /> {selected.counterpart}
                      </button>
                    )}
                  </div>
                  {selected.context && selected.context !== selected.title && <div className="small muted" style={{ marginTop: 6 }}>{selected.context}</div>}
                </div>
                {selected.file && (
                  <button className="btn btn-sm" onClick={() => window.clariprompt.calls.showFile(selected.id)}>
                    <Icon name={isWeb() ? 'file' : 'folder'} size="sm" /> {isWeb() ? t('history.downloadTranscript') : t('history.showFile')}
                  </button>
                )}
                {(['slack', 'webhook'] as const).filter((dest) => destinations?.[dest].configured).map((dest) => (
                  <button key={dest} className="btn btn-sm" disabled={sending !== null} onClick={() => void sendTo(dest, selected)} title={dest === 'slack' ? t('history.slackTitle') : t('history.webhookTitle')}>
                    {sending === dest ? <span className="spinner" style={{ width: 12, height: 12 }} /> : <Icon name={dest === 'slack' ? 'chat' : 'send'} size="sm" />} {dest === 'slack' ? t('history.slack') : t('history.webhook')}
                  </button>
                ))}
                <button className="btn btn-sm" onClick={() => void exportCall(selected)} title={t('history.exportTitle')}>
                  <Icon name="download" size="sm" /> {t('history.export')}
                </button>
                <button className="btn btn-sm btn-danger-ghost" onClick={() => void remove(selected)}>
                  <Icon name="trash" size="sm" /> {t('common.delete')}
                </button>
              </div>

              {exported && <div style={{ marginBottom: 12 }}><Alert kind="success">{exported}</Alert></div>}
              <div className="stack">
                <div>
                  <SummaryPanel
                    callId={selected.id}
                    key={selected.id}
                    profile={selected.profileExists && selected.profileId ? { id: selected.profileId, name: selected.profileName ?? '' } : null}
                    initial={selected.summary}
                    load={(tier) => window.clariprompt.calls.summarize(selected.id, tier)}
                    onGenerated={() => void reload(query)}
                  />
                </div>

                <CoachingPanel lines={selected.transcript} />

                {selected.notes && !selected.summary && (
                  <div className="card">
                    <h3>{t('history.liveNotes')}</h3>
                    <NotesPanel notes={selected.notes} />
                  </div>
                )}

                <div className="card">
                  <div className="card-head">
                    <h3 style={{ flex: 1 }}>{t('live.transcript')}</h3>
                    <span className="badge">{tn('history.lines', selected.transcript.length)}</span>
                  </div>
                  <div className="transcript" style={{ maxHeight: 520 }}>
                    {merged(selected).map((e, i) =>
                      e.kind === 'line' ? (
                        <div key={i} className={`line ${e.source}`}>
                          <span className="who">
                            {who(e, multiVoice)}
                            <span className="tiny muted line-time">{formatTime(e.at, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                          </span>
                          <span className="text">{highlight(e.text, query)}</span>
                        </div>
                      ) : (
                        <div key={i} className="hist-sugg">
                          <Icon name="sparkle" size="sm" /> {highlight(e.text.replace(/\s*\n+\s*/g, ' · '), query)}
                        </div>
                      ),
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

/** Transcript lines and suggestions in time order. */
function merged(c: CallDetail) {
  return [
    ...c.transcript.map((l) => ({ kind: 'line' as const, at: l.at, source: l.source, text: l.text, speaker: l.speaker })),
    ...c.suggestions.map((s) => ({ kind: 'sugg' as const, at: s.at, source: 'me' as const, text: s.text })),
  ].sort((a, b) => a.at - b.at);
}
