import { useState } from 'react';
import { cleanError } from '../liveState';
import { Icon, useHotkeys, withKeys } from './ui';
import { t } from '../i18n';

/** One-tap requests during a call, phrased as instructions for the answer engine (in the screen language). */
const QUICK = ['whatAsked', 'recap', 'shorter', 'clarify'] as const;

/**
 * Ask during a call: quick actions, a typed request, and (desktop) an answer that reads the screen.
 * Typing needs keyboard focus, so this is in the main window and the side panel; the under-camera strip
 * never takes focus and offers only the screen button.
 */
export function AskBar({ compact = false, collapsible = false, onError }: {
  compact?: boolean;
  /** Small windows: one row (read screen + "Ask…") until opened, so the answer keeps the space. */
  collapsible?: boolean;
  onError?: (message: string) => void;
}) {
  const hotkeys = useHotkeys();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(!collapsible);
  const screen = !!window.clariprompt.platform.screen;

  const send = async (o: { ask?: string; screen?: boolean }) => {
    setBusy(true);
    try {
      await window.clariprompt.live.ask(o);
      if (o.ask === text) setText('');
    } catch (e) {
      onError?.(cleanError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`askbar ${compact ? 'compact' : ''}`}>
      <div className="ask-chips" role="group" aria-label={t('ask.quickAria')}>
        {screen && (
          <button className="chip chip-accent" disabled={busy} onClick={() => void send({ screen: true })} title={withKeys('ask.readScreenTitle', hotkeys.screen)}>
            <Icon name="monitor" size="sm" /> {t('ask.readScreen')}
          </button>
        )}
        {open && QUICK.map((q) => (
          <button key={q} className="chip" disabled={busy} title={t(`ask.${q}.title`)} onClick={() => void send({ ask: t(`ask.${q}.prompt`) })}>
            {t(`ask.${q}.label`)}
          </button>
        ))}
        {collapsible && (
          <button type="button" className="chip" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('ask.collapse') : t('ask.expand')}
          </button>
        )}
      </div>
      {open && <form
        className="ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) void send({ ask: text.trim() });
        }}
      >
        <input
          aria-label={t('ask.aria')}
          placeholder={compact ? t('ask.placeholderShort') : t('ask.placeholder')}
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
        />
        {screen && !compact && (
          <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={busy || !text.trim()} aria-label={t('ask.withScreen')} title={t('ask.withScreen')} onClick={() => void send({ ask: text.trim(), screen: true })}>
            <Icon name="monitor" size="sm" />
          </button>
        )}
        <button type="submit" className="btn btn-sm btn-primary btn-icon" disabled={busy || !text.trim()} aria-label={t('ask.send')}>
          {busy ? <span className="spinner" style={{ width: 12, height: 12 }} /> : <Icon name="send" size="sm" />}
        </button>
      </form>}
    </div>
  );
}
