import { WorkspaceArt } from './WorkspaceArt';
import { useEffect,useState } from 'react';
import { isWeb } from '../bridge';
import { useAccount } from './account';
import { cleanError } from '../liveState';
import { Alert, BrandName, Icon, Logo, type IconName } from './ui';
import {GoogleSignInButton,useGoogleSignIn} from './GoogleSignInButton';
import { SampleCall } from './SampleCall';
import { t, type MessageKey } from '../i18n';
import { tx } from '../i18n/rich';

/** How ClariPrompt works, in three steps; the sample call under them shows step 3 happening. */
const HOW: MessageKey[] = ['signin.how1', 'signin.how2', 'signin.how3'];
const LOCAL: Record<'desktop' | 'web', { icon: IconName; title: MessageKey; desc: MessageKey }> = {
  desktop: { icon: 'lock', title: 'signin.localDesktop.title', desc: 'signin.localDesktop.desc' },
  web: { icon: 'lock', title: 'signin.localWeb.title', desc: 'signin.localWeb.desc' },
};

/** Email one-time-code sign-in. */
export function SignIn() {
  const { set } = useAccount();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [resent, setResent] = useState(false);
  const [cooldown, setCooldown] = useState(0); // seconds until another code can be sent
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  const googleMethods=isWeb()?window.clariprompt.account.google:undefined;
  const google=useGoogleSignIn(googleMethods);
  const [googlePending,setGooglePending]=useState(false);
  useEffect(()=>{if(google.pendingEmail){setEmail(google.pendingEmail);setStep('code');setGooglePending(true);}},[google.pendingEmail]);

  async function sendCode(again = false) {
    if (busy||google.loading) return;
    setError('');
    google.clearError();
    setBusy(true);
    try {
      await window.clariprompt.account.requestCode(email);
      setStep('code');
      setResent(again);
      setCooldown(30);
    } catch (e) {
      setError(cleanError(e));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (busy || code.length !== 6) return;
    setError('');
    setBusy(true);
    try {
      const signedIn=googlePending&&googleMethods?await googleMethods.verify(code):await window.clariprompt.account.verify(email, code);
      if(googlePending)google.reset();
      set(signedIn);
    } catch (e) {
      setError(cleanError(e));
      setBusy(false);
      // A wrong code: clear it and put the cursor back, so the next try starts fresh.
      setCode('');
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.code-input')?.focus());
    }
  }

  return (
    <div className="auth" data-screen="signin" data-auth-step={step}>
      <aside className="auth-brand">
        <div className="row">
          <Logo />
          <BrandName />
        </div>
        <span className="badge brand early-badge">{t('signin.earlyAccess')}</span>
        <h1>{t('signin.headline')}</h1>
        <ol className="how-steps" aria-label={t('signin.howTitle')}>
          {HOW.map((k, i) => (
            <li key={k}><span className="ss-mark" aria-hidden="true">{i + 1}</span><span>{t(k)}</span></li>
          ))}
        </ol>
        <WorkspaceArt kind="auth" className="auth-art" />
        <SampleCall compact loop />
        <div className="feature-list">
          {[LOCAL[isWeb() ? 'web' : 'desktop']].map((f) => (
            <div key={f.title} className="feature">
              <span className="card-icon">
                <Icon name={f.icon} />
              </span>
              <span>
                <div className="feature-title">{t(f.title)}</div>
                <div className="feature-desc">{t(f.desc)}</div>
              </span>
            </div>
          ))}
        </div>
      </aside>

      <main className="auth-form">
        <div className="auth-box" aria-busy={busy}>
          <div className="auth-symbol"><Icon name={step === 'code' ? 'mail' : 'lock'} size="lg" /></div>
          {step === 'email' ? (
            <>
              <div>
                <h2>{t('signin.title')}</h2>
                <p className="muted" style={{ marginTop: 6 }}>{google.available ? t('signin.introGoogle') : t('signin.intro')}</p>
              </div>
              {google.available&&<><GoogleSignInButton disabled={busy||google.loading} onClick={()=>{try{googleMethods?.start();}catch(e){setError(cleanError(e));}}}/><div className="small muted" style={{textAlign:'center'}}>{t('signin.orEmail')}</div></>}
              <label className="field">
                <span className="field-label">{t('signin.email')}</span>
                <div className="input-icon">
                  <Icon name="mail" size="sm" />
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    spellCheck={false}
                    autoFocus
                    placeholder={t('signin.emailPlaceholder')}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !busy && e.currentTarget.reportValidity() && void sendCode()}
                  />
                </div>
              </label>
              <button className="btn btn-gradient btn-lg" disabled={busy || google.loading || !email.trim()} onClick={() => { const input = document.querySelector<HTMLInputElement>('input[type=email]'); if (input?.reportValidity()) void sendCode(); }}>
                {busy ? <span className="spinner" /> : <Icon name="arrowRight" />}
                {t('signin.continue')}
              </button>
            </>
          ) : (
            <>
              <div>
                <h2>{t('signin.checkEmail')}</h2>
                <p className="muted" style={{ marginTop: 6 }}>
                  {tx(googlePending ? 'signin.enterCodeGoogle' : 'signin.enterCode', { email: <strong className="text-2 auth-email">{email}</strong> })}
                </p>
              </div>
              <input
                className="code-input"
                inputMode="numeric"
                autoFocus
                maxLength={6}
                aria-label={t('signin.codeAria')} name="code" autoComplete="one-time-code"
                placeholder="••••••"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && code.length === 6 && void verify()}
              />
              <button className="btn btn-gradient btn-lg" disabled={busy || code.length !== 6} onClick={() => void verify()}>
                {busy ? <span className="spinner" /> : <Icon name="check" />}
                {t('signin.signIn')}
              </button>
              <div className="row small">
                <button type="button" className="text-button" disabled={busy} onClick={() => { setStep('email'); setCode(''); setError('');setGooglePending(false);google.reset(); }}>{t('signin.otherEmail')}</button>
                <span className="spacer" />
                {cooldown > 0 ? <span className="muted" role="status">{resent ? `${t('signin.resent')} ` : ''}{t('signin.resendIn', { s: cooldown })}</span> : <button type="button" className="text-button" disabled={busy} onClick={() => void sendCode(true)}>{t('signin.resend')}</button>}
              </div>
            </>
          )}
          {google.loading&&<p className="muted" role="status">{t('signin.googleLoading')}</p>}
          {(error||google.error) && <Alert>{error||google.error}</Alert>}
          <p className="auth-legal">
            {tx('signin.legal', {
              terms: <button type="button" className="text-button" onClick={() => window.clariprompt.web.open('terms')}>{t('common.terms')}</button>,
              privacy: <button type="button" className="text-button" onClick={() => window.clariprompt.web.open('privacy')}>{t('common.privacyPolicy')}</button>,
            })}
          </p>
          <p className="auth-legal">
            {tx('signin.earlyAccessNote', {
              privacy: <button type="button" className="text-button" onClick={() => window.clariprompt.web.open('privacy')}>{t('common.privacyPolicy')}</button>,
            })}
          </p>
        </div>
      </main>
    </div>
  );
}
