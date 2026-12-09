import { LanguageAvailability } from './LanguageAvailability';
import { useScreenState } from './navigation';
import { useEffect, useState } from 'react';
import { defaultBookingSettings, BookingSettingsSchema, type BookingSettings } from '@clariprompt/shared/scheduling';
import { emptyWorkflow, matchProfile, prepareMeeting, type Contact, type Meeting, type PreparedMeeting, type SchedulerState, type WorkflowAction, type WorkflowState } from '@clariprompt/shared/workflow';
import type { Profile } from '@clariprompt/shared/types';
import { Alert, confirmLeave, Icon, PageHead, useUnsavedChanges, askConfirm } from './ui';
import { cleanError } from '../liveState';
import { TaskList } from './WorkflowOutcome';
import { CalendarView } from './CalendarView';

export function MeetingsView({ onPrepare, callRunning = false }: { onPrepare: (meeting: PreparedMeeting) => void; callRunning?: boolean }) {
  const api = window.clariprompt.workflow!;
  const [state, setState] = useState<WorkflowState>(emptyWorkflow), [scheduler, setScheduler] = useState<SchedulerState | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [section, setSection] = useScreenState<'upcoming' | 'calendar' | 'contacts' | 'tasks' | 'booking'>('meetings.section', 'upcoming');
  const [selected, setSelected] = useState<string | null>(null), [brief, setBrief] = useState<PreparedMeeting | null>(null);
  async function reload() {
    const [s, p] = await Promise.all([api.get(), window.clariprompt.profiles.list()]); setState(s); setProfiles(p);
  }
  async function run(work: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await work(); return true; } catch (e) { setError(cleanError(e)); return false; } finally { setBusy(false); } }
  const act = async (a: WorkflowAction) => { setState(await api.act(a)); setBrief(null); };
  useEffect(() => {
    let active = true;
    const refresh = async () => { const remote = await api.sync(); if (!active) return; setScheduler(remote); await reload(); };
    void run(refresh);
    const timer = setInterval(() => { if (document.visibilityState === 'visible') void refresh().catch(e => active && setError(cleanError(e))); }, 60000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  async function sync() { const s = await api.sync(); setScheduler(s); await reload(); setBrief(null); setNotice('Meetings refreshed.'); }
  async function prepare(m: Meeting, contactId?: string) {
    const s = await api.get(), calls = await Promise.all(s.links.filter(l => s.contacts.some(c => c.id === l.contactId && m.attendees.some(a => a.email === c.email))).slice(-20).map(l => window.clariprompt.calls.get(l.callId).catch(() => null)));
    setBrief(prepareMeeting(s, m, profiles, calls.filter(c => c !== null), contactId));
  }
  const upcoming = state.meetings.filter(m => m.status === 'active' && m.endsAt > Date.now()).sort((a, b) => a.startsAt - b.startsAt);
  const chosen = upcoming.find(m => m.id === selected);
  return <div lang="en" className="page meetings-view">
    <LanguageAvailability /><PageHead icon="history" title="Meetings" sub="Book, prepare and follow through." />
    <div className="workflow-tabs" role="group" aria-label="Meeting workspace">{(['upcoming', 'calendar', 'contacts', 'tasks', 'booking'] as const).filter(s => s !== 'calendar' || !!window.clariprompt.calendars).map(s => <button aria-pressed={section === s} className={`btn ${section === s ? 'btn-primary' : ''}`} key={s} onClick={() => { if (s !== section && !confirmLeave()) return; setSection(s); setBrief(null); }}>{({ upcoming: 'Upcoming', calendar: 'Calendar', contacts: 'Contacts', tasks: 'Tasks', booking: 'Booking page' })[s]}</button>)}</div>
    {section === 'calendar' && window.clariprompt.calendars && <CalendarView onPrepare={onPrepare} callRunning={callRunning} />}
    {error && <Alert>{error}</Alert>}{notice && <Alert kind="success">{notice}</Alert>}
    {section === 'booking' && <BookingForm settings={scheduler?.settings ?? null} bookingUrl={scheduler?.bookingUrl || ''} busy={busy} onSave={settings => run(async () => { await api.configure(settings); await sync(); setNotice('Booking page saved.'); })} />}
    {section === 'upcoming' && <>
      <div className="workflow-toolbar"><p className="muted">{scheduler?.connected ? 'Bookings made through your ClariPrompt page appear here.' : 'Set up your booking page to receive meetings.'}</p><div className="workflow-toolbar">{window.clariprompt.calendars && <button className="btn" onClick={() => setSection('calendar')}>View calendar / Connect</button>}<button className="btn" disabled={busy} onClick={() => void run(sync)}>Refresh meetings</button></div></div>
      {scheduler?.truncated && <Alert>Showing the first 100 meetings. More bookings are stored on the service.</Alert>}
      <div className="workflow-columns"><div className="stack">{!upcoming.length && <div className="card"><h3>No upcoming meetings</h3><p>Share your booking link to invite someone to a call.</p><button className="btn" onClick={() => setSection('booking')}>Set up booking page</button></div>}
        {upcoming.map(m => <button className={`card meeting-card ${m.id === selected ? 'selected' : ''}`} key={m.id} onClick={() => { setSelected(m.id); setBrief(null); }}><span className="eyebrow">{new Date(m.startsAt).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</span><strong>{m.title}</strong><span>{new Date(m.startsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {Math.round((m.endsAt - m.startsAt) / 60000)} min</span><span className="muted">{m.attendees.map(a => a.name).join(', ')}</span></button>)}
      </div><div>{chosen ? <div className="card stack"><h2>{chosen.title}</h2><p>{new Date(chosen.startsAt).toLocaleString()} <span className="muted">({Intl.DateTimeFormat().resolvedOptions().timeZone})</span></p>
        {chosen.attendees.map(a => <div key={a.email}><strong>{a.name}</strong><div className="small muted">{a.email}</div>{a.answers.map((q, i) => <p key={i}><strong>{q.question}</strong><br />{q.answer}</p>)}</div>)}
        <label>Call profile<select value={matchProfile(state, chosen, state.contacts.find(c => chosen.attendees.some(a => a.email === c.email)), profiles)} onChange={e => void run(() => act({ type: 'map', eventType: chosen.eventType, profileId: e.target.value || null }))}><option value="">No profile — transcript only</option>{profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
        <p className="tiny muted">This selection applies to future bookings from this booking page.</p>
        <button className="btn btn-primary" disabled={busy} onClick={() => void run(() => prepare(chosen))}><Icon name="file" /> Prepare for this call</button>
        {chosen.joinUrl && <button className="btn" onClick={() => void run(() => api.openUrl(chosen.joinUrl))}>Open meeting link</button>}
        <button className="btn btn-danger-ghost" disabled={busy} onClick={() => { void askConfirm('Cancel this booking and notify the guest?').then((ok) => { if (ok) void run(async () => { await api.cancelBooking(chosen.id); await sync(); setSelected(null); }); }); }}>Cancel booking</button>
        {brief && <section className="preparation-brief"><h3>Your preparation brief</h3><p className="workflow-prewrap">{brief.context}</p><p className="small muted">Your selected profile adds your saved business facts when you start. Review the brief before using it.</p>{callRunning && <p>Stop the current call before using this preparation.</p>}<button className="btn btn-primary" disabled={callRunning} onClick={() => onPrepare(brief)}>Use this preparation in a call</button></section>}
      </div> : <div className="card muted">Choose a meeting to review its questions and prepare.</div>}</div></div>
    </>}
    {section === 'contacts' && <Contacts state={state} profiles={profiles} act={a => run(() => act(a))} />}
    {section === 'tasks' && <div className="card"><h2>Tasks</h2><TaskList state={state} onAction={a => run(() => act(a))} /></div>}
  </div>;
}

function BookingForm({ settings, bookingUrl, busy, onSave }: { settings: BookingSettings | null; bookingUrl: string; busy: boolean; onSave: (s: BookingSettings) => Promise<boolean> }) {
  const [value, setValue] = useState<BookingSettings>(() => settings || { ...defaultBookingSettings('meet-' + crypto.randomUUID().slice(0, 8)), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  const [dirty, setDirty] = useState(false), [error, setError] = useState(''), [copied, setCopied] = useState(false);
  useUnsavedChanges(dirty);
  useEffect(() => { if (settings && !dirty) setValue(settings); }, [settings, dirty]);
  const update = (p: Partial<BookingSettings>) => { setValue(v => ({ ...v, ...p })); setDirty(true); };
  return <form className="card stack" onSubmit={e => { e.preventDefault(); const p = BookingSettingsSchema.safeParse(value); if (!p.success) { setError(p.error.issues[0].message); return; } setError(''); void onSave(p.data).then(ok => { if (ok) setDirty(false); }); }}>
    <h2>Your booking page</h2><p className="muted">One simple meeting type, with weekly availability. Invitees do not need an account.</p>
    {bookingUrl && <div className="workflow-toolbar"><code className="workflow-link">{bookingUrl}</code><button type="button" className="btn" onClick={() => void navigator.clipboard.writeText(bookingUrl).then(() => setCopied(true)).catch(() => setError('Could not copy the link. Select and copy it above.'))}>{copied ? 'Copied' : 'Copy link'}</button></div>}
    <label className="check-row"><input type="checkbox" checked={value.enabled} onChange={e => update({ enabled: e.target.checked })} /> Accept bookings</label>
    <div className="workflow-form-grid"><label>Your public name<input required maxLength={100} value={value.displayName} onChange={e => update({ displayName: e.target.value })} /></label><label>Booking link name<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" minLength={4} maxLength={48} value={value.slug} onChange={e => update({ slug: e.target.value })} /></label>
    <label>Meeting title<input required maxLength={120} value={value.title} onChange={e => update({ title: e.target.value })} /></label><label>Time zone<input required list="booking-timezones" value={value.timezone} onChange={e => update({ timezone: e.target.value })} /><datalist id="booking-timezones">{Intl.supportedValuesOf('timeZone').map(zone => <option key={zone} value={zone} />)}</datalist></label>
    <label>Duration (minutes)<select value={value.duration} onChange={e => update({ duration: Number(e.target.value) })}>{[15, 30, 45, 60, 90, 120].map(n => <option key={n}>{n}</option>)}</select></label><label>Buffer between calls (minutes)<input type="number" min={0} max={60} step={5} value={value.buffer} onChange={e => update({ buffer: Number(e.target.value) })} /></label>
    <label>Available from<input type="time" step={900} required value={value.startTime} onChange={e => update({ startTime: e.target.value })} /></label><label>Available until<input type="time" step={900} required value={value.endTime} onChange={e => update({ endTime: e.target.value })} /></label>
    <label>Minimum notice (hours)<input type="number" min={1} max={168} value={value.minNoticeHours} onChange={e => update({ minNoticeHours: Number(e.target.value) })} /></label><label>Book ahead (days)<input type="number" min={1} max={60} value={value.horizonDays} onChange={e => update({ horizonDays: Number(e.target.value) })} /></label></div>
    <fieldset><legend>Available days</legend><div className="workflow-days">{['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => <label key={d}><input type="checkbox" checked={value.days.includes(i)} onChange={e => update({ days: e.target.checked ? [...value.days, i].sort() : value.days.filter(n => n !== i) })} />{d}</label>)}</div></fieldset>
    <label>Meeting link (optional)<input type="url" maxLength={2000} placeholder="https://…" value={value.locationUrl} onChange={e => update({ locationUrl: e.target.value })} /></label>
    <label>Booking questions (one per line, up to five)<textarea rows={4} maxLength={1254} value={value.questions.join('\n')} onChange={e => update({ questions: e.target.value.split('\n') })} onBlur={() => update({ questions: value.questions.map(q => q.trim()).filter(Boolean) })} /></label>
    <p className="small muted">ClariPrompt prevents overlapping bookings made here and checks busy times in calendars you connect and select. Use the Calendar tab to manage connections. Your meeting link is shared after booking. Changing your link name stops the old public link.</p>
    {error && <Alert>{error}</Alert>}<button className="btn btn-primary" disabled={busy}>Save booking page</button>
  </form>;
}

function Contacts({ state, profiles, act }: { state: WorkflowState; profiles: Profile[]; act: (a: WorkflowAction) => Promise<boolean> }) {
  const [editing, setEditing] = useState<Contact | null>(null);
  useUnsavedChanges(!!editing);
  return <div className="workflow-columns"><div className="stack"><button className="btn btn-primary" onClick={() => setEditing({ id: crypto.randomUUID(), name: '', email: '', company: '', notes: '', profileId: null })}>Add contact</button>{state.contacts.map(c => <button key={c.id} className="card meeting-card" onClick={() => setEditing(c)}><strong>{c.name}</strong><span>{c.email}</span><span className="muted">{c.company}</span></button>)}{!state.contacts.length && <p>Booking attendees are added here automatically.</p>}</div>
    {editing ? <form className="card stack" onSubmit={e => { e.preventDefault(); void act({ type: 'contact', contact: editing }).then(ok => { if (ok) setEditing(null); }); }}><h2>Contact details</h2>{(['name', 'email', 'company'] as const).map(key => <label key={key}>{({ name: 'Name', email: 'Email', company: 'Company' })[key]}<input type={key === 'email' ? 'email' : 'text'} required={key === 'name'} maxLength={key === 'email' ? 254 : key === 'company' ? 160 : 120} value={editing[key]} onChange={e => setEditing({ ...editing, [key]: e.target.value })} /></label>)}<label>Default profile<select value={editing.profileId || ''} onChange={e => setEditing({ ...editing, profileId: e.target.value || null })}><option value="">No default</option>{profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Preparation notes<textarea maxLength={6000} rows={5} value={editing.notes} onChange={e => setEditing({ ...editing, notes: e.target.value })} /></label><div className="workflow-toolbar"><button className="btn btn-primary">Save contact</button><button className="btn" type="button" onClick={() => setEditing(null)}>Cancel</button>{state.contacts.some(c => c.id === editing.id) && <button type="button" className="btn btn-danger-ghost" onClick={() => { void askConfirm('Delete this contact? Existing tasks will be kept.').then((ok) => { if (ok) void act({ type: 'remove-contact', id: editing.id }).then(ok => { if (ok) setEditing(null); }); }); }}>Delete</button>}</div></form> : <div className="card muted">Choose a contact to edit their information and preparation notes.</div>}
  </div>;
}
