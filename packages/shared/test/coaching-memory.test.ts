import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coachingStats, coachingTipText } from '../src/coaching';
import { callMarkdown, exportFileName } from '../src/export';
import { buildMemory, normalizeCounterpart } from '../src/memory';
import type { CallDetail, CallSummary } from '../src/types';

const words = (n: number, w = 'word') => Array.from({ length: n }, () => w).join(' ');

const english = (n: number) => Array.from({ length: n }, (_, i) => ['we', 'built', 'the', 'new', 'system', 'and', 'it', 'is', 'fast'][i % 9]).join(' ');

test('coaching: talk share, turns, questions and fillers come from the transcript', () => {
  const s = coachingStats([
    { source: 'them', text: `Tell me about your last project. ${english(20)}`, at: 1 },
    { source: 'me', text: `Basically I led it, you know, ${english(40)}.`, at: 2 },
    { source: 'me', text: 'And actually it shipped early. Does that answer it?', at: 3 },
    { source: 'them', text: english(10), at: 4 },
  ])!;
  assert.ok(s);
  assert.equal(s.myTurns, 1); // consecutive lines from me are one turn
  assert.equal(s.myQuestions, 1);
  assert.deepEqual(s.fillers.map((f) => f.phrase).sort(), ['actually', 'basically', 'you know']);
  assert.ok(s.talkSharePct > 50 && s.talkSharePct < 70);
});

test('coaching: too little conversation gives no stats; long monologues and no questions give tips', () => {
  assert.equal(coachingStats([{ source: 'me', text: 'hello there', at: 1 }]), null);
  const lines = Array.from({ length: 8 }, (_, i) => ({ source: i % 2 ? ('them' as const) : ('me' as const), text: i === 0 ? words(260) : words(12), at: i }));
  const s = coachingStats(lines)!;
  assert.equal(s.longestTurnWords, 260);
  assert.deepEqual(s.tips.map((t) => t.id).sort(), ['longAnswer', 'noQuestions', 'talkedMost']);
  assert.match(coachingTipText(s.tips.find((t) => t.id === 'longAnswer')!), /longest answer ran about 260 words/);
});

const summary = (over: Partial<CallSummary> = {}): CallSummary => ({
  title: 'Discovery call', summary: 'Lena wants a new store by March.', keyPoints: ['Budget 5k'], decisions: ['Start with Basic'],
  myActions: ['Send quote by Friday'], othersActions: ['Share brand assets'], followUpEmail: 'Hi Lena,', brainFacts: [], ...over,
});

test('memory: newest calls first, commitments included, cut to size, empty without content', () => {
  const m = buildMemory([
    { startedAt: Date.UTC(2026, 9, 1), title: 'Old call', summary: summary({ summary: 'First chat.' }), notes: null },
    { startedAt: Date.UTC(2026, 10, 1), title: 'Recent call', summary: summary(), notes: null },
  ]);
  assert.ok(m.indexOf('Recent call') < m.indexOf('Old call'));
  assert.match(m, /I committed to: Send quote by Friday/);
  assert.match(m, /They committed to: Share brand assets/);
  assert.ok(buildMemory([{ startedAt: 1, title: 'x', summary: summary({ summary: words(2000) }), notes: null }], 300).length <= 300);
  assert.equal(buildMemory([{ startedAt: 1, title: 'Empty', summary: null, notes: null }]), '');
  assert.equal(normalizeCounterpart('  Lena   (GreenLeaf) '), normalizeCounterpart('lena (greenleaf)'));
});

test('export: one Markdown document with summary, tasks, stats and transcript', () => {
  const c: CallDetail = {
    id: '1', startedAt: Date.UTC(2026, 10, 20, 10), endedAt: Date.UTC(2026, 10, 20, 10, 30), title: 'Discovery call', context: 'New store',
    profileId: null, profileName: 'Sales', mode: 'sales', hasSummary: true, lineCount: 2, preview: '', counterpart: 'Lena at GreenLeaf',
    transcript: [
      { source: 'them', text: `What would it cost? ${words(20)}`, at: 1 },
      { source: 'me', text: `The basic package is 1,500 dollars. ${words(20)} Does that work?`, at: 2 },
    ],
    suggestions: [], notes: null, summary: summary(), file: null, profileExists: false,
  };
  const md = callMarkdown(c);
  assert.match(md, /^# Discovery call/);
  assert.match(md, /\*\*With:\*\* Lena at GreenLeaf/);
  assert.match(md, /- \[ \] Send quote by Friday/);
  assert.match(md, /## Speaking stats/);
  assert.match(md, /\*\*Them\*\* \(\d\d:\d\d:\d\d\): What would it cost\?/);
  assert.equal(exportFileName(c), '2026-11-20 Discovery call.md');
  assert.equal(exportFileName({ ...c, summary: null, title: 'a/b:c*?' }), '2026-11-20 abc.md');
});

test('coaching in other languages: words counted without spaces, any question mark, no English filler stat', () => {
  const zh = coachingStats([
    { source: 'them', text: '请介绍一下你最近做的项目，以及你在团队里负责什么工作。', at: 1 },
    { source: 'me', text: '我最近负责支付系统的重构，把结账速度提高了很多，团队一共有五个人。你们现在的系统用的是什么技术？', at: 2 },
  ])!;
  assert.ok(zh, 'Chinese text has enough words once segmented');
  assert.equal(zh.myQuestions, 1); // full-width question mark
  assert.equal(zh.fillersPer100, null);
  const ur = coachingStats([
    { source: 'them', text: 'آپ نے پچھلے سال کس پروجیکٹ پر کام کیا اور آپ کی ٹیم میں کتنے لوگ تھے اور کام کیسا رہا', at: 1 },
    { source: 'me', text: 'میں نے ادائیگی کے نظام پر کام کیا اور ہماری ٹیم میں پانچ لوگ تھے، کیا آپ کو مزید تفصیل چاہیے؟', at: 2 },
  ])!;
  assert.ok(ur);
  assert.equal(ur.myQuestions, 1); // Arabic-script question mark
  assert.equal(ur.fillersPer100, null);
});
