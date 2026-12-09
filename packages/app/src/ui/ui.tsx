/** ClariPrompt UI kit: icons, logo and small shared controls. */
import { t as tr, type MessageKey } from '../i18n';
import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { acceleratorKeys, DEFAULT_HOTKEYS, TIERS, type Hotkeys, type Tier } from '@clariprompt/shared/types';

import { ICON_PATHS } from './icons';
import { WorkspaceArt } from './WorkspaceArt';
export type { IconName } from './icons';
import type { IconName } from './icons';

export function Icon({ name, size, className = '' }: { name: IconName; size?: 'sm' | 'lg'; className?: string }) {
  return (
    <svg
      className={`icon ${size ?? ''} ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-icon={name}
    >
      {ICON_PATHS[name].filter(Boolean).map((d, i) => <path key={i} d={d} className={i ? 'icon-detail' : undefined} />)}
    </svg>
  );
}

/** ClariPrompt mark: a prompt bubble on the brand gradient. */
export function Logo({ className = 'brand-mark' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="cp-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b7bff" />
          <stop offset="0.55" stopColor="#5f8bff" />
          <stop offset="1" stopColor="#36d0bd" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#cp-g)" />
      <path d="M8.5 11.5a3.5 3.5 0 0 1 3.5-3.5h8a3.5 3.5 0 0 1 3.5 3.5v5a3.5 3.5 0 0 1-3.5 3.5h-4.5l-4.2 3.6V20A3 3 0 0 1 8.5 17z" fill="#fff" />
      <path d="M12.6 12.6h6.8 M12.6 15.6h4.2" stroke="#6a5cf0" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

export function BrandName() {
  return (
    <span className="brand-name">
      Clari<span>Prompt</span>
    </span>
  );
}

// ---------- Controls ----------
/** One tab stop per radio group, with native-radio arrow key behavior. */
function radioKeys(e: KeyboardEvent<HTMLDivElement>) {
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
  if (!keys.includes(e.key)) return;
  const radios = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'));
  const index = radios.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0 || !radios.length) return;
  e.preventDefault();
  const next = e.key === 'Home' ? 0 : e.key === 'End' ? radios.length - 1 : (index + (['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1) + radios.length) % radios.length;
  radios[next].focus();
  radios[next].click();
}
export function Switch({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <span className="switch">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </span>
  );
}

export function SwitchRow({
  title,
  desc,
  checked,
  onChange,
}: {
  title: ReactNode;
  desc?: ReactNode;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="switch-row">
      <span className="switch-text">
        <div className="switch-title">{title}</div>
        {desc && <div className="switch-desc">{desc}</div>}
      </span>
      <Switch checked={checked} onChange={onChange} />
    </label>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  size,
  label,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  size?: 'sm';
  label?: string;
}) {
  return (
    <div className={`seg ${size ?? ''}`} role="radiogroup" aria-label={label} onKeyDown={radioKeys}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={value === o.value}
          tabIndex={value === o.value ? 0 : -1}
          className={value === o.value ? 'on' : ''}
          title={o.title}
          onClick={() => value !== o.value && onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const TIER_ICON: Record<Tier, IconName> = { fast: 'zap', pro: 'gem' };

/** Fast / Pro choice. Cards for setup screens, a compact switch for toolbars. */
export function TierPicker({ value, onChange, compact = false }: { value: Tier; onChange: (t: Tier) => void; compact?: boolean }) {
  if (compact) {
    return (
      <Segmented
        size="sm"
        label={tr('tier.engine')}
        value={value}
        onChange={onChange}
        options={(Object.keys(TIERS) as Tier[]).map((t) => ({
          value: t,
          title: tr(`tier.${t}.hint`),
          label: (
            <>
              <Icon name={TIER_ICON[t]} size="sm" /> {tr(`tier.${t}.label`)}
            </>
          ),
        }))}
      />
    );
  }
  return (
    <div className="tiers" role="radiogroup" aria-label={tr('tier.engine')} onKeyDown={radioKeys}>
      {(Object.keys(TIERS) as Tier[]).map((t) => (
        <button key={t} role="radio" aria-checked={value === t} tabIndex={value === t ? 0 : -1} className={`tier ${t} ${value === t ? 'on' : ''}`} onClick={() => onChange(t)}>
          <span className="tier-icon">
            <Icon name={TIER_ICON[t]} />
          </span>
          <span>
            <span className="tier-name">
              {tr(`tier.${t}.label`)}
              {t === 'fast' && <span className="badge">{tr('common.default')}</span>}
            </span>
            <span className="tier-hint">{tr(`tier.${t}.hint`)}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'warn' | 'info' | 'success'; children: ReactNode }) {
  const icon: IconName = kind === 'success' ? 'checkCircle' : kind === 'info' ? 'sparkle' : 'alert';
  return (
    <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
      <Icon name={icon} size="sm" />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <WorkspaceArt kind={icon === 'history' || icon === 'file' ? 'history' : icon === 'user' ? 'profiles' : 'practice'} />
      <h3>{title}</h3>
      {children}
    </div>
  );
}

export function PageHead({ title, sub, children, icon }: { title: string; sub?: ReactNode; children?: ReactNode; icon?: IconName }) {
  return (
    <div className="page-head">
      {icon && <span className="page-symbol"><Icon name={icon} size="lg" /></span>}
      <div>
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <span className="spacer" />
      {children}
    </div>
  );
}

// ---------- Helpers ----------
/** Per-device conveniences in localStorage. Storage may be unavailable; never required. */
export const prefs = {
  get(k: string): string {
    try {
      return localStorage.getItem(k) ?? '';
    } catch {
      return '';
    }
  },
  /** True once a value was saved, even an empty one (an explicit choice). */
  has(k: string): boolean {
    try {
      return localStorage.getItem(k) !== null;
    } catch {
      return false;
    }
  },
  set(k: string, v: string): void {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* ignore */
    }
  },
  json<T>(k: string): Partial<T> {
    try {
      return JSON.parse(prefs.get(k) || '{}') as Partial<T>;
    } catch {
      return {};
    }
  },
};

// ---------- First-run setup steps (per device) ----------
export type SetupStep = 'audio' | 'dismissed' | 'sample';
const setupListeners = new Set<() => void>();
const subscribeSetup = (fn: () => void) => {
  setupListeners.add(fn);
  return () => void setupListeners.delete(fn);
};
export function markSetup(step: SetupStep): void {
  prefs.set(`setup.${step}`, '1');
  setupListeners.forEach((fn) => fn());
}
export function useSetupStep(step: SetupStep): boolean {
  return useSyncExternalStore(subscribeSetup, () => prefs.get(`setup.${step}`) === '1');
}

// ---------- Unsaved changes ----------
/** Screens with unsaved edits register here; navigation asks before leaving them. */
const unsaved = new Set<symbol>();
export function useUnsavedChanges(dirty: boolean): void {
  useEffect(() => {
    if (!dirty) return;
    const id = Symbol('unsaved');
    unsaved.add(id);
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => { unsaved.delete(id); window.removeEventListener('beforeunload', beforeUnload); };
  }, [dirty]);
}
/**
 * True when it is fine to leave: nothing is unsaved, or the user agreed to drop it.
 * Agreeing forgets the edits, so a navigation that checks twice asks only once.
 */
export function confirmLeave(): boolean {
  if (unsaved.size === 0) return true;
  if (!window.confirm(tr('common.unsavedLeave'))) return false;
  unsaved.clear();
  return true;
}

// ---------- Confirmations ----------
/** An in-app confirmation (styled like the rest of ClariPrompt, Escape cancels, Cancel is focused first). */
interface ConfirmRequest { message: string; confirmLabel?: string; danger?: boolean; resolve: (ok: boolean) => void }
let pendingConfirm: ConfirmRequest | null = null;
const confirmListeners = new Set<() => void>();
const notifyConfirm = () => confirmListeners.forEach((fn) => fn());

export function askConfirm(message: string, o: { confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => {
    pendingConfirm?.resolve(false); // a newer question replaces an unanswered one
    pendingConfirm = { message, ...o, resolve };
    notifyConfirm();
  });
}

/** Rendered once per window; shows whatever askConfirm() is waiting on. */
export function ConfirmHost() {
  const req = useSyncExternalStore(
    (fn) => { confirmListeners.add(fn); return () => confirmListeners.delete(fn); },
    () => pendingConfirm,
    () => null,
  );
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (req && !d.open) d.showModal();
    if (!req && d.open) d.close();
  }, [req]);
  const done = (ok: boolean) => {
    const r = pendingConfirm;
    pendingConfirm = null;
    notifyConfirm();
    r?.resolve(ok);
  };
  return (
    <dialog ref={ref} className="confirm-dialog" aria-labelledby="confirm-message" onCancel={(e) => { e.preventDefault(); done(false); }}>
      {req && (
        <>
          <p id="confirm-message">{req.message}</p>
          <div className="row" style={{ gap: 8, marginTop: 18 }}>
            <span className="spacer" />
            <button type="button" className="btn btn-ghost" autoFocus onClick={() => done(false)}>{tr('common.cancel')}</button>
            <button type="button" className={`btn ${req.danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => done(true)}>{req.confirmLabel ?? tr('common.continue')}</button>
          </div>
        </>
      )}
    </dialog>
  );
}

