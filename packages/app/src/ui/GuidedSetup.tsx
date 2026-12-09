import { WorkspaceArt } from './WorkspaceArt';
import { DocumentLimits } from './DocumentLimits';
import { useEffect, useRef, useState } from 'react';
import { GUIDE, guideNote, librarySlot, type GuideStep } from '@clariprompt/shared/guide';
import type { LibraryItem, Note, Profile } from '@clariprompt/shared/types';
import { cleanError } from '../liveState';
import { Alert, Icon, prefs } from './ui';
import { t, tn, type MessageKey } from '../i18n';

interface Draft {
  step: number;
  answers: Record<string, string>;
  /** Files attached on each step (their notes), to show what was added there and save reusable ones to My info. */
  files: Record<string, { id: number; title: string }[]>;
  /** Per step with a saved My info answer: false = write a different one (default: use the saved one). */
  reuse: Record<string, boolean>;
}

/** Guided answers are kept on this device while the user goes through the steps, so closing the app loses nothing. */
const draftKey = (id: string) => `guide.${id}`;
export const guideDoneKey = (id: string) => `guide.${id}.done`;
/** True while the user is part-way through the guide (answers or files saved on this device). */
export const hasGuideDraft = (id: string) => prefs.get(draftKey(id)) !== '';

const key = (mode: string, slot: string, part: 'label' | 'q' | 'hint') => `guide.${mode}.${slot}.${part}` as MessageKey;

/**
 * Builds a new profile by asking a few specific questions, one per screen. Answers become notes (titled by
 * their label), files attach straight away, and "Build profile" organizes everything in one go.
 */
