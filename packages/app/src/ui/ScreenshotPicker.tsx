import { useEffect, useRef, useState } from 'react';
import { SCREENSHOT_MAX_BYTES, SCREENSHOT_MAX_EDGE, type Screenshot } from '@clariprompt/shared/feedback';
import type { MessageKey } from '../i18n/en';

export function ScreenshotPicker({ value, onChange, text, onBusy }: { value?: Screenshot; onChange(value?: Screenshot): void; text(key: MessageKey): string; onBusy(busy: boolean): void }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  return <div className="feedback-attachment"><label className="feedback-field"><span>{text('feedback.attach')}</span><input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async e => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setError(''); setBusy(true); onBusy(true);
    let bitmap: ImageBitmap | undefined;
    try {
      if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) throw Error('Unsupported image');
      bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 20000000) throw Error('Image too large');
      const scale = Math.min(1, SCREENSHOT_MAX_EDGE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d'); if (!context) throw Error('Image unavailable');
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let blob: Blob | null = null;
      for (const quality of [0.85,0.7,0.55,0.4,0.25]) {
        blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= SCREENSHOT_MAX_BYTES) break;
      }
      if (!blob || blob.size > SCREENSHOT_MAX_BYTES) throw Error('Image too large');
      const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(blob!); });
      if (active.current) onChange({ mime: 'image/jpeg', data });
    } catch { if (active.current) setError(text('feedback.imageError')); }
    finally { bitmap?.close(); if (active.current) { setBusy(false); onBusy(false); } }
  }} /></label><p className="small muted">{text('feedback.imageHint')}</p>
    {busy && <p role="status">{text('feedback.imagePreparing')}</p>}
    {error && <p className="feedback-error" role="alert">{error}</p>}
    {value && <div className="feedback-image-preview"><img src={'data:image/jpeg;base64,' + value.data} alt={text('feedback.imagePreview')} /><button type="button" className="btn" onClick={() => onChange(undefined)}>{text('feedback.imageRemove')}</button></div>}
  </div>;
}