export const levelPct =(rms: number) => (rms > 0 ? Math.max(0, Math.min(100, ((20 * Math.log10(rms) + 60) / 60) * 100)) : 0);

export const initials = (email: string) => (email.trim()[0] ?? '?').toUpperCase();

/** A shortcut ("CommandOrControl+Shift+L") as keycaps; nothing when it is turned off. */
export function Keys({ accelerator }: { accelerator: string }) {
  return <>{acceleratorKeys(accelerator).map((k, i) => <span key={i}>{i > 0 && ' '}<span className="kbd" dir="ltr">{k}</span></span>)}</>;
}

// ---------- The user's global shortcuts ----------

let hotkeys: Hotkeys = DEFAULT_HOTKEYS;
let hotkeysLoaded = false;
const hotkeyListeners = new Set<() => void>();
function loadHotkeys(): void {
  void window.clariprompt.settings.get().then((s) => {
    hotkeys = s.hotkeys ?? DEFAULT_HOTKEYS;
    hotkeyListeners.forEach((fn) => fn());
  }).catch(() => undefined);
}

/** The shortcuts chosen in Settings (read once per window, again whenever a call starts or stops). */
export function useHotkeys(): Hotkeys {
  return useSyncExternalStore(
    (fn) => {
      hotkeyListeners.add(fn);
      if (!hotkeysLoaded) {
        hotkeysLoaded = true;
        loadHotkeys();
        window.clariprompt.live.onState(loadHotkeys);
      }
      return () => hotkeyListeners.delete(fn);
    },
    () => hotkeys,
    () => hotkeys,
  );
}

/** Settings changed them in this window: show the new ones everywhere here. */
export function setHotkeysShown(next: Hotkeys): void {
  hotkeys = next;
  hotkeyListeners.forEach((fn) => fn());
}

/**
 * A text that names a shortcut ("Hide ({keys})"). With the shortcut turned off, a mention in brackets is
 * dropped ("Hide"); a sentence that can't do without it comes back empty, so the caller can show another.
 */
export function withKeys(key: MessageKey, accelerator: string): string {
  if (accelerator) return tr(key, { keys: acceleratorKeys(accelerator).join('+') });
  const text = tr(key, { keys: '⁣' }); // an invisible marker no text contains
  return /\(\s*⁣\s*\)/.test(text) ? text.replace(/\s*\(\s*⁣\s*\)/, '') : '';
}
