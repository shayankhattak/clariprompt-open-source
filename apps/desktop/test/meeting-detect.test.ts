import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENDED_AFTER_TICKS, meetingFromTitle, MeetingEndWatch } from '../src/main/meeting-titles';

test('offers to stop once, after the call window has been gone for two checks in a row', () => {
  const w = new MeetingEndWatch();
  assert.equal(w.tick(['Zoom']), null);
  assert.equal(w.tick(['Zoom']), null);
  assert.equal(w.tick([]), null, 'one missed check is not enough (titles change briefly)');
  assert.equal(w.tick([]), 'Zoom');
  assert.equal(ENDED_AFTER_TICKS, 2);
  assert.equal(w.tick([]), null, 'offered only once');
  assert.equal(w.tick([]), null);
});

test('a title flicker does not trigger the offer; a new call window starts the watch again', () => {
  const w = new MeetingEndWatch();
  w.tick(['Microsoft Teams']);
  assert.equal(w.tick([]), null);
  assert.equal(w.tick(['Microsoft Teams']), null); // back again
  assert.equal(w.tick([]), null);
  assert.equal(w.tick([]), 'Microsoft Teams');
  w.tick(['Google Meet']);
  w.tick([]);
  assert.equal(w.tick([]), 'Google Meet');
});

test('calls in apps it cannot recognise never produce an offer', () => {
  const w = new MeetingEndWatch();
  for (let i = 0; i < 10; i++) assert.equal(w.tick([]), null);
});

test('meeting windows are recognized from their titles', () => {
  assert.equal(meetingFromTitle('Zoom Meeting'), 'Zoom');
  assert.equal(meetingFromTitle('Meeting with Sara Khan | Microsoft Teams'), 'Microsoft Teams');
  assert.equal(meetingFromTitle('Call with Ali | Microsoft Teams'), 'Microsoft Teams');
  assert.equal(meetingFromTitle('Meet - abc-defg-hij - Google Chrome'), 'Google Meet');
  assert.equal(meetingFromTitle('Meet – xyz-abcd-efg and 2 more pages - Microsoft Edge'), 'Google Meet');
  assert.equal(meetingFromTitle('Webex Meeting'), 'Webex');
});

test('ordinary windows, chats and ClariPrompt itself are not meetings', () => {
  assert.equal(meetingFromTitle('Chat | General | Microsoft Teams'), null);
  assert.equal(meetingFromTitle('Zoom Workplace'), null);
  assert.equal(meetingFromTitle('Google Meet - Google Chrome'), null); // the lobby, not a call
  assert.equal(meetingFromTitle('Webex'), null);
  assert.equal(meetingFromTitle('ClariPrompt overlay'), null);
  assert.equal(meetingFromTitle('Meeting notes.docx - Word'), null);
});
