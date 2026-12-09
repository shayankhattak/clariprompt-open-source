import assert from 'node:assert/strict';
import { test } from 'node:test';
import { supportsVersion } from '../src/version';
test('version gates compare numeric components and retain only the baseline legacy client', () => {
  assert.equal(supportsVersion('0.10.0', '0.2.0'), true);
  assert.equal(supportsVersion('0.1.0', '0.2.0'), false);
  assert.equal(supportsVersion('0.2.0', '0.2.0'), true);
  assert.equal(supportsVersion(undefined, '0.1.0'), true);
  assert.equal(supportsVersion(undefined, '0.2.0'), false);
  assert.equal(supportsVersion('garbage', '0.2.0'), false);
});

test('the desktop update check treats pre-releases and malformed versions safely', async () => {
  const { olderThan } = await import('../src/version');
  assert.equal(olderThan('0.1.9', '0.2.0'), true);
  assert.equal(olderThan('0.10.0', '0.2.0'), false);
  assert.equal(olderThan('0.2.0', '0.2.0'), false);
  assert.equal(olderThan('0.2.0-beta.1', '0.2.0'), true, 'a beta comes before its release');
  assert.equal(olderThan('0.2.1-beta.1', '0.2.0'), false);
  assert.equal(olderThan('garbage', '0.2.0'), true, 'never slips past the check');
  assert.equal(olderThan('v1.0.0', '0.9.0'), false);
});
