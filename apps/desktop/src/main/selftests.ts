/**
 * Headless self-tests (`npm run selftest:*`). info and history are free and local; the others go through
 * the ClariPrompt service, need a signed-in account and spend its credits. They clean up after themselves.
 */
import { app } from 'electron';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isMode, MODES } from '@clariprompt/shared/modes';
import { organizeBrain } from './brain/organizer';
import { deleteCall, getCall, listCalls, saveCall, setCallSummary } from './calls';
import { getDb, closeDb } from './db';
import { dataDir, iconPath } from './paths';
import { isTier, type Tier } from '@clariprompt/shared/types';
import { NotesTaker } from '@clariprompt/app/engine/notes';
import { Suggester, type TranscriptLine } from '@clariprompt/app/engine/suggester';
import { summarizeCall, summaryMarkdown } from '@clariprompt/app/engine/summary';
import { addTextNote, createProfile, deleteProfile, getProfile, updateProfile } from './profiles';
import { accountState, requestCode, signOut, verifyCode } from './service/account';
import { getSettings } from './settings';
import { generateQuestions, practiceFeedback } from '@clariprompt/app/engine/practice';
import { parseFeedback } from '@clariprompt/shared/practice';
import { listProfiles } from './profiles';

/**
 * Runs the self-test named on the command line, if any, and says how it went (null: none was asked for).
 * `--result-file=PATH` also writes the outcome as JSON, for runs whose output cannot be read (an installed build).
 */
export async function runHeadlessSelftest(argv: string[]): Promise<'passed' | 'failed' | null> {
  const tests: Record<string, () => Promise<void>> = {
    '--selftest-brain': brainSelftest,
    '--selftest-suggest': suggestSelftest,
    '--selftest-summary': summarySelftest,
    '--selftest-info': infoSelftest,
    '--selftest-history': historySelftest,
    '--selftest-practice': () => practiceSelftest(argv),
    '--selftest-review': reviewSelftest,
  };
  const commands: Record<string, () => Promise<void>> = {
    '--import': () => importNote(argv),
    '--sign-in': () => devSignIn(argv),
    '--sign-out': async () => {
      await signOut();
      console.log('[account] signed out');
    },
    '--practice': () => practice(argv),
  };
  const name = [...Object.keys(commands), ...Object.keys(tests)].find((t) => argv.includes(t));
  if (!name) return null;
  let error: string | null = null;
  try {
    await (commands[name] ?? tests[name])();
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
    console.error('[selftest] FAILED:', error);
  }
  writeResult(argv, { name, ok: error === null, error, packaged: app.isPackaged, version: app.getVersion(), electron: process.versions.electron });
  return error === null ? 'passed' : 'failed';
}

export function writeResult(argv: string[], result: Record<string, unknown>): void {
  const file = argv.find((a) => a.startsWith('--result-file='))?.slice('--result-file='.length);
  if (file) writeFileSync(file, JSON.stringify(result, null, 2));
}

const DEFAULT_PRACTICE = [
  'Tell me about yourself.',
  'How would you design a RAG system that only returns documents the current user is allowed to see?',
  'What is idempotency, and how would you handle duplicate webhook deliveries?',
  'Tell me about a time you had to measure and improve the accuracy of an AI system.',
  'How do you evaluate an LLM feature before you ship it to production?',
  'Can you explain the transactional outbox pattern and when you would use it?',
  'What is the difference between server components and client components in Next.js?',
  'What would you say is your biggest weakness?',
  'Why are you looking to leave your current role?',
];

/**
 * Practice interview against a real profile: asks questions in order and prints each suggestion.
 *   --practice --profile=ID [--tier=fast|pro] [--context="…"] [--questions=PATH (one per line)]
 */
