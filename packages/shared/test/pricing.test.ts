import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callMinutesFor, CREDIT_PRICING, formatUsd, isValidCreditAmount, priceCentsForCredits, creditsForDollars, subscriptionProduct, TYPICAL_FAST_HOUR_CREDITS } from '@clariprompt/shared/pricing';

test('custom amounts use 100 credits per dollar, minimum $10', () => {
  assert.equal(priceCentsForCredits(1_000), 1_000);
  assert.equal(priceCentsForCredits(1_001), 1_001);
  assert.equal(priceCentsForCredits(CREDIT_PRICING.maxCredits), 20_000);
});

test('prices round up to the cent, never down', () => {
  assert.equal(creditsForDollars('10.01'), 1001);
  assert.equal(creditsForDollars('10.001'), null);
  assert.equal(creditsForDollars('9.99'), null);
  assert.equal(creditsForDollars('200.01'), null);
  assert.equal(subscriptionProduct('power-annual')?.priceCents,49000);
});

test('amounts outside the range, or not whole numbers, are refused', () => {
  for (const bad of [0, 999, 20_001, 1000.5, -10, Number.NaN, '1000']) assert.equal(isValidCreditAmount(bad), false, String(bad));
  assert.throws(() => priceCentsForCredits(10), /between 1,000 and 20,000/);
});

test('formatting', () => {
  assert.equal(formatUsd(2502), '$25.02');
});

test('a balance shown as call time uses the typical Fast hour from the pricing page', () => {
  assert.equal(TYPICAL_FAST_HOUR_CREDITS, 257);
  assert.equal(callMinutesFor(TYPICAL_FAST_HOUR_CREDITS), 60);
  assert.equal(callMinutesFor(142), 33);
  assert.equal(callMinutesFor(4), 0);
  assert.equal(callMinutesFor(-5), 0);
});
