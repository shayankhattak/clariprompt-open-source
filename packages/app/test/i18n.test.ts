import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { resolveUiLanguage, UI_LANGUAGES } from '@clariprompt/shared/languages';
import { en } from '../src/i18n/en';
import { applyUiLanguageSetting, DICTIONARIES, t, tn, uiLanguage } from '../src/i18n/index';

const PLURAL = /_(zero|one|two|few|many|other)$/;
const keys = Object.keys(en);
const pluralBases = new Set(keys.filter((k) => k.endsWith('_other')).map((k) => k.replace(PLURAL, '')));
const singular = keys.filter((k) => !PLURAL.test(k));
const vars = (s: string) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

test('every screen language is complete: all texts, the right plural forms and the same {placeholders}', () => {
  for (const { code } of UI_LANGUAGES) {
    if (code === 'en' || code === 'en-GB') continue;
    const dict = DICTIONARIES[code] as Record<string, string>;
    const missing = singular.filter((k) => !dict[k]);
    for (const base of pluralBases) if (!dict[`${base}_other`]) missing.push(`${base}_other`);
    assert.deepEqual(missing, [], `${code} is missing texts`);
    const unknown = Object.keys(dict).filter((k) => !(k in en) && !(PLURAL.test(k) && pluralBases.has(k.replace(PLURAL, ''))));
    assert.deepEqual(unknown, [], `${code} has texts that don't exist in English`);
    for (const [k, v] of Object.entries(dict)) {
      const source = (en as Record<string, string>)[PLURAL.test(k) ? `${k.replace(PLURAL, '')}_other` : k];
      const want = vars(source);
      const got = vars(v);
      for (const name of got) assert.ok(want.has(name), `${code} ${k}: unknown placeholder {${name}}`);
      // Plural forms may leave out {count} ("one note"); everything else keeps every placeholder.
      for (const name of want) if (!(PLURAL.test(k) && name === 'count')) assert.ok(got.has(name), `${code} ${k}: missing {${name}}`);
    }
  }
});

test('British English only overrides texts that exist', () => {
  for (const k of Object.keys(DICTIONARIES['en-GB'])) assert.ok(k in en, k);
});

test('every text key used in the screens exists in English', () => {
  const dir = path.join(process.cwd(), 'src');
  const files = [
    ...readdirSync(path.join(dir, 'ui')).map((f) => path.join(dir, 'ui', f)),
    path.join(dir, 'bridge.ts'),
    path.join(process.cwd(), '../../apps/desktop/src/renderer/CameraOverlay.tsx'),
  ];
  const used = new Set<string>();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\b(?:t|tr|tx|tn)\(\s*'([a-zA-Z0-9_.]+)'/g)) used.add(m[1]);
  }
  const missing = [...used].filter((k) => !(k in en) && !pluralBases.has(k));
  assert.deepEqual(missing, []);
});

test('lookup, fallback, plurals and placeholders', () => {
  applyUiLanguageSetting('de');
  assert.equal(uiLanguage(), 'de');
  assert.equal(t('nav.history'), (DICTIONARIES.de as Record<string, string>)['nav.history']);
  applyUiLanguageSetting('en-GB');
  assert.equal(t('common.helpCenter'), 'Help centre');
  assert.equal(t('nav.history'), 'History'); // falls back to US English
  applyUiLanguageSetting('en');
  assert.equal(tn('history.lines', 1), '1 line');
  assert.equal(tn('history.lines', 3), '3 lines');
  assert.equal(t('ready.kbReady', { name: 'Sales' }), 'Sales is ready');
  applyUiLanguageSetting('ar');
  assert.ok(tn('history.lines', 2).length > 0);
  applyUiLanguageSetting('');
});

test('the screen language follows the computer when not chosen', () => {
  assert.equal(resolveUiLanguage('', ['de-AT', 'en']), 'de');
  assert.equal(resolveUiLanguage('', ['en-AU']), 'en-GB');
  assert.equal(resolveUiLanguage('', ['en-US']), 'en');
  assert.equal(resolveUiLanguage('', ['ar-AE']), 'ar');
  assert.equal(resolveUiLanguage('', ['iw-IL']), 'he');
  assert.equal(resolveUiLanguage('', ['nn-NO']), 'nb');
  assert.equal(resolveUiLanguage('', ['ja-JP', 'fr-CA']), 'fr');
  assert.equal(resolveUiLanguage('', ['ja-JP']), 'en');
  assert.equal(resolveUiLanguage('sv', ['de-DE']), 'sv');
  assert.equal(resolveUiLanguage('xx', ['de-DE']), 'de');
});

test('no translation was damaged by a wrong text encoding (letters turned into "?")', () => {
  for (const [code, dict] of Object.entries(DICTIONARIES)) {
    for (const [k, v] of Object.entries(dict as Record<string, string>)) {
      assert.ok(!/\?{2,}|\p{L}\?\p{L}|�/u.test(v), `${code} ${k} looks damaged: ${v}`);
    }
  }
});
