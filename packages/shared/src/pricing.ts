/** Public catalog and credit units, shared by checkout, marketing and both apps. */
export const PRICING_VERSION = 2;
export const PLANS = [
  { id: 'starter', name: 'Starter', price: 12, annualPrice: 120, creditsPerMonth: 1_200 },
  { id: 'professional', name: 'Professional', price: 25, annualPrice: 250, creditsPerMonth: 2_800 },
  { id: 'power', name: 'Power', price: 49, annualPrice: 490, creditsPerMonth: 6_000 },
] as const;
/**
 * Payment method required at checkout; the selected plan is charged automatically when the trial ends unless
 * cancelled. The credit balance is shared by calls and every AI feature at normal credit rates; access ends at
 * the earlier of the deadline or an empty balance. 500 credits = $1.00 of provider cost.
 */
export const TRIAL = { days: 7, credits: 500 } as const;
/**
 * Invite a friend: when an invited NEW account makes its first payment and that payment is still fully paid
 * `holdDays` later (the refund window), both accounts get `credits` top-up credits (they do not expire).
 * An invite code is accepted only within `claimDays` of signing up and before the first payment. A referrer
 * earns at most `monthlyCap` rewards per calendar month; more wait for a manual review.
 */
export const REFERRAL = { credits: 500, holdDays: 14, claimDays: 7, monthlyCap: 10 } as const;
/** Invite codes: 8 characters without look-alikes (no I, O, 0 or 1). */
export const REFERRAL_CODE = /^[A-HJ-NP-Z2-9]{8}$/;
export const CREDIT_PRICING = { minCredits: 1_000, maxCredits: 20_000, minCents: 1_000, maxCents: 20_000 } as const;
export function isValidCreditAmount(credits: unknown): credits is number {
  return Number.isSafeInteger(credits) && (credits as number) >= CREDIT_PRICING.minCredits && (credits as number) <= CREDIT_PRICING.maxCredits;
}
export function priceCentsForCredits(credits: number): number {
  if (!isValidCreditAmount(credits)) throw new Error('Choose between 1,000 and 20,000 credits ($10–$200).');
  return credits;
}
/** Parse decimal dollars without rounding a fractional cent into a valid purchase. */
export function creditsForDollars(value: string): number | null {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return isValidCreditAmount(cents) ? cents : null;
}
/**
 * A typical hour of calls in Fast mode (both sides transcribed, live answers, notes, the after-call summary).
 * The same estimate as the website's pricing page (TYPICAL_HOUR in apps/web/src/site.ts); keep them equal.
 */
export const TYPICAL_FAST_HOUR_CREDITS = 257;
/** Roughly how many minutes of typical Fast calls a credit balance covers. */
export const callMinutesFor = (credits: number) => Math.max(0, Math.floor((credits / TYPICAL_FAST_HOUR_CREDITS) * 60));
export const formatUsd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
export const formatCredits = (credits: number) => credits > 0 && credits < 0.01 ? '<0.01' : credits.toLocaleString('en-US', { maximumFractionDigits: 2 });
/**
 * Bitcoin launch offer: the first `slots` accounts to pay for a plan in Bitcoin get `percent` off every plan,
 * monthly and annual. A member keeps the price on later Bitcoin renewals. Top-up credits are not discounted.
 * Bitcoin plans are prepaid (no automatic renewal) and have no free trial.
 */
export const CRYPTO_PROMO = { percent: 40, slots: 100 } as const;
/** Bitcoin plans can be renewed from this many days before the current paid period ends. */
export const CRYPTO_RENEWAL_WINDOW_DAYS = 7;
export const promoPriceCents = (listCents: number) => Math.round(listCents * (100 - CRYPTO_PROMO.percent) / 100);
export function subscriptionProduct(id: string) {
  for (const plan of PLANS) for (const interval of ['monthly', 'annual'] as const) {
    if (id === `${plan.id}-${interval}`) return { ...plan, interval, priceCents: (interval === 'annual' ? plan.annualPrice : plan.price) * 100 };
  }
  return null;
}
