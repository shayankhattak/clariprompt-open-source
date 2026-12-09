import { useEffect, useState } from 'react';
import type { PublicServiceStatus } from '@clariprompt/shared/service-status';
import { t } from '../i18n';

export function ServiceStatusNotice() {
  const [state, setState] = useState<PublicServiceStatus | null>(null);
  useEffect(() => {
    let active = true, pending = false;
    const check = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try { const next = await window.clariprompt.serviceStatus.get(); if (active) setState(next); }
      catch { if (active) setState(null); }
      finally { pending = false; }
    };
    void check();
    const timer = setInterval(() => void check(), 60000);
    document.addEventListener('visibilitychange', check);
    return () => { active = false; clearInterval(timer); document.removeEventListener('visibilitychange', check); };
  }, []);
  if (!state || !state.services.some(s => ['degraded','outage','maintenance'].includes(s.state))) return null;
  return <div className="service-notice" role="status"><span>{t('status.disruption')}</span><button className="text-button" onClick={() => void window.clariprompt.web.open('status')}>{t('status.view')}</button></div>;
}
