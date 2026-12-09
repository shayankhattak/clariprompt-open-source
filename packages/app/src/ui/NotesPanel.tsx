import { useState } from 'react';
import type { LiveNotes, TranscriptLineView } from '@clariprompt/shared/types';
import { formatTime, t } from '../i18n';
import { relatedIndex } from './related';

function Section({ title, items, lines, onJump }: { title: string; items: string[]; lines?: TranscriptLineView[]; onJump?: (index: number) => void }) {
  if (!items.length) return null;
  return (
    <div className="notes-sec">
      <div className="eyebrow">{title}</div>
      <ul>{items.map((text, i) => {
        const index = lines ? relatedIndex(text, lines.map((l) => l.final ? l.text : '')) : -1;
        return <li key={i}>{text}{index >= 0 && onJump && <button className="text-button note-source" onClick={() => onJump(index)}>{t('workspace.relatedTurn')}</button>}</li>;
      })}</ul>
    </div>
  );
}

/** Running meeting notes (updated about once a minute during a call). */
export function NotesPanel({ notes, compact = false, lines, onJump }: { notes: LiveNotes; compact?: boolean; lines?: TranscriptLineView[]; onJump?: (index: number) => void }) {
  const [tab, setTab] = useState<'all' | 'points' | 'decisions' | 'actions' | 'questions'>('all');
  return (
    <div>
      {!compact && <div className="notes-tabs" role="group" aria-label={t('live.notes')}>
        {(['all', 'points', 'decisions', 'actions', 'questions'] as const).map((value) => <button className={`btn btn-sm ${tab === value ? 'on' : 'btn-ghost'}`} aria-pressed={tab === value} key={value} onClick={() => setTab(value)}>{value === 'all' ? t('workspace.all') : value === 'points' ? t('notes.keyPoints') : value === 'decisions' ? t('notes.decisions') : value === 'actions' ? t('notes.myActions') : t('notes.openQuestions')}</button>)}
      </div>}
      {!compact && notes.summary && <p className="notes-summary">{notes.summary}</p>}
      {!compact && (tab === 'all' || tab === 'decisions') && <Section title={t('notes.decisions')} items={notes.decisions ?? []} lines={lines} onJump={onJump} />}
      {(compact || tab === 'all' || tab === 'actions') && <Section title={t('notes.myActions')} items={notes.myActions} lines={lines} onJump={onJump} />}
      {(compact || tab === 'all' || tab === 'points') && <Section title={t('notes.keyPoints')} items={compact ? notes.keyPoints.slice(-4) : notes.keyPoints} lines={lines} onJump={onJump} />}
      {!compact && (tab === 'all' || tab === 'actions') && <Section title={t('notes.theirActions')} items={notes.othersActions} lines={lines} onJump={onJump} />}
      {!compact && (tab === 'all' || tab === 'questions') && <Section title={t('notes.openQuestions')} items={notes.openQuestions} lines={lines} onJump={onJump} />}
      {!compact && ((tab === 'actions' && !notes.myActions.length && !notes.othersActions.length) || (tab === 'decisions' && !notes.decisions?.length) || (tab === 'points' && !notes.keyPoints.length) || (tab === 'questions' && !notes.openQuestions.length)) && <p className="small muted">{t('workspace.emptyCategory')}</p>}
      <div className="tiny muted" style={{ marginTop: 12 }}>{t('notes.updated', { time: formatTime(notes.updatedAt) })}</div>
    </div>
  );
}
