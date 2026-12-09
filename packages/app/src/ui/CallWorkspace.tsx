import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { LiveNotes, Profile, Suggestion, TranscriptLineView } from '@clariprompt/shared/types';
import { hasMultipleVoices } from '@clariprompt/shared/types';
import { t } from '../i18n';
import { Icon, prefs } from './ui';
import { NotesPanel } from './NotesPanel';
import { AnswerFor, SuggestionCard } from './SuggestionCard';
import { profilePassages, relatedIndex } from './related';
import { who } from './who';
import { AskBar } from './AskBar';
import { TRANSCRIPT_WINDOW, transcriptWindow, windowFor } from './transcript-window';

const TranscriptRow = memo(function TranscriptRow({ line, multiVoice, selected, translation }: {
  line: TranscriptLineView; multiVoice: boolean; selected: boolean; translation?: string;
}) {
  return <div data-line-id={line.id} tabIndex={-1} className={`line ${line.source} ${line.final ? '' : 'interim'} ${selected ? 'line-selected' : ''}`}>
    <span className="who">{who(line, multiVoice)}</span><span className="text">{line.text}{translation && <span className="translation">{translation}</span>}</span>
  </div>;
});

export function CallWorkspace({ lines, suggestions, notes, profile, running, cues, onCues, translations, onError }: {
  lines: TranscriptLineView[]; suggestions: Suggestion[]; notes: LiveNotes | null;
  profile: Profile | null; running: boolean; cues: boolean; onCues: (on: boolean) => void;
  translations: Record<string, string>;
  onError?: (message: string) => void;
}) {
  const [focus, setFocus] = useState(false);
  const [tab, setTab] = useState<'answer' | 'transcript' | 'notes'>('answer');
  const [notesOpen, setNotesOpen] = useState(true);
  const [width, setWidth] = useState(() => Math.max(24, Math.min(42, Number(prefs.get('workspace.width')) || 30)));
  const [notesWidth, setNotesWidth] = useState(() => Math.max(22, Math.min(32, Number(prefs.get('workspace.notesWidth')) || 25)));
  const [selectedLine, setSelectedLine] = useState<string | null>(null);
  const [following, setFollowing] = useState(true);
  // null follows the tail; a fixed offset preserves the reader's place as new lines arrive.
  const [windowOffset, setWindowOffset] = useState<number | null>(null);
  const { start: windowStart, end: windowEnd } = transcriptWindow(lines.length, windowOffset);
  const visibleLines = lines.slice(windowStart, windowEnd);
  const box = useRef<HTMLDivElement>(null);
  const resetScroll = useRef(false);
  const showAnswers = !!profile;
  const multiVoice = hasMultipleVoices(lines);
  const shown = suggestions.filter((s) => !(s.superseded && !s.text.trim()));
  const latest = shown.at(-1);
  const lastQuestion = [...lines].reverse().find((l) => l.source === 'them' && l.final)?.text;
  const passages = useMemo(() => profilePassages(profile?.brain ?? ''), [profile?.brain]);
  const related = useMemo(() => latest?.done ? relatedIndex(latest.text, passages) : -1, [latest?.text, latest?.done, passages]);

  useEffect(() => {
    if (following && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [lines, following, tab, focus]);

  useEffect(() => {
    if (resetScroll.current && box.current) { box.current.scrollTop = 0; resetScroll.current = false; }
  }, [windowOffset]);

  useEffect(() => {
    if (selectedLine === null || !box.current) return;
    const line = [...box.current.querySelectorAll<HTMLElement>('[data-line-id]')].find((element) => element.dataset.lineId === selectedLine);
    line?.scrollIntoView({ block: 'center', behavior: 'instant' });
    line?.focus({ preventScroll: true });
  }, [selectedLine, tab, focus]);

  const jumpTo = (index: number) => {
    setFollowing(false);
    setFocus(false);
    setTab('transcript');
    setWindowOffset(windowFor(index));
    setSelectedLine(lines[index].id);
  };

  const changeWindow = (offset: number) => {
    resetScroll.current = true;
    setFollowing(false);
    setSelectedLine(null);
    setWindowOffset(offset);
  };

  const selectPanel = (panel: typeof tab) => {
    setTab(panel);
    setFocus(false);
    if (panel === 'notes') setNotesOpen(true);
    // At wide sizes all panels remain visible: selecting a panel moves focus into it.
    requestAnimationFrame(() => {
      const target = document.getElementById(`workspace-${panel}`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'nearest' });
    });
  };

  return (
    <section className={`call-workspace ${focus ? 'is-focused' : ''} ${!notesOpen ? 'notes-hidden' : ''} ${!showAnswers ? 'transcript-only' : ''}`} style={{ '--transcript-width': `${width}fr`, '--answer-width': `${100 - width - (notesOpen ? notesWidth : 0)}fr`, '--notes-width': `${notesWidth}fr` } as CSSProperties}>
      <div className="workspace-toolbar">
        <div className="workspace-tabs" role="group" aria-label={t('workspace.panels')} style={{ '--tab-count': showAnswers ? 3 : 1, '--active-tab': showAnswers ? ['answer', 'transcript', 'notes'].indexOf(tab) : 0 } as CSSProperties}>
          {(showAnswers ? ['answer', 'transcript', 'notes'] as const : ['transcript'] as const).map((panel) => (
            <button key={panel} className={`btn btn-sm ${tab === panel ? 'on' : 'btn-ghost'}`} aria-pressed={tab === panel} aria-controls={`workspace-${panel}`} onClick={() => selectPanel(panel)}>
              <Icon name={panel === 'answer' ? 'sparkle' : panel === 'transcript' ? 'chat' : 'file'} size="sm" />
              {panel === 'answer' ? t('workspace.answer') : panel === 'transcript' ? t('live.transcript') : t('live.notes')}
            </button>
          ))}
        </div>
        {showAnswers && <div className="workspace-tools">
          <details className="workspace-size" onKeyDown={(event) => { if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}>
            <summary className="btn btn-sm btn-ghost"><Icon name="sliders" size="sm" />{t('workspace.layout')}</summary>
            <div className="workspace-size-popover">
              <label className="field"><span>{t('live.transcript')}</span><input aria-label={t('workspace.transcriptWidth')} type="range" min="24" max="42" value={width} onChange={(e) => { setWidth(Number(e.target.value)); prefs.set('workspace.width', e.target.value); }} /></label>
              <label className="field"><span>{t('live.notes')}</span><input aria-label={t('workspace.notesWidth')} type="range" min="22" max="32" value={notesWidth} onChange={(e) => { setNotesWidth(Number(e.target.value)); prefs.set('workspace.notesWidth', e.target.value); }} /></label>
              <button className="btn btn-sm" onClick={() => { setWidth(30); setNotesWidth(25); prefs.set('workspace.width', '30'); prefs.set('workspace.notesWidth', '25'); }}>{t('workspace.reset')}</button>
            </div>
          </details>
          <button className={`btn btn-sm ${!notesOpen ? 'on' : 'btn-ghost'}`} aria-pressed={!notesOpen} onClick={() => { setNotesOpen(!notesOpen); if (tab === 'notes') setTab('answer'); }}>{notesOpen ? t('workspace.hideNotes') : t('workspace.showNotes')}</button>
          <button className={`btn btn-sm ${focus ? 'on' : 'btn-ghost'}`} aria-pressed={focus} onClick={() => { setFocus(!focus); setTab('answer'); }}><Icon name="maximize" size="sm" />{t('workspace.focus')}</button>
        </div>}
      </div>
      <div className="workspace-panels" data-panel={showAnswers ? tab : 'transcript'}>
        <section id="workspace-transcript" tabIndex={-1} className="card workspace-transcript" aria-label={t('live.transcript')}>
          <div className="workspace-panel-head"><h3><Icon name="chat" size="sm" />{t('live.transcript')}</h3><span className="badge">{lines.filter((l) => l.final).length}</span></div>
          {lines.length > TRANSCRIPT_WINDOW && <div className="transcript-navigation">
            <button className="btn btn-sm" disabled={windowStart === 0} onClick={() => changeWindow(Math.max(0, windowStart - TRANSCRIPT_WINDOW))}>{t('workspace.olderPassages')}</button>
            <span className="tiny muted" role="status">{t('workspace.passageRange', { start: windowStart + 1, end: windowEnd, total: lines.length })}</span>
            <button className="btn btn-sm" disabled={windowEnd === lines.length} onClick={() => changeWindow(windowEnd)}>{t('workspace.newerPassages')}</button>
          </div>}
          <div ref={box} id="call-transcript" className="transcript" onScroll={() => {
            const el = box.current;
            if (!el) return;
            const atLatest = windowEnd === lines.length && el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            setFollowing(atLatest);
            if (!atLatest && windowOffset === null) setWindowOffset(windowStart);
          }}>
            {!lines.length && <p className="muted">{t('live.listeningEmpty')}</p>}
            {visibleLines.map(line => <TranscriptRow key={line.id} line={line} multiVoice={multiVoice} selected={selectedLine === line.id} translation={translations[line.id]} />)}
          </div>
          {!following && <button className="btn btn-sm follow-latest" onClick={() => { setFollowing(true); setWindowOffset(null); setSelectedLine(null); }}>{t('workspace.follow')}</button>}
        </section>
        {showAnswers && <section id="workspace-answer" tabIndex={-1} className="card answer-card workspace-answer" aria-label={t('workspace.answer')}>
          <div className="workspace-panel-head"><h3><Icon name="sparkle" size="sm" />{t('workspace.answer')}</h3><div className="seg sm" role="group" aria-label={t('live.cuesTitle')}>
            <button className={cues ? 'on' : ''} aria-pressed={cues} onClick={() => onCues(true)}>{t('live.cues')}</button><button className={!cues ? 'on' : ''} aria-pressed={!cues} onClick={() => onCues(false)}>{t('live.full')}</button>
          </div></div>
          <AnswerFor s={latest} latest={lastQuestion} />
          {latest ? <SuggestionCard key={latest.id} s={latest} cues={cues} /> : <div className="workspace-empty"><span className="card-icon"><Icon name="sparkle" /></span><p>{t('live.answerEmptyNoKey')}</p></div>}
          {latest?.done && <details className="answer-context"><summary>{t('workspace.context')}</summary><p className="tiny muted">{t('workspace.contextHint')}</p>{related >= 0 ? <blockquote>{passages[related]}</blockquote> : <p className="small muted">{t('workspace.noContext')}</p>}{!!profile.gaps.length && <div className="note-warn"><Icon name="alert" size="sm" /><div><strong>{t('workspace.gaps')}</strong><ul>{profile.gaps.map((gap, i) => <li key={i}>{gap}</li>)}</ul></div></div>}</details>}
          {running && <AskBar compact onError={onError} />}
          {shown.length > 1 && <details className="older-list"><summary>{t('live.earlier')} <span className="badge">{shown.length - 1}</span></summary>{shown.slice(0, -1).reverse().map((s) => <SuggestionCard key={s.id} s={s} compact />)}</details>}
        </section>}
        {showAnswers && notesOpen && <section id="workspace-notes" tabIndex={-1} className="card workspace-notes" aria-label={t('live.notes')}><div className="workspace-panel-head"><h3><Icon name="file" size="sm" />{t('live.notes')}</h3><span className="status-dot" /></div>{notes ? <NotesPanel notes={notes} lines={lines} onJump={jumpTo} /> : <div className="workspace-empty"><Icon name="file" /><p>{running ? t('live.notesSoon') : t('live.noNotes')}</p></div>}</section>}
      </div>
    </section>
  );
}
