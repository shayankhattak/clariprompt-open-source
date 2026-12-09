import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acquisitionFromUrl, storeCampaignUrl } from '../src/acquisition';

test('acquisition retains finite dimensions and strips private query values and unknown paths', () => {
  assert.deepEqual(acquisitionFromUrl('https://clariprompt.com/pricing?utm_source=google&utm_medium=cpc&email=private@example.com&gclid=secret', ''), { landing: '/pricing', channel: 'paid', source: 'google' });
  assert.deepEqual(acquisitionFromUrl('https://clariprompt.com/private-client-name?code=secret', 'https://unknown.example/private-person'), { landing: '/other', channel: 'referral', source: 'other' });
  assert.deepEqual(acquisitionFromUrl('https://clariprompt.com/demo', 'https://www.google.co.uk/search?q=private'), { landing: '/demo', channel: 'organic', source: 'google' });
  assert.deepEqual(acquisitionFromUrl('https://clariprompt.com/demo', 'https://google.com.evil.example/search'), { landing: '/demo', channel: 'referral', source: 'other' });
  assert.deepEqual(acquisitionFromUrl('https://clariprompt.com/app', 'https://clariprompt.com/account?code=secret'), { landing: '/app', channel: 'direct', source: 'direct' });
});

test('Store attribution shares finite cohorts, strips campaign IDs on opt out and leaves other destinations alone', () => {
  const base = 'https://apps.microsoft.com/detail/9MTT671BZ9L3';
  const visit = acquisitionFromUrl('https://clariprompt.com/?utm_source=google&utm_medium=cpc&email=private@example.com', '');
  assert.equal(storeCampaignUrl(base, visit), base + '?cid=cp-paid-google');
  assert.equal(storeCampaignUrl(base + '?cid=private&hl=en-US', null), base + '?hl=en-US');
  assert.equal(storeCampaignUrl(base, {channel: 'paid', source: 'private@example.com'} as never), base);
  const foreign = 'https://apps.microsoft.com.evil.example/detail/9MTT671BZ9L3';
  assert.equal(storeCampaignUrl(foreign, visit), foreign);
});