async function practice(argv: string[]): Promise<void> {
  const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const profile = getProfile(arg('profile') ?? '');
  const t = arg('tier');
  const tier: Tier = isTier(t) ? t : 'pro';
  const style = arg('style') === 'professional' ? 'professional' : arg('style') === 'simple' ? 'simple' : getSettings().answerStyle;
  const voice = argv.includes('--no-voice') ? '' : getSettings().voiceProfile;
  const qFile = arg('questions');
  const questions = qFile ? readFileSync(qFile, 'utf8').split('\n').map((q) => q.trim()).filter(Boolean) : DEFAULT_PRACTICE;

  const lines: TranscriptLine[] = [];
  let pending: (() => void) | undefined;
  const st = getSettings();
  const sg = new Suggester({
    tier,
    profile,
    context: arg('context') ?? '',
    webSearch: st.webSearch,
    answerStyle: style,
    voiceProfile: voice,
    sessionRef: 'selftest',
    getTranscript: () => lines,
    emit: (s) => {
      if (!s.done) return;
      const q = lines.at(-1)?.text ?? '';
      console.log(`\n### Q${s.id}: ${q}`);
      console.log(
        `(${tier}, first word ${s.firstTokenMs ?? '-'} ms${s.searched ? ', web searched' : ''}${s.error ? `, ERROR ${s.error}` : ''})`,
      );
      console.log(s.text);
      pending?.();
    },
  });
  try {
    await sg.warm();
    for (const q of questions) {
      lines.push({ source: 'them', text: q, at: Date.now() });
      await new Promise<void>((resolve) => {
        pending = resolve;
        sg.suggestNow();
      });
      lines.push({ source: 'me', text: '(answered)', at: Date.now() });
    }
  } finally {
    sg.stop();
  }
}

/**
 * Headless sign-in for development and end-to-end tests (e.g. against a local API with CLARIPROMPT_API set):
 *   --sign-in --email=a@b.c              sends a code (the local API prints it)
 *   --sign-in --email=a@b.c --code=123456
 */
async function devSignIn(argv: string[]): Promise<void> {
  const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const email = arg('email');
  if (!email) throw new Error('--email=… is required');
  const code = arg('code');
  if (!code) {
    await requestCode(email);
    console.log(`[account] code sent to ${email}; run again with --code=`);
    return;
  }
  const st = await verifyCode(email, code);
  console.log(`[account] signed in as ${st.account?.email}; credits ${JSON.stringify(st.account?.credits)}`);
}

/**
 * Add a text file as a note to a profile (creating the profile if needed), optionally organize it.
 *   --import --file=PATH (--profile=ID | --mode=interview --name="Interviews") [--organize]
 */
async function importNote(argv: string[]): Promise<void> {
  const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const file = arg('file');
  if (!file || !existsSync(file)) throw new Error('--file=PATH is required and must exist');
  let profileId = arg('profile');
  if (!profileId) {
    const mode = arg('mode') ?? 'custom';
    if (!isMode(mode)) throw new Error(`Unknown mode "${mode}"`);
    profileId = createProfile(mode, arg('name') ?? MODES[mode].label).id;
    console.log(`[import] created profile ${profileId}`);
  }
  addTextNote(profileId, readFileSync(file, 'utf8'));
  console.log(`[import] added ${file} to profile ${profileId}`);
  if (argv.includes('--organize')) {
    const t0 = Date.now();
    const p = await organizeBrain(profileId);
    console.log(`[import] organized in ${((Date.now() - t0) / 1000).toFixed(1)}s\n\n${p.brain}`);
    console.log(`\n[import] conflicts: ${JSON.stringify(p.conflicts)}\n[import] gaps: ${JSON.stringify(p.gaps)}`);
  }
}

