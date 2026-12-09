/**
 * Transcribing a call needs the other participants' agreement. Before an account's first call, its user confirms
 * they will tell everyone and get that agreement; the service records the confirmation with its version and time.
 * Raise CONSENT_VERSION whenever the meaning of the confirmation (`live.consentAck`) changes, so everyone confirms again.
 */
export const CONSENT_VERSION = 1;

/** True when this account still has to confirm the current wording before listening. */
export function needsConsent(acknowledged: number | undefined): boolean {
  return (acknowledged ?? 0) < CONSENT_VERSION;
}
