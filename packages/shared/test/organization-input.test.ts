import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertOrganizationFits, assertOrganizationUnchanged, organizationRequestBytes, ORGANIZE_MAX_REQUEST_BYTES } from '../src/organization-input';
const profile = { name: 'Résumé "測試"', mode: 'interview' as const, brain: 'Existing knowledge\n' };
const note = { kind: 'text' as const, title: 'CV', content: 'Some facts\n"quoted"' };
test('size accounting matches actual UTF-8 request bytes including escapes and Unicode', () => {
  for (const notes of [[], [note], [note, { ...note, content: '😀'.repeat(20) }]]) {
    const body = { requestId: '00000000-0000-4000-8000-000000000000', depth: 'thorough', profile, notes };
    assert.equal(organizationRequestBytes(profile, notes), Buffer.byteLength(JSON.stringify(body)));
  }
});
test('organization snapshots reject changed or removed sources while allowing new pending notes', () => {
  const snapshot = { profile: { ...profile, organizedAt: null }, notes: [{ ...note, id: 1 }] };
  assert.doesNotThrow(() => assertOrganizationUnchanged(snapshot, snapshot.profile, [...snapshot.notes, { ...note, id: 2 }]));
  assert.throws(() => assertOrganizationUnchanged(snapshot, snapshot.profile, [{ ...note, id: 1, content: 'Changed' }]), /edits were preserved/);
  assert.throws(() => assertOrganizationUnchanged(snapshot, snapshot.profile, []), /changed/);
  assert.throws(() => assertOrganizationUnchanged(snapshot, { ...snapshot.profile, mode: 'job' }, snapshot.notes), /changed/);
});
test('count and exact aggregate byte limits are inclusive', () => {
  assert.doesNotThrow(() => assertOrganizationFits(profile, Array(50).fill(note)));
  assert.throws(() => assertOrganizationFits(profile, Array(51).fill(note)), /50 pending notes/);
  const empty = { kind: 'pdf' as const, title: 'PDF', content: '' };
  const content = 'A'.repeat(ORGANIZE_MAX_REQUEST_BYTES - organizationRequestBytes(profile, [empty]));
  assert.doesNotThrow(() => assertOrganizationFits(profile, [{ ...empty, content }]));
  assert.throws(() => assertOrganizationFits(profile, [{ ...empty, content: content + 'A' }]), /30 MB/);
});