/** Where am I running from, where is the data, what's in it. No API calls. */
async function infoSelftest(): Promise<void> {
  const db = getDb();
  const count = (t: string) => Number((db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n);
  console.log(
    '[selftest-info]',
    JSON.stringify(
      {
        packaged: app.isPackaged,
        exe: process.execPath,
        appPath: app.getAppPath(),
        dataDir: dataDir(),
        icon: existsSync(iconPath()),
        profiles: count('profiles'),
        notes: count('notes'),
        calls: count('calls'),
        account: await accountState().then((a) => (a.signedIn ? `signed in${a.offline ? ' (offline)' : ''}` : 'signed out')),
        electron: process.versions.electron,
      },
      null,
      2,
    ),
  );
}

/** Call history: save → search → open → add summary → delete. No API calls. */
async function historySelftest(): Promise<void> {
  const now = Date.now();
  const id = saveCall({
    startedAt: now - 15 * 60_000,
    endedAt: now,
    profileId: null,
    profileName: 'Selftest',
    mode: 'sales',
    context: 'Selftest call with GreenLeaf Tea',
    transcript: [
      { source: 'them', text: 'We need a new Shopify store before the spring launch.', at: now - 14 * 60_000 },
      { source: 'me', text: 'Great, the Pro package fits that timeline.', at: now - 13 * 60_000 },
    ],
    suggestions: [{ at: now - 13.5 * 60_000, text: 'SAY: The Pro package fits.' }],
    notes: null,
    file: null,
  });
  const check = (label: string, ok: boolean) => {
    console.log(`[selftest-history] ${ok ? 'PASS' : 'FAIL'} ${label}`);
    if (!ok) throw new Error(label);
  };
  try {
    closeDb();
    check('checkpoint survives database close and reopen', getCall(id).transcript.length === 2);
    check('appears in list', listCalls().some((c) => c.id === id));
    check('search by transcript word ("spring launch")', listCalls('SPRING launch').some((c) => c.id === id));
    check('search with no match excludes it', !listCalls('zzz-no-such-text').some((c) => c.id === id));
    check('search treats % literally', !listCalls('%').some((c) => c.id === id));
    const d = getCall(id);
    check('detail has transcript + suggestion', d.transcript.length === 2 && d.suggestions.length === 1 && d.summary === null);
    setCallSummary(id, {
      title: 'GreenLeaf Tea: Shopify store',
      summary: 'Discussed a new store.',
      keyPoints: ['Spring launch deadline'],
      decisions: [],
      myActions: ['Send Pro package proposal'],
      othersActions: [],
      followUpEmail: '',
      brainFacts: [],
    });
    const d2 = getCall(id);
    check('summary saved and title updated', d2.summary?.title === 'GreenLeaf Tea: Shopify store' && d2.title === d2.summary.title);
    check('search finds summary text ("proposal")', listCalls('proposal').some((c) => c.id === id));
  } finally {
    deleteCall(id);
    check('deleted', !listCalls().some((c) => c.id === id));
  }
}

/** Brain organizer: temp profile → organize → print → delete. */
async function brainSelftest(): Promise<void> {
  const p = createProfile('sales', 'Selftest (temporary)');
  try {
    addTextNote(p.id, 'I build Shopify stores for small brands. basic package is $1500, 5 pages, takes 3 weeks.');
    addTextNote(p.id, 'Pro package $3500 includes custom theme + 10 pages. Actually basic is $1800 now. clients often say its too expensive.');
    const t0 = Date.now();
    const out = await organizeBrain(p.id);
    console.log(`[selftest-brain] organized in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    console.log(out.brain);
    console.log('[selftest-brain] conflicts:', JSON.stringify(out.conflicts));
    console.log('[selftest-brain] gaps:', JSON.stringify(out.gaps));
  } finally {
    deleteProfile(p.id);
  }
}

/** Live suggestions: temp interview profile + fake transcript → 3 streamed suggestions, with a mid-call model switch. */
async function suggestSelftest(): Promise<void> {
  const p = createProfile('interview', 'Selftest (temporary)');
  updateProfile(p.id, {
    brain: `## Target role & company
- Senior Backend Engineer at Stripe (payments).
## Experience
- Backend Engineer at ShopWave, 2021–2025: led migration of the checkout service to Go; cut p95 latency from 900 ms to 180 ms.
- Built a fraud-scoring pipeline that reduced chargebacks by 32% in 6 months.
## Prepared answers
- Why leaving: I want to work on payments infrastructure at larger scale.
- Notice period: 1 month.`,
  });
  const questions = [
    'Thanks for joining. So, tell me about a time you improved the performance of a system.', // from knowledge base
    'And what salary are you expecting?', // not in knowledge base → honest deflection
    'What do you know about the products Stripe has launched recently?', // public fact → web search
  ];
  const lines: TranscriptLine[] = [];
  const st = getSettings();
  let pending: (() => void) | undefined;
  const sg = new Suggester({
    tier: st.tier,
    profile: getProfile(p.id),
    context: 'Stripe, Senior Backend Engineer, first round',
    webSearch: st.webSearch,
    answerStyle: st.answerStyle,
    voiceProfile: st.voiceProfile,
    sessionRef: 'selftest',
    getTranscript: () => lines,
    emit: (s) => {
      if (!s.done) return;
      console.log(
        `\n[selftest-suggest] #${s.id} first word ${s.firstTokenMs ?? '-'} ms` +
          (s.searched ? ', WEB SEARCHED' : '') +
          (s.error ? `, ERROR: ${s.error}` : ''),
      );
      console.log(s.text);
      pending?.();
    },
  });
  try {
    const tw = Date.now();
    await sg.warm();
    console.log(`[selftest-suggest] tier ${st.tier}, cache warmed in ${Date.now() - tw} ms`);
    for (const [i, q] of questions.entries()) {
      if (i === 1) {
        // Mid-call switch test (Fast ↔ Pro), like pressing the tier toggle during a call.
        const other: Tier = st.tier === 'fast' ? 'pro' : 'fast';
        console.log(`[selftest-suggest] switching mid-call to ${other}`);
        sg.setTier(other);
      }
      lines.push({ source: 'them', text: q, at: Date.now() });
      await new Promise<void>((resolve) => {
        pending = resolve;
        sg.suggestNow();
      });
      lines.push({ source: 'me', text: '(I answered using the suggestion.)', at: Date.now() });
    }
  } finally {
    sg.stop();
    deleteProfile(p.id);
  }
}

