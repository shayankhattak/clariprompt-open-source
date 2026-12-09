import { useState } from 'react';
import { replaceSection, sectionText, splitSections, type Section } from '@clariprompt/shared/markdown-sections';
import { Icon, prefs } from './ui';
import { t } from '../i18n';

/**
 * The knowledge base as readable sections, each edited in its own box, with a switch to the plain-text editor.
 * Every change is passed up as the whole Markdown text; unedited sections stay byte for byte as they were.
 */
export function KnowledgeEditor({ value, onChange, describedBy, headingId = 'kb-title', disabled = false, maxLength }: { value: string; onChange: (v: string) => void; describedBy: string; headingId?: string; disabled?: boolean; maxLength?: number }) {
  const [view, setView] = useState<'sections' | 'text'>(() => (prefs.get('profiles.kbView') === 'text' ? 'text' : 'sections'));
  // While a box has focus, its own text is shown as typed (trailing line breaks included), and edits are applied to the
  // sections as they were on focus. A typed "## " heading becomes its own section only after the box loses focus.
  const [typing, setTyping] = useState<{ index: number; text: string; base: Section[] } | null>(null);
  const switchTo = (v: 'sections' | 'text') => { setView(v); prefs.set('profiles.kbView', v); };

  const sections = typing ? typing.base : splitSections(value);
  const shown = sections.map((s, i) => ({ s, i })).filter(({ s }) => s.title !== null || s.body.trim());

  if (view === 'text' || !value.trim()) {
    return (
      <>
        <textarea rows={12} aria-labelledby={headingId} aria-describedby={describedBy} className="kb" maxLength={maxLength} disabled={disabled} placeholder={t('profiles.kbPlaceholder')} value={value} onChange={(e) => onChange(e.target.value)} />
        {value.trim() && <button type="button" className="text-button small" style={{ marginTop: 8 }} onClick={() => switchTo('sections')}>{t('profiles.kbEditSections')}</button>}
      </>
    );
  }

  return (
    <>
      <div className="kb-sections" role="group" aria-labelledby={headingId} aria-describedby={describedBy}>
        {shown.map(({ s, i }) => {
          const text = typing?.index === i ? typing.text : sectionText(s);
          return (
            <div className="kb-section" key={i}><span className="kb-section-number" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              <label className="kb-section-title" htmlFor={`${headingId}-section-${i}`}>{s.title ?? t('profiles.kbIntro')}</label>
              <textarea
                id={`${headingId}-section-${i}`}
                className="kb-section-text"
                rows={Math.min(14, Math.max(2, text.split('\n').length + 1))}
                value={text}
                disabled={disabled}
                maxLength={maxLength}
                onFocus={() => setTyping({ index: i, text, base: sections })}
                onBlur={() => setTyping(null)}
                onChange={(e) => {
                  const base = typing?.index === i ? typing.base : sections;
                  const next = replaceSection(base, i, e.target.value);
                  if (!maxLength || next.length <= maxLength) { setTyping({ index: i, text: e.target.value, base }); onChange(next); }
                }}
              />
            </div>
          );
        })}
      </div>
      <button type="button" className="text-button small" style={{ marginTop: 8 }} onClick={() => switchTo('text')}>{t('profiles.kbEditText')}</button>
    </>
  );
}

/** Missing facts as questions with an answer box each; answers are added as notes and merged in one go. */
export function GapQuestions({ gaps, answers, onAnswers, busy, onSubmit }: {
  gaps: string[];
  answers: Record<number, string>;
  onAnswers: (a: Record<number, string>) => void;
  busy: boolean;
  onSubmit: () => void;
}) {
  const any = Object.values(answers).some((a) => a.trim());
  return (
    <div className="gap-questions" role="group" aria-labelledby="gaps-title" aria-describedby="gaps-sub">
      <h3 id="gaps-title"><Icon name="help" />{t('profiles.gapsTitle')}</h3>
      <p id="gaps-sub" className="small muted">{t('profiles.gapsSub')}</p>
      {gaps.map((g, i) => (
        <label key={i} className="field" style={{ marginTop: 10 }}>
          <span className="field-label">{g}</span>
          <input value={answers[i] ?? ''} placeholder={t('profiles.gapPlaceholder')} maxLength={2000} disabled={busy} onChange={(e) => onAnswers({ ...answers, [i]: e.target.value })} />
        </label>
      ))}
      <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 12 }} disabled={!any || busy} onClick={onSubmit}>{t('profiles.gapsSave')}</button>
    </div>
  );
}
