import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyUiLanguageSetting } from '../src/i18n/index';
import { withKeys } from '../src/ui/ui';

test('texts name the shortcut the user chose, and leave it out when it is turned off', () => {
  applyUiLanguageSetting('en');
  assert.equal(withKeys('ov.hide', 'Alt+Shift+F9'), 'Hide (Alt+Shift+F9)');
  assert.equal(withKeys('ov.hide', 'CommandOrControl+Shift+H'), 'Hide (Ctrl+Shift+H)');
  assert.equal(withKeys('ov.hide', ''), 'Hide', 'a mention in brackets is dropped');
  assert.equal(withKeys('calls.showOverlayDesc', ''), '', 'a sentence that needs it comes back empty');
  applyUiLanguageSetting('de');
  assert.equal(withKeys('ov.hide', ''), 'Ausblenden');
  applyUiLanguageSetting('');
});
