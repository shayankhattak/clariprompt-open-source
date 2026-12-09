import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CALL_LANGUAGES, callLanguageName, isCallLanguage, isTranslateLanguage, MULTI_COVERS, TRANSLATE_LANGUAGES } from '../src/languages';
import { countWords, isQuestion, looksEnglish, wordsOf } from '../src/text';

test('the call language list covers the provider\'s live languages, with unique codes', () => {
  const codes = CALL_LANGUAGES.map((l) => l.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(CALL_LANGUAGES.length > 100, `${CALL_LANGUAGES.length} languages`);
  for (const code of ['ur', 'hi', 'pa', 'ps', 'fa', 'ar', 'bn', 'sd', 'zh', 'zh-HK', 'ja', 'ko', 'th', 'tr', 'pl', 'sw', 'es-419', 'en-IN']) assert.ok(isCallLanguage(code), code);
  assert.equal(isCallLanguage('xx'), false);
  assert.equal(isCallLanguage('<script>'), false);
});

test('translation and writing languages are the base languages, without regional duplicates', () => {
  assert.ok(isTranslateLanguage('Urdu'));
  assert.ok(isTranslateLanguage('Persian (Farsi)'));
  assert.ok(isTranslateLanguage('Chinese (Simplified)'));
  assert.equal(TRANSLATE_LANGUAGES.filter((l) => l === 'English').length, 1);
  assert.equal(TRANSLATE_LANGUAGES.includes(''), false);
  assert.equal(isTranslateLanguage('Klingon'), false);
});

test('language names for prompts; auto-detect and English have none', () => {
  assert.equal(callLanguageName('ur'), 'Urdu');
  assert.equal(callLanguageName('es-419'), 'Spanish');
  assert.equal(callLanguageName('en-GB'), 'English');
  assert.equal(callLanguageName('multi'), '');
  assert.equal(callLanguageName(undefined), '');
  assert.equal(MULTI_COVERS.size, 55);
});

test('words are found in every script, and any language\'s question mark counts', () => {
  assert.ok(countWords('你什么时候可以开始工作') >= 3, 'Chinese has no spaces but several words');
  assert.ok(countWords('いつから働けますか') >= 3, 'Japanese');
  assert.ok(countWords('คุณเริ่มงานได้เมื่อไหร่') >= 3, 'Thai');
  assert.deepEqual(wordsOf('آپ کب سے کام شروع کر سکتے ہیں؟'), ['آپ', 'کب', 'سے', 'کام', 'شروع', 'کر', 'سکتے', 'ہیں']);
  assert.deepEqual(wordsOf('¿Cuándo puedes empezar?'), ['cuándo', 'puedes', 'empezar']);
  assert.ok(isQuestion('你什么时候可以开始？'));
  assert.ok(isQuestion('آپ کب شروع کر سکتے ہیں؟'));
  assert.ok(isQuestion('Πότε μπορείς να ξεκινήσεις;'));
  assert.equal(isQuestion('First this; then that.'), false);
});

test('English detection', () => {
  assert.equal(looksEnglish('So what we did is we moved the payments service to Go and it is a lot faster for the team and for our users now'), true);
  assert.equal(looksEnglish('Lo que hicimos fue mover el servicio de pagos a Go y ahora es mucho más rápido para el equipo y para los usuarios'), false);
});

test('the advertised language count matches the list', () => {
  assert.equal(TRANSLATE_LANGUAGES.length, 97);
});
