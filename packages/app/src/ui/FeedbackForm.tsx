import { useEffect, useId, useRef, useState } from 'react';
import type { Draft, DraftStore, FeedbackDetails, FeedbackInput, Screenshot } from '@clariprompt/shared/feedback';
import { en, type MessageKey } from '../i18n/en';
import { ScreenshotPicker } from './ScreenshotPicker';

type Props = {
  platform: FeedbackInput['platform'];
  email?: string;
  text?: (key: MessageKey) => string;
  diagnostics(): Promise<FeedbackDetails>;
  submit(input: FeedbackInput): Promise<{ id: string }>;
  draftStore?: DraftStore;
  onSubmitted?(): void;
  onSupport?: () => void;
};
export function FeedbackForm({ platform, email: initialEmail = '', text = key => en[key], diagnostics, submit, onSupport, draftStore, onSubmitted }: Props) {
  const id = useId();
  const [category, setCategory] = useState<FeedbackInput['category']>('problem');
  const [message, setMessage] = useState('');
  const [expected, setExpected] = useState('');
  const [email, setEmail] = useState(initialEmail);
  const [details, setDetails] = useState<FeedbackDetails>();
  const [screenshot, setScreenshot] = useState<Screenshot>();
  const [imageBusy, setImageBusy] = useState(false);
  const [loaded, setLoaded] = useState(!draftStore);
  const [draftNotice, setDraftNotice] = useState('');
  const [reference, setReference] = useState('');
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const receipt = useRef<{ fingerprint: string; id: string }>({ fingerprint: '', id: '' });
  const submitting = useRef(false);
  const detailsAttempt = useRef(0);
  function draft(): Draft {
    return { version: 1, category, message, expected, email, savedAt: Date.now(), ...(receipt.current.id ? { lastRequest: receipt.current } : {}) };
  }
  useEffect(() => {
    if (!draftStore) return;
    let active = true;
    void draftStore.get().then(saved => {
      if (!active) return;
      if (saved) {
        setCategory(saved.category); setMessage(saved.message); setExpected(saved.expected); setEmail(saved.email);
        if (saved.lastRequest) receipt.current = saved.lastRequest;
        setDraftNotice('feedback.draftRestored');
      }
      setLoaded(true);
    }, () => { if (active) { setLoaded(true); setDraftNotice('feedback.draftError'); } });
    return () => { active = false; };
  }, [draftStore]);
  useEffect(() => {
    if (!draftStore || !loaded || sent) return;
    let active = true;
    void draftStore.set(message || expected ? draft() : null).catch(() => { if (active) setDraftNotice('feedback.draftError'); });
    return () => { active = false; };
  }, [draftStore, loaded, sent, category, message, expected, email]);
  async function toggleDetails(include: boolean) {
    const attempt = ++detailsAttempt.current;
    setDetails(undefined); setError(''); setLoadingDetails(include);
    if (!include) return;
    try { const next = await diagnostics(); if (attempt === detailsAttempt.current) setDetails(next); }
    catch { if (attempt === detailsAttempt.current) setError(text('feedback.detailsError')); }
    finally { if (attempt === detailsAttempt.current) setLoadingDetails(false); }
  }
  if (sent) return <div className="feedback-success" role="status"><span className="feedback-success-mark" aria-hidden="true">✓</span><h2>{text('feedback.thanks')}</h2><p>{text('feedback.success')}</p><p>{text('feedback.reference')} <code>{reference}</code></p><button className="btn" onClick={() => { setSent(false); setMessage(''); setExpected(''); setDetails(undefined); setScreenshot(undefined); receipt.current = { fingerprint: '', id: '' }; }}>{text('feedback.another')}</button></div>;
  return <form className="feedback-form" onSubmit={async e => {
    e.preventDefault();
    if (submitting.current || loadingDetails || imageBusy || !loaded) return;
    if (message.trim().length < 10) { setError(text('feedback.tooShort')); return; }
    submitting.current = true; setBusy(true); setError('');
    const body = { category, platform, message: message.trim(), expected: category === 'problem' ? expected.trim() : '', email: email.trim(), ...(details ? { diagnostics: details } : {}), ...(screenshot ? { screenshot } : {}) };
    try {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(body)));
      const fingerprint = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
      if (receipt.current.fingerprint !== fingerprint) receipt.current = { fingerprint, id: crypto.randomUUID() };
      await draftStore?.set(draft()).catch(() => undefined);
      const result = await submit({ ...body, requestId: receipt.current.id });
      setReference(result.id); setSent(true); setDraftNotice('');
      await draftStore?.set(null).catch(() => undefined); onSubmitted?.();
    }
    catch { setError(text('feedback.sendError')); }
    finally { submitting.current = false; setBusy(false); }
  }}>
    {draftNotice && <p className="small muted" role="status">{text(draftNotice as MessageKey)}</p>}
    <fieldset disabled={busy || !loaded}>
      <legend>{text('feedback.type')}</legend>
      <div className="feedback-types">{(['problem', 'feature', 'general'] as const).map(value => <label key={value} className={`feedback-type${category === value ? ' selected' : ''}`}><input type="radio" name={id + '-type'} value={value} checked={category === value} onChange={() => setCategory(value)} /><span>{text(`feedback.${value}`)}</span></label>)}</div>
      <label className="feedback-field" htmlFor={id + '-message'}><span>{text(category === 'problem' ? 'feedback.happened' : category === 'feature' ? 'feedback.idea' : 'feedback.message')}</span><textarea id={id + '-message'} value={message} onChange={e => setMessage(e.target.value)} required minLength={10} maxLength={5000} rows={6} aria-describedby={id + '-message-hint'} /></label>
      <p className="small muted" id={id + '-message-hint'}>{text('feedback.messageHint')} <span className="feedback-count">{message.length}/5000</span></p>
      {category === 'problem' && <label className="feedback-field" htmlFor={id + '-expected'}><span>{text('feedback.expected')}</span><textarea id={id + '-expected'} value={expected} onChange={e => setExpected(e.target.value)} maxLength={2000} rows={3} /></label>}
      <label className="feedback-field" htmlFor={id + '-email'}><span>{text('feedback.email')}</span><input id={id + '-email'} type="email" autoComplete="email" maxLength={254} value={email} onChange={e => setEmail(e.target.value)} aria-describedby={id + '-email-hint'} /></label>
      <p className="small muted" id={id + '-email-hint'}>{text('feedback.emailHint')}</p>
      <ScreenshotPicker value={screenshot} onChange={setScreenshot} text={text} onBusy={setImageBusy} />
      <label className="feedback-diagnostics"><input type="checkbox" checked={!!details || loadingDetails} onChange={e => void toggleDetails(e.target.checked)} /><span>{text('feedback.includeDetails')}</span></label>
      {loadingDetails && <p role="status" className="small muted">{text('feedback.loadingDetails')}</p>}
      {details && <dl className="feedback-details"><div><dt>{text('feedback.version')}</dt><dd>{details.version}</dd></div><div><dt>{text('feedback.system')}</dt><dd>{details.system}</dd></div><div><dt>{text('feedback.screen')}</dt><dd>{text('settings.nav.feedback')}</dd></div></dl>}
      <p className="small muted">{text('feedback.privacy')}</p>
      {error && <p role="alert" className="feedback-error">{error}</p>}
      {draftStore && <p className="small muted">{text('feedback.draftHint')}</p>}
      <div className="feedback-actions"><button className="btn btn-primary" type="submit" disabled={loadingDetails || imageBusy}>{text(busy ? 'feedback.sending' : 'feedback.send')}</button><span className="small muted">{text('feedback.retention')}</span></div>
      {draftStore && <button type="button" className="text-button small" onClick={() => { setMessage(''); setExpected(''); setScreenshot(undefined); setDetails(undefined); setDraftNotice(''); receipt.current = { fingerprint: '', id: '' }; void draftStore.set(null).catch(() => setDraftNotice('feedback.draftError')); }}>{text('feedback.clearDraft')}</button>}
    </fieldset>
    <p className="feedback-support small">{text('feedback.support')} {onSupport ? <button type="button" className="text-button" onClick={onSupport}>{text('common.helpCenter')}</button> : <a href="mailto:support@clariprompt.com">support@clariprompt.com</a>}</p>
  </form>;
}
