import { useEffect, useState } from 'react';
import type { FeedbackItem, Screenshot } from '@clariprompt/shared/feedback';
import { formatDate, t } from '../i18n';
import { Alert } from './ui';

export function YourFeedback({ revision }: { revision: number }) {
  const [items, setItems] = useState<FeedbackItem[]>([]), [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [images, setImages] = useState<Record<string, Screenshot>>({}), [imageBusy, setImageBusy] = useState('');
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true; setLoading(true); setError('');
    void window.clariprompt.feedback.list().then(result => { if (active) { setItems(result.items); setNext(result.next); setImages({}); } }, () => { if (active) setError(t('feedback.listError')); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision, refresh]);
  return <div className="card feedback-tracking"><div className="row wrap"><h3>{t('feedback.yours')}</h3><button className="btn btn-sm" disabled={loading} onClick={() => setRefresh(n => n + 1)}>{t('feedback.refresh')}</button></div>
    {error && <Alert>{error}</Alert>}
    {loading ? <p role="status">{t('common.loading')}</p> : items.length === 0 ? <p className="muted">{t('feedback.empty')}</p> : <ul className="feedback-history">{items.map(item => <li key={item.id}><div className="row wrap"><strong>{t(`feedback.${item.category}`)}</strong><span className={'feedback-status status-' + item.status}>{t(`feedback.status.${item.status}`)}</span></div><p className="small muted">{formatDate(Date.parse(item.createdAt))}</p><p className="feedback-history-message">{item.message}</p><p className="small muted">{t('feedback.reference')} <code>{item.id}</code></p>
      {item.hasScreenshot && !images[item.id] && <button className="btn btn-sm" disabled={!!imageBusy} onClick={async () => { setImageBusy(item.id); setError(''); try { const image = await window.clariprompt.feedback.screenshot(item.id); setImages(previous => ({ ...previous, [item.id]: image })); } catch { setError(t('feedback.listError')); } finally { setImageBusy(''); } }}>{t('feedback.viewImage')}</button>}
      {images[item.id] && <img className="feedback-history-image" src={'data:image/jpeg;base64,' + images[item.id].data} alt={t('feedback.imagePreview')} />}
    </li>)}</ul>}
    {next && <button className="btn" disabled={loading} onClick={async () => { setLoading(true); setError(''); try { const result = await window.clariprompt.feedback.list(next); setItems(previous => [...previous, ...result.items]); setNext(result.next); } catch { setError(t('feedback.listError')); } finally { setLoading(false); } }}>{t('feedback.older')}</button>}
  </div>;
}