/** Live notes + after-call summary on a fake job meeting. */
async function summarySelftest(): Promise<void> {
  const p = createProfile('job', 'Selftest (temporary)');
  updateProfile(p.id, {
    brain: '## Role\n- Backend developer at Acme. My manager is Sara.\n## Projects\n- I own the payments API; v2 launch is 15 Dec.',
  });
  const script: [TranscriptLine['source'], string][] = [
    ['them', "Morning. Let's go through the payments API status. Where are we with v2?"],
    ['me', "We're about 80 percent done. The main blocker is still the bank sandbox access."],
    ['them', 'Okay. I can escalate the sandbox access with the bank today.'],
    ['me', 'That would help a lot. If we get it by Wednesday we can still hit the December 15 launch.'],
    ['them', 'Good. Also, the mobile team needs the API docs. Can you send them the updated spec by Friday?'],
    ['me', "Yes, I'll send the spec to the mobile team by Friday."],
    ['them', 'And we decided to drop the PayPal integration from v2. It moves to Q1.'],
    ['me', "Understood. I'll update the roadmap."],
    ['them', 'One more thing, can you present the v2 demo at the all-hands on the 18th?'],
    ['me', 'Sure, I can do the demo on the 18th.'],
    ['them', 'Great. Any risks I should know about?'],
    ['me', "Only that load testing hasn't started yet. I'd like to start it next Monday."],
  ];
  const t = Date.now() - script.length * 8000;
  const lines: TranscriptLine[] = script.map(([source, text], i) => ({ source, text, at: t + i * 8000 }));
  try {
    const profile = getProfile(p.id);
    const notes = new NotesTaker({ mode: profile.mode, context: 'Weekly payments sync with Sara', sessionRef: 'selftest', getTranscript: () => lines.map((l, i) => ({ ...l, id: `line-${i}` })), emit: () => {} });
    let t0 = Date.now();
    await notes.update(true);
    console.log(`[selftest-summary] live notes (Fast) in ${Date.now() - t0} ms:\n${JSON.stringify(notes.current(), null, 2)}`);
    t0 = Date.now();
    const summary = await summarizeCall({ profile, context: 'Weekly payments sync with Sara', lines, notes: notes.current() });
    console.log(`\n[selftest-summary] after-call summary (Fast) in ${Date.now() - t0} ms:\n${JSON.stringify(summary, null, 2)}`);
  } finally {
    deleteProfile(p.id);
  }
}

/**
 * Mock interview on the Fast tier (uses credits). Generates questions and grades a sample typed answer.
 *   --selftest-practice [--profile=ID] [--kind=mixed|technical|behavioural|coding]
 */
