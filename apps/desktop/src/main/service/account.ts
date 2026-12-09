/** Device-owned workspace: no hosted account or credits. */
import type { AccountState } from '@clariprompt/shared/types';
import { ServiceError } from '@clariprompt/app/engine/http-error';
import { localWorkspace } from '../local-workspace';
import { previewAccount, setPreviewAccount } from './session';
export { ServiceError };
export { sessionToken } from './session';
export async function requestCode(_email: string): Promise<void> { throw new ServiceError('This app uses a local workspace. No sign-in is required.'); }
export async function verifyCode(_email: string, _code: string): Promise<AccountState> { throw new ServiceError('This app uses a local workspace. No sign-in is required.'); }
export async function accountState(): Promise<AccountState> {
  const preview = previewAccount();
  if (preview) return { signedIn: true, account: preview };
  return { signedIn: true, account: { id: '00000000-0000-4000-8000-000000000002', email: 'Local workspace', plan: '', credits: { included: 0, includedTotal: 0, purchased: 0, resetsAt: null }, consentAck: localWorkspace.consent() } };
}
export async function acknowledgeConsent(version: number): Promise<AccountState> {
  const preview = previewAccount();
  if (preview) setPreviewAccount({ ...preview, consentAck: version }); else localWorkspace.acknowledge(version);
  return accountState();
}
export async function signOut(): Promise<void> { throw new ServiceError('No account is signed in. Manage local data in Settings → Data.'); }
export function enablePreviewAccount(): void { setPreviewAccount({ id: '00000000-0000-4000-8000-000000000001', email: 'you@example.com', plan: '', credits: { included: 0, includedTotal: 0, purchased: 0, resetsAt: null } }); }
