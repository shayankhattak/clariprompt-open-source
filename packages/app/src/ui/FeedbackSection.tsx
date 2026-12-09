import { FeedbackForm } from './FeedbackForm';
import { useAccount } from './account';
import { t } from '../i18n';
import { useState } from 'react';
import { YourFeedback } from './YourFeedback';

export function FeedbackSection() {
  const { state } = useAccount();
  const [revision, setRevision] = useState(0);
  return <div className="stack"><div className="card"><p className="feedback-intro muted">{t('feedback.intro')}</p><FeedbackForm
    key={state.account?.id ?? 'signed-out'}
    platform={window.clariprompt.platform.kind}
    email={state.account?.email ?? ''}
    text={t}
    diagnostics={() => window.clariprompt.feedback.diagnostics()}
    submit={input => window.clariprompt.feedback.submit(input)}
    draftStore={window.clariprompt.feedback.draft}
    onSubmitted={() => setRevision(n => n + 1)}
    onSupport={() => void window.clariprompt.web.open('help')}
  /></div><YourFeedback revision={revision} /></div>;
}