async function practiceSelftest(argv: string[]): Promise<void> {
  const arg = (k: string) => argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const profiles = listProfiles();
  let temp: string | null = null;
  let profile = arg('profile') ? getProfile(arg('profile')!) : (profiles.find((p) => p.mode === 'interview') ?? profiles[0]);
  if (!profile) {
    // No profiles on this PC: practise against a small temporary one.
    profile = createProfile('interview', 'Selftest practice (temporary)');
    temp = profile.id;
    updateProfile(temp, { brain: '## Experience\n- Backend engineer, 6 years. Led a checkout migration to Go; p95 latency 900 ms to 180 ms.' });
    profile = getProfile(temp);
  }
  try {
  const st = getSettings();
  console.log(`[selftest-practice] profile "${profile.name}", Fast tier`);

  const kinds = arg('kind') ? [arg('kind') as 'mixed'] : (['mixed', 'coding'] as const);
  let first = '';
  for (const kind of kinds) {
    const t0 = Date.now();
    const qs = await generateQuestions({ profile, tier: 'fast', n: 3, kind, jobDescription: '' });
    console.log(`
[selftest-practice] ${kind}: ${qs.length} questions in ${Date.now() - t0} ms`);
    qs.forEach((q, i) => console.log(`  ${i + 1}. ${q}`));
    first ||= qs[0];
  }

  const answer =
    'So in my current job I worked on an AI assistant, we used RAG, like we take the company documents, make embeddings and when user asks we find the right parts and give them to the model. It was good and users liked it.';
  const t1 = Date.now();
  const raw = await practiceFeedback({
    profile,
    tier: 'fast',
    kind: 'mixed',
    question: first,
    answer,
    jobDescription: '',
    style: st.answerStyle,
    voice: st.voiceProfile,
  });
  const fb = parseFeedback(raw);
  console.log(`
[selftest-practice] feedback in ${Date.now() - t1} ms for: ${first}`);
  console.log(`  score: ${fb.score}/10`);
  console.log(`  good: ${JSON.stringify(fb.good)}`);
  console.log(`  improve: ${JSON.stringify(fb.improve)}`);
  console.log(`  better: ${fb.better}`);
  const ok = fb.score != null && fb.improve.length > 0 && fb.better.length > 20;
  console.log(`
[selftest-practice] ${ok ? 'PASS' : 'CHECK OUTPUT (format not fully parsed)'}`);
  if (!ok) console.log(`--- raw ---
${raw}`);
  } finally {
    if (temp) deleteProfile(temp);
  }
}

/** Post-interview answer review (one Pro summary, uses credits). Small temporary interview profile. */
async function reviewSelftest(): Promise<void> {
  const p = createProfile('interview', 'Selftest review (temporary)');
  updateProfile(p.id, {
    brain: `## Me
- Software Engineer at Northwind (Ledger product) since June 2024; worked on the Atlas team until Nov 2025, then Ledger.
- Built an enterprise AI assistant with RAG: permission-aware retrieval (metadata filters + a second authorization check before the LLM sees any document), LangGraph, PostgreSQL + pgvector.
- Fixed a withdrawal bug in production with an idempotent retry, under a deadline.
- BS Computer Science.`,
  });
  const script: [TranscriptLine['source'], string][] = [
    ['them', 'Thanks for joining. Can you introduce yourself briefly?'],
    ['me', 'Sure. I am Alex, I work at Northwind on the Ledger product since June 2024. Before that I was on the Atlas team. I build AI features, like an enterprise AI assistant with RAG, and I also handle production issues.'],
    ['them', 'How did you make sure the AI assistant does not show documents a user should not see?'],
    ['me', 'We had some checks. It worked fine.'],
    ['them', 'Tell me about a time you fixed something under pressure.'],
    ['me', 'There was a withdrawal bug in production, users were stuck. I found the problem and we fixed it with a retry and it was fine after that.'],
    ['them', 'Do you have any questions for us?'],
    ['me', 'No, I think everything is clear.'],
  ];
  const t = Date.now() - script.length * 20000;
  const lines: TranscriptLine[] = script.map(([source, text], i) => ({ source, text, at: t + i * 20000 }));
  const suggestions = [
    {
      at: t + 2 * 20000 + 3000,
      text: "SAY: Every document has access metadata. We filter by each user's access rights at retrieval, then run a second authorization check before anything reaches the model.",
    },
  ];
  const st = getSettings();
  try {
    const t0 = Date.now();
    const summary = await summarizeCall({
      profile: getProfile(p.id),
      context: 'AI engineer interview, 1st round',
      lines,
      notes: null,
      suggestions,
      style: st.answerStyle,
      voice: st.voiceProfile,
    });
    console.log(`[selftest-review] Pro summary in ${Date.now() - t0} ms`);
    console.log(JSON.stringify(summary.answerReview, null, 2));
    console.log(`
--- markdown ---
${summaryMarkdown(summary)}`);
    const r = summary.answerReview ?? [];
    console.log(`[selftest-review] ${r.length >= 3 && r.some((x) => x.verdict === 'weak') ? 'PASS' : 'CHECK'}: ${r.length} reviewed, verdicts ${r.map((x) => x.verdict).join(', ')}`);
  } finally {
    deleteProfile(p.id);
  }
}