export function GuidedSetup({ profile, notes, autoFocus, onNotesChanged, onFinished, onSkip }: {
  profile: Profile;
  /** Focus the first question straight away (the profile was just created). */
  autoFocus: boolean;
  notes: Note[];
  onNotesChanged: () => Promise<Note[]>;
  /** Called once the answers are saved; `error` is set when organizing failed (the answers are kept). */
  onFinished: (error?: string) => void;
  onSkip: () => void;
}) {
  const steps = GUIDE[profile.mode];
  const [draft, setDraft] = useState<Draft>(() => {
    const d = prefs.json<Draft>(draftKey(profile.id));
    return { step: Number(d.step) || 0, answers: d.answers ?? {}, files: d.files ?? {}, reuse: d.reuse ?? {} };
  });
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [busy, setBusy] = useState<'' | 'attaching' | 'building'>('');
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  useEffect(() => {
    window.clariprompt.library.list().then(setLibrary).catch(() => setLibrary([]));
  }, []);

  /** Saved My info answers for a step (a CV as text and as a PDF, say), when the step repeats across profiles. */
  const savedFor = (s: GuideStep) => (s.reusable ? library.filter((d) => d.slot === librarySlot(profile.mode, s.slot)) : []);
  const reusing = (s: GuideStep) => savedFor(s).length > 0 && draft.reuse[s.slot] !== false;

  const index = Math.min(draft.step, steps.length - 1);
  const step = steps[index];
  const last = index === steps.length - 1;
  const answer = draft.answers[step.slot] ?? '';
  const attached = draft.files[step.slot] ?? [];
  const saved = savedFor(step);
  const savedText = saved.find((d) => d.kind === 'text');
  const hasAnything = notes.length > 0 || steps.some((s) => reusing(s) || (draft.answers[s.slot] ?? '').trim());

  const save = (next: Draft) => {
    setDraft(next);
    prefs.set(draftKey(profile.id), JSON.stringify(next));
  };

  // Each new step: move focus to its question so keyboard and screen reader users start there.
  useEffect(() => {
    if (first.current) {
      first.current = false;
      if (!autoFocus) return;
    }
    heading.current?.focus();
  }, [index, autoFocus]);

  const go = (to: number) => { setError(''); save({ ...draft, step: Math.max(0, Math.min(steps.length - 1, to)) }); };

  async function attach() {
    setBusy('attaching'); setError('');
    try {
      const before = new Set(notes.map((n) => n.id));
      const skipped = await window.clariprompt.notes.addFiles(profile.id);
      const added = (await onNotesChanged()).filter((n) => !before.has(n.id)).map((n) => ({ id: n.id, title: n.title }));
      if (added.length) save({ ...draft, files: { ...draft.files, [step.slot]: [...attached, ...added] } });
      if (skipped.length) setError(t('profiles.skipped', { list: skipped.join('; ') }));
    } catch (e) { setError(cleanError(e)); }
    finally { setBusy(''); }
  }

  async function build() {
    setBusy('building'); setError('');
    try {
      for (const s of steps) {
        const saved = savedFor(s);
        // Saved My info answers: linked, so editing them later updates this profile too.
        if (reusing(s)) {
          for (const item of saved) await window.clariprompt.library.use(item.id, profile.id);
          continue;
        }
        // First time this question is answered: the answer and its files go to My info for the next profile.
        const firstTime = !!s.reusable && saved.length === 0;
        const slotKey = librarySlot(profile.mode, s.slot);
        if (firstTime) for (const file of draft.files[s.slot] ?? []) await window.clariprompt.library.saveNote(file.id, slotKey).catch(() => undefined);
        const text = (draft.answers[s.slot] ?? '').trim();
        if (!text) continue;
        const content = guideNote(t(key(profile.mode, s.slot, 'label')), text);
        if (firstTime) {
          const item = await window.clariprompt.library.create(slotKey, content);
          await window.clariprompt.library.use(item.id, profile.id);
        } else {
          await window.clariprompt.notes.add(profile.id, content);
        }
      }
      // A one-line answer such as the target role names the profile, unless the user already named it.
      const namer = steps.find((s) => s.names);
      const name = namer && (draft.answers[namer.slot] ?? '').trim();
      if (name && profile.name === t(`mode.${profile.mode}.label`)) await window.clariprompt.profiles.update(profile.id, { name: name.slice(0, 80) });
      // Saved: the draft is no longer needed and the guide won't come back, even if organizing fails below.
      prefs.set(draftKey(profile.id), '');
      prefs.set(guideDoneKey(profile.id), '1');
    } catch (e) {
      setBusy('');
      setError(cleanError(e));
      return;
    }
    let failure: string | undefined;
    try { await window.clariprompt.profiles.organize(profile.id); }
    catch (e) { failure = cleanError(e); }
    onFinished(failure);
  }

  const usingSaved = reusing(step);
  const canNext = usingSaved || answer.trim() !== '' || attached.length > 0;
  const setReuse = (on: boolean) => save({ ...draft, reuse: { ...draft.reuse, [step.slot]: on } });
  const fieldProps = {
    id: 'guide-answer',
    'aria-labelledby': 'guide-q',
    'aria-describedby': 'guide-hint',
    value: answer,
    disabled: busy === 'building',
    onChange: (e: { target: { value: string } }) => save({ ...draft, answers: { ...draft.answers, [step.slot]: e.target.value } }),
  };

  return (
    <section className="card guide" aria-labelledby="guide-q" aria-busy={busy === 'building'}>
      <nav className="guide-step-rail" aria-label={t('profiles.title')}>
        {steps.map((entry, i) => <button key={entry.slot} type="button" aria-label={`${i + 1}. ${t(key(profile.mode, entry.slot, 'label'))}`} aria-current={i === index ? 'step' : undefined} className={i === index ? 'current' : i < index ? 'complete' : ''} disabled={busy !== '' || i > index} onClick={() => go(i)}><span>{i < index ? <Icon name="check" size="sm" /> : i + 1}</span><span>{t(key(profile.mode, entry.slot, 'label'))}</span></button>)}
      </nav>
      <WorkspaceArt kind="profiles" className="guide-art" />
      <div className="guide-top">
        <span className="eyebrow">{t('guide.stepOf', { n: index + 1, total: steps.length })}</span>
        <span className="spacer" />
        <button type="button" className="text-button small" disabled={busy !== ''} onClick={onSkip}>{t('guide.skipSetup')}</button>
      </div>
      <div className="bar" aria-hidden="true" style={{ margin: '10px 0 18px' }}>
        <i style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
      </div>
      <h2 id="guide-q" ref={heading} tabIndex={-1} className="guide-q">
        {t(key(profile.mode, step.slot, 'q'))}
        {step.optional && <span className="badge">{t('guide.optional')}</span>}
      </h2>
      <p id="guide-hint" className="small muted" style={{ margin: '4px 0 12px' }}>{t(key(profile.mode, step.slot, 'hint'))}</p>
      {saved.length > 0 && (
        <fieldset className="reuse-choice">
          <legend className="visually-hidden">{t('guide.reuseLegend')}</legend>
          <label className={`reuse-option ${usingSaved ? 'on' : ''}`}>
            <input type="radio" name="guide-reuse" checked={usingSaved} disabled={busy !== ''} onChange={() => setReuse(true)} />
            <span>
              <strong>{t('guide.reuseSaved', { title: saved.map((d) => d.title).join(', ') })}</strong>
              {savedText && <span className="reuse-preview">{savedText.content.split('\n').slice(1).join(' ').trim().slice(0, 160)}</span>}
              {saved[0].usedBy.length > 0 && <span className="tiny muted">{tn('guide.reuseUsedIn', saved[0].usedBy.length)}</span>}
            </span>
          </label>
          <label className={`reuse-option ${usingSaved ? '' : 'on'}`}>
            <input type="radio" name="guide-reuse" checked={!usingSaved} disabled={busy !== ''} onChange={() => setReuse(false)} />
            <span>
              <strong>{t('guide.reuseNew')}</strong>
              <span className="tiny muted">{t('guide.reuseNewHint')}</span>
            </span>
          </label>
        </fieldset>
      )}
      {usingSaved ? null : step.input === 'short' ? (
        <input {...fieldProps} maxLength={120} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (busy !== '') return; if (last && hasAnything) void build(); else if (canNext) go(index + 1); } }} />
      ) : (
        <textarea {...fieldProps} rows={8} onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (busy !== '') return; if (last && hasAnything) void build(); else if (canNext) go(index + 1); } }} />
      )}
      {step.reusable && saved.length === 0 && <p className="tiny muted" style={{ marginTop: 6 }}><Icon name="star" size="sm" className="muted" /> {t('guide.willSave')}</p>}
      {step.files && !usingSaved && (
        <div className="row wrap" style={{ marginTop: 10, gap: 10 }}>
          <button type="button" className="btn btn-sm" disabled={busy !== ''} onClick={() => void attach()}>
            {busy === 'attaching' ? <span className="spinner" /> : <Icon name="file" size="sm" />} {t('guide.attach')}
          </button>
          <span className="tiny muted"><DocumentLimits /></span>
        </div>
      )}
      {attached.length > 0 && <p className="small" style={{ marginTop: 8 }}><Icon name="check" size="sm" className="muted" /> {t('guide.attached', { list: attached.map((f) => f.title).join(', ') })}</p>}
      {error && <div style={{ marginTop: 12 }}><Alert>{error}</Alert></div>}
      {last && !hasAnything && <p className="small muted" style={{ marginTop: 12 }}>{t('guide.needOne')}</p>}
      <div className="row wrap guide-nav">
        {index > 0 && <button type="button" className="btn btn-ghost" disabled={busy !== ''} onClick={() => go(index - 1)}>{t('guide.back')}</button>}
        <span className="spacer" />
        {!last && <button type="button" className="btn btn-ghost" disabled={busy !== ''} onClick={() => go(index + 1)}>{t('guide.skip')}</button>}
        {last ? (
          <button type="button" className="btn btn-primary" disabled={busy !== '' || !hasAnything} onClick={() => void build()}>
            {busy === 'building' ? <span className="spinner" /> : <Icon name="wand" size="sm" />} {busy === 'building' ? t('profiles.statusBusyTitle') : t('guide.build')}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" disabled={busy !== '' || !canNext} onClick={() => go(index + 1)}>
            {t('guide.next')} <Icon name="arrowRight" size="sm" />
          </button>
        )}
      </div>
      <p className="visually-hidden" role="status">{busy === 'building' ? t('profiles.statusBusyTitle') : ''}</p>
    </section>
  );
}
