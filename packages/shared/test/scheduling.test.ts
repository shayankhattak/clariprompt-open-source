import assert from 'node:assert/strict';
import { test } from 'node:test';
import { availableSlots, bookingIcs, defaultBookingSettings, BookingSettingsSchema } from '../src/scheduling';
const settings = { ...defaultBookingSettings('test-host'), enabled: true, minNoticeHours: 1, days: [0, 1, 2, 3, 4, 5, 6] };
test('availability honors host timezone, notice, duration and buffer around booked times', () => {
  const s = { ...settings, timezone: 'Asia/Karachi' };
  const now = Date.parse('2026-11-27T00:00:00Z');
  const slots = availableSlots(s, '2026-11-28', [{ startsAt: Date.parse('2026-11-28T04:30:00Z'), endsAt: Date.parse('2026-11-28T05:00:00Z') }], now);
  assert(!slots.includes(Date.parse('2026-11-28T04:00:00Z'))); // 09:00 + duration + buffer overlaps
  assert(!slots.includes(Date.parse('2026-11-28T05:00:00Z'))); // buffer after previous booking
  assert(slots.includes(Date.parse('2026-11-28T05:15:00Z')));
  assert(slots.every(t => t >= Date.parse('2026-11-28T04:00:00Z') && t <= Date.parse('2026-11-28T11:30:00Z')));
  assert.deepEqual(availableSlots(s, '2027-12-01', [], now), []);
});
test('DST skips nonexistent times and preserves distinct repeated instants', () => {
  const s = { ...settings, timezone: 'America/New_York', startTime: '01:00', endTime: '04:00', buffer: 0, duration: 15 };
  const spring = availableSlots(s, '2027-03-14', [], Date.parse('2027-03-13T00:00:00Z'));
  assert(spring.length > 0);
  assert(spring.every(t => new Intl.DateTimeFormat('en', { timeZone: s.timezone, hour: 'numeric', hourCycle: 'h23' }).format(t) !== '02'));
  const autumn = availableSlots(s, '2026-11-01', [], Date.parse('2026-10-31T00:00:00Z'));
  assert(autumn.includes(Date.parse('2026-11-01T05:00:00Z')));
  assert(autumn.includes(Date.parse('2026-11-01T06:00:00Z')));
});
test('invalid timezone, unsafe meeting links and unavailable minute increments are refused', () => {
  assert(!BookingSettingsSchema.safeParse({ ...settings, timezone: 'not/a-zone' }).success);
  assert(!BookingSettingsSchema.safeParse({ ...settings, locationUrl: 'javascript:alert(1)' }).success);
  assert(!BookingSettingsSchema.safeParse({ ...settings, startTime: '09:05' }).success);
});
test('calendar exports escape user supplied content and retain the private management link', () => {
  const ics = bookingIcs({ id: 'test', title: 'Call\nEND:VEVENT', startsAt: 1800000000000, endsAt: 1800001800000, joinUrl: '', description: 'https://example.com/book/test#manage=secret' });
  assert(ics.includes('SUMMARY:Call\\nEND:VEVENT'));
  assert(ics.includes('#manage=secret'));
  assert.equal(ics.match(/^END:VEVENT/gm)?.length, 1);
});
