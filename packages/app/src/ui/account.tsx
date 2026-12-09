/** The signed-in account, shared by every screen. Refreshed on focus and after paid actions. */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AccountState } from '@clariprompt/shared/types';
import { canPurchase, isLocal } from '../bridge';
import { callMinutesFor, formatCredits } from '@clariprompt/shared/pricing';
import { t } from '../i18n';
import { Alert, Icon } from './ui';

interface AccountCtx {
  state: AccountState;
  loading: boolean;
  refresh: () => Promise<void>;
  set: (s: AccountState) => void;
}

const Ctx = createContext<AccountCtx>({
  state: { signedIn: false, account: null },
  loading: true,
  refresh: async () => {},
  set: () => {},
});

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AccountState>({ signedIn: false, account: null });
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setState(await window.clariprompt.account.state());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const off = window.clariprompt.account.onChanged(setState);
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => {
      off();
      window.removeEventListener('focus', onFocus);
    };
  }, [refresh]);

  return <Ctx.Provider value={{ state, loading, refresh, set: setState }}>{children}</Ctx.Provider>;
}

export const useAccount = () => useContext(Ctx);

/** Credits left in total (monthly + purchased), or null when unknown. */
export function creditsLeft(s: AccountState): number | null {
  if (isLocal()) return null;
  const c = s.account?.credits;
  return c ? Math.max(0, c.included + c.purchased) : null;
}

/** A balance as people read it: whole credits from 10 up (474, not 474.08), decimals only when they matter. */
export function shownCredits(credits: number): string {
  return credits >= 10 ? Math.floor(credits).toLocaleString('en-US') : formatCredits(credits);
}

/** "About 4 h 30 min of calls": what a balance covers in typical Fast calls. An estimate, as on the pricing page. */
export function callTimeEstimate(credits: number): string {
  const minutes = callMinutesFor(credits);
  const time = minutes < 60
    ? t('history.minutes', { m: minutes })
    : t('history.hours', { h: Math.floor(minutes / 60), m: Math.floor((minutes % 60) / 10) * 10 });
  return t('credits.estimate', { time });
}

/** Known to have nothing to spend: paid work can't start. Unknown balances (offline) are let through; the service decides. */
export function outOfCredits(s: AccountState): boolean {
  const left = creditsLeft(s);
  return left !== null && left <= 0;
}

/** Shown instead of starting paid work with an empty balance, so nothing (like the browser's share dialog) opens first. */
export function NeedCredits({ state }: { state: AccountState }) {
  const noPlan = !!state.account && !state.account.plan;
  return (
    <Alert kind="warn">
      {noPlan ? t('credits.needPlan') : t('credits.needTopup')}
      {canPurchase() && (
        <div style={{ marginTop: 8 }}>
          <button className="btn btn-sm btn-primary" onClick={() => window.clariprompt.web.open(noPlan ? 'plans' : 'topup')}>
            <Icon name={noPlan ? 'star' : 'plus'} size="sm" /> {noPlan ? t('sidebar.choosePlan') : t('sidebar.getCredits')}
          </button>
        </div>
      )}
    </Alert>
  );
}
