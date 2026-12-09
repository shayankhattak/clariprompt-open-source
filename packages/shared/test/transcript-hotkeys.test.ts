import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transcriptMarkdown } from '../src/transcript';
import { acceleratorKeys, DEFAULT_HOTKEYS, isAccelerator } from '../src/types';

test('shortcuts need a modifier and exactly one key', () => {
  for (const a of Object.values(DEFAULT_HOTKEYS)) assert.ok(isAccelerator(a), a);
  assert.ok(isAccelerator('Alt+Shift+F9'));
  assert.ok(isAccelerator('CommandOrControl+Alt+Up'));
  for (const bad of ['', 'L', 'Shift', 'CommandOrControl+Shift', 'Shift+Shift+L', 'Ctrl+Shift+LL', 'Hyper+L', 'CommandOrControl+Shift+L+K', 42]) {
    assert.equal(isAccelerator(bad), false, String(bad));
  }
  assert.deepEqual(acceleratorKeys('CommandOrControl+Shift+Space'), ['Ctrl', 'Shift', 'Space']);
  assert.deepEqual(acceleratorKeys(''), []);
});

test('the readable transcript uses the labels it is given, with speakers and suggestions in time order', () => {
  const md = transcriptMarkdown(
    {
      startedAt: Date.UTC(2026, 10, 20, 9, 0),
      profileName: 'Interviews',
      mode: 'interview',
      context: 'Acme final round',
      counterpart: 'Acme',
      transcript: [
        { source: 'them', text: 'Welcome.', at: 1, speaker: 0 },
        { source: 'them', text: 'Hi from me too.', at: 3, speaker: 1 },
        { source: 'me', text: 'Thanks for having me.', at: 4 },
      ],
      suggestions: [{ at: 2, text: 'SAY: Thank you.\nPOINTS: smile' }],
    },
    { locale: 'de-DE', heading: 'Transkript – {date}', profile: 'Profil', context: 'Kontext', with: 'Mit', suggested: 'Vorschlag', me: 'Ich', them: 'Gegenüber', speaker: 'Interviewer {n}', modes: { interview: 'Vorstellungsgespräche' } },
  );
  assert.match(md, /^# Transkript – /);
  assert.match(md, /Profil: Interviews \(Vorstellungsgespräche\)/);
  assert.match(md, /Kontext: Acme final round/);
  assert.match(md, /Mit: Acme/);
  const order = ['**Interviewer 1**', '*Vorschlag:* SAY: Thank you. · POINTS: smile', '**Interviewer 2**', '**Ich**'].map((s) => md.indexOf(s));
  assert.ok(order.every((i, n) => i > 0 && (n === 0 || i > order[n - 1])), md);
});

test('without labels the transcript is in English', () => {
  const md = transcriptMarkdown({ startedAt: 0, profileName: null, mode: null, context: '', transcript: [{ source: 'them', text: 'Hello.', at: 1 }], suggestions: [] });
  assert.match(md, /^# Transcript — /);
  assert.match(md, /\*\*Them\*\*/);
  assert.doesNotMatch(md, /Profile:/);
});
