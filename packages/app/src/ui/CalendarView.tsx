import { useCallback, useEffect, useRef, useState } from 'react';
import type { CalendarConnection, CalendarConnections, CalendarEvent, CalendarEvents, CalendarProvider } from '@clariprompt/shared/calendars';
import { emptyWorkflow, matchProfile, prepareMeeting, type PreparedMeeting, type WorkflowState } from '@clariprompt/shared/workflow';
import type { Profile } from '@clariprompt/shared/types';
import { Alert, Icon, useUnsavedChanges, askConfirm } from './ui';
import { cleanError } from '../liveState';

const label = (p: CalendarProvider) => p === 'google' ? 'Google Calendar' : 'Outlook / Microsoft 365';
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function monday(value = new Date()) { const d = new Date(value); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return d.getTime(); }
const dayAt = (start: number, n: number) => { const d = new Date(start); d.setDate(d.getDate() + n); return d; };
export function CalendarView({ onPrepare, callRunning }: { onPrepare: (value: PreparedMeeting) => void; callRunning: boolean }) {
  const api = window.clariprompt.calendars!;
  const [week, setWeek] = useState(() => monday()), [connections, setConnections] = useState<CalendarConnections | null>(null), [result, setResult] = useState<CalendarEvents>({ events: [], errors: [] });
  const [state, setState] = useState<WorkflowState>(emptyWorkflow), [profiles, setProfiles] = useState<Profile[]>([]), [selected, setSelected] = useState<CalendarEvent | null>(null);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true), [showConnections, setShowConnections] = useState(false);
  const [connecting, setConnecting] = useState<{ provider: CalendarProvider; revision: number; until: number } | null>(null), [feedUrl, setFeedUrl] = useState('');
  const [filters, setFilters] = useState({ clariprompt: true, google: true, microsoft: true });
  const loadSequence = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++loadSequence.current;
    const [status, events, workflow, profiles] = await Promise.all([api.status(), api.events(week, dayAt(week, 7).getTime()), window.clariprompt.workflow!.get(), window.clariprompt.profiles.list()]);
    if (sequence !== loadSequence.current) return;
    setConnections(status); setResult(events); setState(workflow); setProfiles(profiles);
    setSelected(current => current ? events.events.find(e => e.id === current.id) || null : null);
    setError('');
  }, [week]);
  useEffect(() => {
    let active = true; setLoading(true);
    void load().catch(e => active && setError(cleanError(e))).finally(() => active && setLoading(false));
    const focus = () => { if (document.visibilityState === 'visible') void load().catch(e => active && setError(cleanError(e))); };
    window.addEventListener('focus', focus); const timer = setInterval(focus, 60000);
    return () => { active = false; loadSequence.current++; window.removeEventListener('focus', focus); clearInterval(timer); };
  }, [load]);
  useEffect(() => {
    if (!connecting) return;
    let active = true;
    const timer = setInterval(() => {
      if (Date.now() > connecting.until) { setConnecting(null); setNotice('Return here after authorizing your calendar, then refresh connections.'); return; }
      void api.status().then(status => {
        if (!active) return; setConnections(status);
        const changed = status.connections.find(c => c.provider === connecting.provider);
        if (changed && changed.revision > connecting.revision) { setConnecting(null); setNotice('Calendar connected. Choose which calendars to check and where to save bookings.'); void load().catch(e => setError(cleanError(e))); }
      }).catch(() => undefined);
    }, 3000);
    return () => { active = false; clearInterval(timer); };
  }, [connecting, load]);
  async function run(work: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await work(); return true; } catch (e) { setError(cleanError(e)); return false; } finally { setBusy(false); } }
  async function connect(provider: CalendarProvider) {
    await api.connect(provider);
    setConnecting({ provider, revision: connections?.connections.find(c => c.provider === provider)?.revision || 0, until: Date.now() + 180000 });
    setShowConnections(true); setNotice('Authorize the calendar in the opened browser tab, then return here.');
  }
  async function prepare(event: CalendarEvent) {
    let s = await window.clariprompt.workflow!.get();
    for (const attendee of event.attendees) if (!s.contacts.some(c => c.email.toLowerCase() === attendee.email.toLowerCase())) s = await window.clariprompt.workflow!.act({ type: 'contact', contact: { id: crypto.randomUUID(), name: attendee.name || attendee.email, email: attendee.email, company: '', notes: '', profileId: null } });
    const contacts = new Set(s.contacts.filter(c => event.attendees.some(a => a.email.toLowerCase() === c.email.toLowerCase())).map(c => c.id));
    const calls = await Promise.all(s.links.filter(l => l.contactId && contacts.has(l.contactId)).slice(-20).map(l => window.clariprompt.calls.get(l.callId).catch(() => null)));
    onPrepare(prepareMeeting(s, event, profiles, calls.filter(c => c !== null)));
  }
  const events = result.events.filter(e => filters[e.source] && e.status === 'active');
  return <section lang="en" className="calendar-workspace">
    <div className="calendar-heading"><div><h2>Your calendar</h2><p className="muted">Bookings and connected calendars in {Intl.DateTimeFormat().resolvedOptions().timeZone}.</p></div><div className="workflow-toolbar"><button className="btn" disabled={busy} onClick={() => void run(load)}><Icon name="refresh" /> Refresh</button><button className="btn btn-primary" onClick={() => setShowConnections(v => !v)}><Icon name="plus" /> Connect calendar</button></div></div>
    {error && <Alert>{error}</Alert>}{notice && <Alert kind="success">{notice}</Alert>}
    {connections?.notice && <p role="status">{connections.notice}</p>}
    {result.errors.map(e => <Alert key={e.connectionId}>{e.message} Open calendar connections to review this account.</Alert>)}
    {showConnections && <div className="calendar-connections card stack"><div className="workflow-toolbar"><h3>Calendar connections</h3><button className="btn btn-sm" onClick={() => setShowConnections(false)}>Close connections</button></div><p className="small muted">Check busy times across selected calendars and save bookings to a calendar you can edit. Your provider passwords stay with Google or Microsoft.</p>
      <div className="calendar-provider-grid">{connections?.providers.map(p => <div className="calendar-provider" key={p.id}><span className={`calendar-provider-mark provider-${p.id}`} aria-hidden="true">{p.id === 'google' ? 'G' : 'M'}</span><div><strong>{label(p.id)}</strong><p className="small muted">{p.configured ? connections.connections.some(c => c.provider === p.id) ? 'Account connected below' : 'View events and keep bookings in sync' : 'Connection setup is pending.'}</p></div><button className="btn" disabled={!p.configured || busy || !!connecting} onClick={() => void run(() => connect(p.id))}>{connections.connections.some(c => c.provider === p.id) ? 'Reconnect' : 'Connect'}</button></div>)}</div>
      {connecting && <div className="workflow-toolbar"><p role="status">Waiting for {label(connecting.provider)} authorization…</p><button className="btn btn-sm" onClick={() => setConnecting(null)}>Stop waiting</button></div>}
      {connections?.connections.map(c => <ConnectionEditor key={c.id} connection={c} busy={busy} onSave={selection => run(async () => { await api.select(c.id, selection); await load(); setNotice('Calendar choices saved. Booking updates will sync shortly.'); })} onRefresh={() => run(async () => { await api.refresh(c.id); await load(); })} onRetry={() => run(async () => { await api.retry(c.id); await load(); setNotice('Failed exports are queued to retry.'); })} onDisconnect={() => { void askConfirm('Disconnect this account? Syncing will stop. Events already exported will remain in the other calendar.').then((ok) => { if (ok) void run(async () => { await api.disconnect(c.id); await load(); }); }); }} />)}
      <div className="calendar-feed"><h3>Apple Calendar and other calendar apps</h3><p className="small muted">Subscribe to a private link to display ClariPrompt bookings. This is read-only; it does not read that app's busy times. Refresh timing is controlled by the calendar app.</p><div className="workflow-toolbar"><button className="btn" disabled={busy || !connections?.feedConfigured} onClick={async () => { if (connections?.feedEnabled && !(await askConfirm('Generate a new private link? Your previous subscription link will stop working.'))) return; void run(async () => { const feed = await api.feed(true); setFeedUrl(feed.url || ''); await load(); }); }}>{connections?.feedEnabled ? 'Generate new subscription link' : 'Get subscription link'}</button>{connections?.feedEnabled && <button className="btn btn-danger-ghost" disabled={busy} onClick={() => void run(async () => { await api.feed(false); setFeedUrl(''); await load(); })}>Disable subscription</button>}</div>{!connections?.feedConfigured && <p className="tiny muted">Subscription setup is pending.</p>}{feedUrl && <><label>Private subscription URL<input readOnly type="url" value={feedUrl} onFocus={e => e.target.select()} /></label><button className="btn" onClick={() => void run(async () => { await navigator.clipboard.writeText(feedUrl); setNotice('Private link copied. In your calendar app, choose Add calendar from URL / New calendar subscription.'); })}>Copy private link</button><p className="tiny muted">Anyone with this link can read your booking times and meeting links. Share it only with your own calendar app.</p></>}</div>
    </div>}
    <div className="calendar-navigation"><div className="workflow-toolbar"><button className="btn" aria-label="Previous week" onClick={() => setWeek(dayAt(week, -7).getTime())}>‹</button><button className="btn" onClick={() => setWeek(monday())}>Today</button><button className="btn" aria-label="Next week" onClick={() => setWeek(dayAt(week, 7).getTime())}>›</button><strong>{new Date(week).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – {dayAt(week, 6).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</strong></div><label>Choose date<input type="date" value={dateKey(new Date(week))} onChange={e => { if (e.target.value) setWeek(monday(new Date(e.target.value + 'T12:00:00'))); }} /></label></div>
    <div className="calendar-sources" role="group" aria-label="Visible calendars">{(['clariprompt', 'google', 'microsoft'] as const).map(p => <label key={p}><input type="checkbox" checked={filters[p]} onChange={e => setFilters(v => ({ ...v, [p]: e.target.checked }))} /><span className={`calendar-dot source-${p}`} />{p === 'clariprompt' ? 'ClariPrompt' : p === 'google' ? 'Google' : 'Outlook'}</label>)}</div>
    {loading && <p role="status">Loading calendar…</p>}
    <div className="calendar-week">{Array.from({ length: 7 }, (_, n) => { const start = dayAt(week, n), end = dayAt(week, n + 1), dayEvents = events.filter(e => e.startsAt < end.getTime() && e.endsAt > start.getTime()).sort((a, b) => a.startsAt - b.startsAt); return <section className={`calendar-day ${dateKey(start) === dateKey(new Date()) ? 'is-today' : ''}`} key={n} aria-label={start.toLocaleDateString()}><header><span>{start.toLocaleDateString(undefined, { weekday: 'short' })}</span><strong>{start.getDate()}</strong></header><div className="calendar-day-events">{dayEvents.map(e => <button key={e.id} className={`calendar-event source-${e.source} ${selected?.id === e.id ? 'selected' : ''}`} onClick={() => setSelected(e)}><span>{e.allDay ? 'All day' : new Date(e.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><strong>{e.title}</strong><small>{e.calendarName}{!e.busy ? ' · Free' : ''}</small></button>)}{!dayEvents.length && <p className="tiny muted">No events</p>}</div></section>; })}</div>
    {selected && <div className="card calendar-detail stack"><div className="workflow-toolbar"><h3>{selected.title}</h3><button className="btn btn-sm" onClick={() => setSelected(null)}>Close event</button></div><p>{new Date(selected.startsAt).toLocaleString()} – {new Date(selected.endsAt).toLocaleTimeString()} · {selected.calendarName}</p>{selected.attendees.map(a => <p key={a.email}>{a.name} <span className="muted">{a.email}</span></p>)}<label>Call profile<select value={matchProfile(state, selected, state.contacts.find(c => selected.attendees.some(a => a.email === c.email)), profiles)} onChange={e => void run(async () => { setState(await window.clariprompt.workflow!.act({ type: 'map', eventType: selected.eventType, profileId: e.target.value || null })); })}><option value="">No profile — transcript only</option>{profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><div className="workflow-toolbar">{selected.joinUrl && <button className="btn" onClick={() => void run(() => window.clariprompt.workflow!.openUrl(selected.joinUrl))}>Open meeting</button>}<button className="btn btn-primary" disabled={busy || callRunning} onClick={() => void run(() => prepare(selected))}>Prepare this meeting</button></div>{callRunning && <p className="small muted">Stop the current call before loading another meeting.</p>}</div>}
  </section>;
}

function ConnectionEditor({ connection: c, busy, onSave, onRefresh, onRetry, onDisconnect }: { connection: CalendarConnection; busy: boolean; onSave: (s: { checkIds: string[]; writeCalendar: string | null }) => Promise<boolean>; onRefresh: () => Promise<unknown>; onRetry: () => Promise<unknown>; onDisconnect: () => void }) {
  const [checkIds, setCheckIds] = useState(c.checkIds), [writeCalendar, setWrite] = useState(c.writeCalendar), [dirty, setDirty] = useState(false);
  useUnsavedChanges(dirty);
  useEffect(() => { if (!dirty) { setCheckIds(c.checkIds); setWrite(c.writeCalendar); } }, [c, dirty]);
  return <form className="calendar-connection stack" onSubmit={e => { e.preventDefault(); void onSave({ checkIds, writeCalendar }).then(ok => { if (ok) setDirty(false); }); }}><div className="workflow-toolbar"><div><strong>{label(c.provider)}</strong><div className="small muted">{c.label}</div></div><span className="badge">Connected</span></div>{c.error && <Alert>{c.error}</Alert>}
    <fieldset><legend>Calendars shown and checked for conflicts</legend><p className="tiny muted">Choose up to ten. If a selected calendar cannot be checked, bookings pause rather than show unverified availability.</p>{c.calendars.map(cal => <label className="calendar-check" key={cal.id}><input type="checkbox" checked={checkIds.includes(cal.id)} disabled={!checkIds.includes(cal.id) && checkIds.length >= 10} onChange={e => { setCheckIds(v => e.target.checked ? [...v, cal.id] : v.filter(id => id !== cal.id)); setDirty(true); }} />{cal.name}{cal.primary ? ' · Primary' : ''}</label>)}{checkIds.filter(id => !c.calendars.some(cal => cal.id === id)).map(id => <label className="calendar-check" key={id}><input type="checkbox" checked onChange={() => { setCheckIds(v => v.filter(v => v !== id)); setDirty(true); }} />Unavailable calendar — remove this selection</label>)}</fieldset>
    <label>Save ClariPrompt bookings to<select value={writeCalendar || ''} onChange={e => { setWrite(e.target.value || null); setDirty(true); }}><option value="">Do not export bookings</option>{c.calendars.filter(cal => cal.writable).map(cal => <option key={cal.id} value={cal.id}>{cal.name}</option>)}{writeCalendar && !c.calendars.some(cal => cal.id === writeCalendar && cal.writable) && <option value={writeCalendar}>Unavailable destination — choose another</option>}</select></label><p className="tiny muted">Saving a destination adds upcoming bookings and keeps their times and cancellations updated. Changing or removing it moves or removes ClariPrompt's exported entries. This does not send duplicate guest invitations.</p>
    <div className="workflow-toolbar"><button className="btn btn-primary" disabled={busy || !dirty}>Save calendar choices</button><button type="button" className="btn" disabled={busy} onClick={() => void onRefresh()}>Refresh calendar list</button><button type="button" className="btn btn-danger-ghost" disabled={busy} onClick={onDisconnect}>Disconnect</button></div><div className="small muted" role="status">{c.pending} booking update{c.pending === 1 ? '' : 's'} queued · {c.failed} failed{c.failed > 0 && <button type="button" className="text-button" onClick={() => void onRetry()}>Retry failed updates</button>}</div>
  </form>;
}
