/**
 * Two-account isolation check in the real Electron runtime (`--selftest-accounts`, run by scripts/e2e.mjs).
 *
 * Everything goes through the real window, preload and IPC handlers, against a local API with mock providers.
 * It proves that content belonging to account A is never processed, charged or shown as account B:
 *   - an account change is refused while A's summary is in flight, and that summary is saved in A's store;
 *   - a finished call kept for summarizing is dropped when the account changes;
 *   - B sees none of A's profiles or calls, cannot summarize A's call, and is charged nothing;
 *   - A's data is intact after signing back in.
 *
 * `--oracle=URL` is the test harness: GET /code?email= returns the emailed sign-in code, GET /fund?email= adds credits.
 */
import type { BrowserWindow } from 'electron';
import { randomUUID } from 'node:crypto';
import type { AccountState, AppSettings, CallListItem, Profile } from '@clariprompt/shared/types';
import { getCall, saveCall, memoryFor } from './calls';
import { dataDir } from './paths';
import { writeResult } from './selftests';
import type { WorkflowState } from '@clariprompt/shared/workflow';
import type { IntegrationsView } from '@clariprompt/shared/integrations';
import type { CalendarConnections, CalendarEvents } from '@clariprompt/shared/calendars';
import type { WorkConnections, WorkRecord } from '@clariprompt/shared/workspace';
import { defaultBookingSettings } from '@clariprompt/shared/scheduling';

type Outcome<T> = { ok: true; value: T } | { ok: false; error: string };

export async function runAccountSwitchSelftest(win: BrowserWindow, argv: string[]): Promise<boolean> {
  const oracle = argv.find((a) => a.startsWith('--oracle='))?.slice('--oracle='.length);
  const failures: string[] = [];
  const check = (label: string, ok: boolean, detail = '') => {
    console.log(`[selftest-accounts] ${ok ? 'PASS' : 'FAIL'} ${label}${ok || !detail ? '' : ` (${detail})`}`);
    if (!ok) failures.push(label);
  };
  const timer = setTimeout(() => {
    console.error('[selftest-accounts] timed out');
    writeResult(argv, { name: '--selftest-accounts', ok: false, error: 'timed out', failures });
    process.exit(1);
  }, 150_000);

  /** Run an expression in the app window, as the screens would. */
  const page = async <T>(expression: string): Promise<Outcome<T>> =>
    win.webContents.executeJavaScript(
      `(async () => { try { return { ok: true, value: await (${expression}) }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } })()`,
    );
  /** Same, retried while the account guard is busy with the screens' own background refresh. */
  const settled = async <T>(expression: string): Promise<Outcome<T>> => {
    for (let i = 0; ; i++) {
      const r = await page<T>(expression);
      if (r.ok || i >= 40 || !/current operation|account is changing/i.test(r.error)) return r;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };
  const must = async <T>(expression: string): Promise<T> => {
    const r = await settled<T>(expression);
    if (!r.ok) throw new Error(`${expression} failed: ${r.error}`);
    return r.value;
  };
  const ask = async (route: string, email: string): Promise<string> => {
    const res = await fetch(`${oracle}/${route}?email=${encodeURIComponent(email)}`);
    if (!res.ok) throw new Error(`test harness ${route} failed: ${res.status}`);
    return res.text();
  };
  const signIn = async (email: string): Promise<AccountState> => {
    await must(`window.clariprompt.account.requestCode(${JSON.stringify(email)})`);
    const code = await ask('code', email);
    return must<AccountState>(`window.clariprompt.account.verify(${JSON.stringify(email)}, ${JSON.stringify(code)})`);
  };
  const credits = async (): Promise<number> => {
    const st = await must<AccountState>('window.clariprompt.account.state()');
    return (st.account?.credits.included ?? 0) + (st.account?.credits.purchased ?? 0);
  };

  try {
    if (!oracle) throw new Error('--oracle=URL is required');
    if (win.webContents.isLoading()) await new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()));
    check('the app window rendered', await must<boolean>(`new Promise(r => setTimeout(() => r(document.getElementById('root').childElementCount > 0), 1500))`));

    const stamp = Date.now();
    const a = `desktop-a-${stamp}@test.dev`;
    const b = `desktop-b-${stamp}@test.dev`;

    // --- Account A: a profile, a saved call, and a summary that is still in flight when a sign-out is attempted.
    check('A signs in', (await signIn(a)).account?.email === a);
    await ask('fund', a);
    const funded = await credits();
    check('A has credits to spend', funded > 0, `credits ${funded}`);
    const dirA = dataDir();
    const voiceA='Synthetic private voice style for account A';
    await must(`window.clariprompt.settings.set({voiceProfile:${JSON.stringify(voiceA)}})`);
    check('A can read its personal voice', (await must<AppSettings>('window.clariprompt.settings.get()')).voiceProfile===voiceA);
    const profile = await must<Profile>(`window.clariprompt.profiles.create('job', 'Account A profile')`);
    await must(`window.clariprompt.profiles.update(${JSON.stringify(profile.id)}, { brain: '## Role\\n- Backend developer at Acme. I own the payments API.' })`);
    const now = Date.now();
    const callId = saveCall({
      startedAt: now - 10 * 60_000,
      endedAt: now,
      profileId: profile.id,
      profileName: profile.name,
      mode: 'job',
      context: 'Account A weekly sync',
      transcript: [
        { source: 'them', text: 'Where are we with the payments API version two?', at: now - 9 * 60_000 },
        { source: 'me', text: 'About eighty percent done. The blocker is the bank sandbox access.', at: now - 8 * 60_000 },
        { source: 'them', text: 'I will escalate the sandbox access today. Send the spec to the mobile team by Friday.', at: now - 7 * 60_000 },
        { source: 'me', text: 'Yes, I will send the spec by Friday.', at: now - 6 * 60_000 },
      ],
      suggestions: [],
      notes: null,
      file: null,
    }, dirA);

    const contactId = 'contact-' + stamp, taskId = 'task-' + stamp;
    const calendarId = await ask('calendar-connect', a);
    const calendarA = await must<CalendarConnections>('window.clariprompt.calendars.status()');
    check('A reads its connected Google calendar through preload and IPC', calendarA.connections.some(c => c.id === calendarId));
    await must(`window.clariprompt.calendars.select(${JSON.stringify(calendarId)},{checkIds:['primary'],writeCalendar:'primary'})`);
    const calendarEvents = await must<CalendarEvents>(`window.clariprompt.calendars.events(${Date.now()},${Date.now() + 86400000})`);
    check('calendar events use A\'s authenticated connection', calendarEvents.errors.length === 0);
    const feed = await must<{ url: string }>('window.clariprompt.calendars.feed(true)');
    check('A can create a private local calendar subscription', feed.url.startsWith('http://localhost:'));
    await must('window.clariprompt.calendars.feed(false)');
    check('disabling a subscription invalidates its private link', (await fetch(feed.url)).status === 404);
    await must(`window.clariprompt.workflow.act(${JSON.stringify({ type: 'contact', contact: { id: contactId, name: 'Synthetic client A', email: 'synthetic-client-a@test.dev', company: '', profileId: profile.id, notes: 'Private preparation for A' } })})`);
    await must(`window.clariprompt.workflow.act(${JSON.stringify({ type: 'task', task: { id: taskId, title: 'Send proposal for A', owner: 'Me', due: '', done: false, callId, contactId, source: 'synthetic' } })})`);
    await must(`window.clariprompt.workflow.act(${JSON.stringify({ type: 'follow-up', draft: { callId, to: 'synthetic-client-a@test.dev', subject: 'A follow-up', body: 'Private draft for A', bookingUrl: '', reviewed: true } })})`);
    const memoryId = 'memory-' + stamp;
    await must(`window.clariprompt.workflow.act(${JSON.stringify({ type: 'memory-fact', fact: { id: memoryId, contactId, profileId: profile.id, kind: 'preference', label: 'A preference', value: 'PRIVATE_MEMORY_FOR_A: keep replies concise.', status: 'confirmed', callId, updatedAt: now } })})`);
    await must(`window.clariprompt.workflow.act(${JSON.stringify({ type: 'business-policy', policy: { id: 'policy-' + stamp, contactId, profileId: profile.id, service: 'Consulting', currency: 'USD', unit: 'hour', target: 150, minimum: 100, maxDiscount: 10, objectives: 'Long-term client', rules: 'Require a deposit' } })})`);
    const clientWorkspaceId = 'workspace-' + stamp, workConnectionId = await ask('work-connect', a);
    await must(`window.clariprompt.workflow.act(${JSON.stringify({ type: 'work-client', client: { id: clientWorkspaceId, name: 'Synthetic workspace A', contactIds: [contactId], objectives: 'Prepare client work', notes: 'Private workspace A' } })})`);
    const workConnectionsA = await must<WorkConnections>('window.clariprompt.workspace.sources.status()');
    check('A reads its email/document connection through preload and IPC', workConnectionsA.connections.some(c => c.id === workConnectionId));
    await must(`window.clariprompt.workspace.importRemote(${JSON.stringify({ connectionId: workConnectionId, kind: 'email', remoteId: 'acme-thread', clientId: clientWorkspaceId })})`);
    const workRecordsA = await must<WorkRecord[]>(`window.clariprompt.workspace.records({clientId:${JSON.stringify(clientWorkspaceId)}})`);
    check('A imports and searches its connected email on this device', workRecordsA.some(r => r.kind === 'email' && r.content.includes('send the proposal')));
    const workAnswer = await must<{ result: { citations: unknown[] } }>(`window.clariprompt.workspace.assist({operation:'prepare',question:'Prepare the next client meeting.',clientId:${JSON.stringify(clientWorkspaceId)}})`);
    check('A receives a source-backed work brief through IPC', workAnswer.result.citations.length > 0);
    const workArtifactId = randomUUID();
    await must(`window.clariprompt.workflow.act(${JSON.stringify({ type: 'work-artifact', artifact: { id: workArtifactId, clientId: clientWorkspaceId, kind: 'proposal', title: 'Private proposal A', body: 'Private prepared work for A.', to: '', reviewed: false, stale: false, citations: [], createdAt: now, updatedAt: now } })})`);
    check('desktop live context includes confirmed memory and business policies', memoryFor('synthetic-client-a@test.dev', dirA, profile.id).includes('PRIVATE_MEMORY_FOR_A') && memoryFor('synthetic-client-a@test.dev', dirA, profile.id).includes('BUSINESS POLICY'));
    await must(`window.clariprompt.workflow.configure(${JSON.stringify({ ...defaultBookingSettings('desktop-' + stamp), enabled: true })})`);

    const race = await must<{ signOut: string; summary: Outcome<{ title: string }> }>(`(async () => {
      const summary = window.clariprompt.calls.summarize(${JSON.stringify(callId)}, 'fast').then(v => ({ ok: true, value: v }), e => ({ ok: false, error: String(e && e.message || e) }));
      const signOut = await window.clariprompt.account.signOut().then(() => 'signed out', e => String(e && e.message || e));
      return { signOut, summary: await summary };
    })()`);
    check('sign-out is refused while A\'s summary is in flight', /current operation/i.test(race.signOut), race.signOut);
    check('A\'s in-flight summary completes', race.summary.ok, race.summary.ok ? '' : race.summary.error);
    check('still signed in as A afterwards', (await must<AccountState>('window.clariprompt.account.state()')).account?.email === a);
    check('the summary was saved in A\'s store', dataDir() === dirA && getCall(callId).summary !== null);
    const afterSummary = await credits();
    check('A was charged for the summary', afterSummary < funded, `${funded} -> ${afterSummary}`);
    await must(`window.clariprompt.integrations.set({webhookUrl:${JSON.stringify(oracle + '/delivery')},includeTranscript:true})`);
    const firstDelivery = await settled(`window.clariprompt.integrations.send('webhook',${JSON.stringify(callId)})`);
    check('temporary webhook failure is queued', !firstDelivery.ok && /queued/i.test(firstDelivery.error));
    const queued = (await must<IntegrationsView>('window.clariprompt.integrations.get()')).deliveries?.[0];
    check('A has a durable pending delivery', !!queued && queued.status === 'pending');

    // --- A finished live call is kept for summarizing; it must not survive an account change.
    const started = await settled('window.clariprompt.live.start("", "")');
    if (started.ok) {
      await must('window.clariprompt.live.stop()');
      const kept = await settled('window.clariprompt.live.summarize("fast")');
      check('a finished call is kept for A', kept.ok || !/No finished call/i.test(kept.error), kept.ok ? '' : kept.error);
    } else {
      check('a live call starts for A', false, started.error);
    }

    check('A signs out', (await must<AccountState>('window.clariprompt.account.signOut()')).signedIn === false);
    check('signed out: personal voice is empty', (await must<AppSettings>('window.clariprompt.settings.get()')).voiceProfile==='');
    const signedOutCalls = await settled<CallListItem[]>('window.clariprompt.calls.list("")');
    check('signed out: A\'s calls are not listed', signedOutCalls.ok && signedOutCalls.value.length === 0);

    // --- Account B: funded, so nothing below fails merely for lack of credits.
    check('B signs in', (await signIn(b)).account?.email === b);
    await ask('fund', b);
    const fundedB = await credits();
    check('B uses a different local store', dataDir() !== dirA);
    check('B cannot read A\'s personal voice', (await must<AppSettings>('window.clariprompt.settings.get()')).voiceProfile==='');
    await must(`window.clariprompt.settings.set({voiceProfile:'Synthetic private voice style for account B'})`);
    check('B sees none of A\'s profiles', (await must<Profile[]>('window.clariprompt.profiles.list()')).length === 0);
    check('B sees none of A\'s calls', (await must<CallListItem[]>('window.clariprompt.calls.list("")')).length === 0);
    check('B cannot see A\'s connected calendar', (await must<CalendarConnections>('window.clariprompt.calendars.status()')).connections.length === 0);
    const calendarStolen = await settled(`window.clariprompt.calendars.select(${JSON.stringify(calendarId)},{checkIds:[],writeCalendar:null})`);
    check('B cannot change A\'s calendar selections', !calendarStolen.ok);
    const workflowB = await must<WorkflowState>('window.clariprompt.workflow.get()');
    check('B sees none of A\'s client workspaces, imported email, commitments or drafts', workflowB.workspace.clients.length === 0 && workflowB.workspace.sources.length === 0 && workflowB.workspace.commitments.length === 0 && workflowB.workspace.artifacts.length === 0);
    check('B cannot see A\'s email/document account', (await must<WorkConnections>('window.clariprompt.workspace.sources.status()')).connections.length === 0);
    const stolenWorkSource = await settled(`window.clariprompt.workspace.sources.read({connectionId:${JSON.stringify(workConnectionId)},kind:'email',remoteId:'acme-thread'})`);
    check('B cannot fetch A\'s connected email', !stolenWorkSource.ok);
    check('B sees none of A\'s professional memory, policies or email consent', workflowB.intelligence.facts.length === 0 && workflowB.intelligence.policies.length === 0 && workflowB.intelligence.followUpContacts.length === 0);
    check('B sees none of A\'s contacts, tasks or follow-ups', workflowB.contacts.length === 0 && workflowB.tasks.length === 0 && workflowB.followUps.length === 0);
    check('B cannot see A\'s delivery queue', !(await must<IntegrationsView>('window.clariprompt.integrations.get()')).deliveries?.length);
    const opened = await settled(`window.clariprompt.calls.get(${JSON.stringify(callId)})`);
    check('B cannot open A\'s call', !opened.ok);
    const stolen = await settled(`window.clariprompt.calls.summarize(${JSON.stringify(callId)}, 'fast')`);
    check('B cannot summarize A\'s saved call', !stolen.ok);
    const retained = await settled('window.clariprompt.live.summarize("fast")');
    check('A\'s finished live call is gone for B', !retained.ok && /No finished call/i.test(retained.error), retained.ok ? 'summarized' : retained.error);
    check('B was charged nothing', (await credits()) === fundedB, `${fundedB} -> ${await credits()}`);

    // --- Back to A: everything is still there, and nothing more was charged.
    check('B signs out', (await must<AccountState>('window.clariprompt.account.signOut()')).signedIn === false);
    check('A signs back in', (await signIn(a)).account?.email === a);
    check('A\'s personal voice is restored after switching accounts', (await must<AppSettings>('window.clariprompt.settings.get()')).voiceProfile===voiceA);
    check('A\'s profile is intact', (await must<Profile[]>('window.clariprompt.profiles.list()')).some((p) => p.id === profile.id));
    check('A\'s call and summary are intact', dataDir() === dirA && getCall(callId).summary !== null);
    check('A\'s calendar choices survive account switching', (await must<CalendarConnections>('window.clariprompt.calendars.status()')).connections.some(c => c.id === calendarId && c.writeCalendar === 'primary'));
    const workflowA = await must<WorkflowState>('window.clariprompt.workflow.get()');
    check('A\'s work sources, client workspace and proposal survive account switching', workflowA.workspace.clients.some(c => c.id === clientWorkspaceId) && workflowA.workspace.sources.some(s => s.connectionId === workConnectionId) && workflowA.workspace.artifacts.some(d => d.id === workArtifactId));
    check('A\'s memory and policies survive switching accounts', workflowA.intelligence.facts.some(f => f.id === memoryId) && workflowA.intelligence.policies.some(p => p.id === 'policy-' + stamp));
    check('A\'s contacts, tasks and reviewed drafts survive switching accounts', workflowA.contacts.some(c => c.id === contactId) && workflowA.tasks.some(t => t.id === taskId) && workflowA.followUps.some(d => d.callId === callId && d.reviewed));
    await must('window.clariprompt.integrations.set({includeTranscript:false})');
    if (queued) await must(`window.clariprompt.integrations.retry(${JSON.stringify(queued.id)})`);
    const delivered = (await must<IntegrationsView>('window.clariprompt.integrations.get()')).deliveries?.find(j => j.id === queued?.id);
    check('persisted webhook job delivers on retry', delivered?.status === 'delivered');
    const receipt = await (await fetch(oracle + '/delivery-status')).json() as { ids: string[]; transcripts: boolean[] };
    const ids = receipt.ids;
    check('webhook retries keep a stable delivery ID', ids.length >= 2 && ids.every(id => id === ids[0]));
    check('retry honors disabling transcript sharing', receipt.transcripts.at(-1) === false);
    check('A was charged nothing more while B was signed in', (await credits()) === afterSummary, `${afterSummary} -> ${await credits()}`);

    await must(`window.clariprompt.calls.remove(${JSON.stringify(callId)})`);
    const afterDelete = await must<WorkflowState>('window.clariprompt.workflow.get()');
    check('deleting a source call forgets its extracted professional memories', !afterDelete.intelligence.facts.some(f => f.callId === callId));
    check('deleting a call removes its draft and retains the accepted task independently', !afterDelete.followUps.some(d => d.callId === callId) && afterDelete.tasks.some(t => t.id === taskId && t.callId === null));
    await must(`window.clariprompt.profiles.remove(${JSON.stringify(profile.id)})`);
    const intakeProfile = await must<Profile>(`window.clariprompt.profiles.create('custom','Native intake fixture')`);
    await must(`window.clariprompt.intake.read(${JSON.stringify(intakeProfile.id)})`);
    const nativeSource = { id: 'native-source-' + stamp, profileId: intakeProfile.id, kind: 'text', title: 'Native rough input', content: 'NATIVE_INTAKE_CURRENT_FACT', policy: { processing: 'allowed', context: true, learning: true }, revision: 1, createdAt: now, updatedAt: now };
    await must(`window.clariprompt.intake.act(${JSON.stringify(intakeProfile.id)},${JSON.stringify({ type: 'capture', operationId: nativeSource.id, sources: [nativeSource] })})`);
    const nativeMemory = await must<WorkflowState>('window.clariprompt.workflow.get()');
    check('real preload and IPC capture source-backed profile memory', nativeMemory.intelligence.facts.some(f => f.profileId === intakeProfile.id && f.status === 'source-backed' && f.value === nativeSource.content));
    await must(`window.clariprompt.intake.saveDraft(${JSON.stringify(intakeProfile.id)},'Unfinished native answer',0)`);
    const savedDraft = await must<{session:{draft:string}}>(`window.clariprompt.intake.read(${JSON.stringify(intakeProfile.id)})`);
    check('real native draft persists across bridge reads', savedDraft.session.draft === 'Unfinished native answer');
    await must(`window.clariprompt.intake.act(${JSON.stringify(intakeProfile.id)},${JSON.stringify({ type: 'forget', key: 'source:' + nativeSource.id, sourceIds: [nativeSource.id] })})`);
    const forgottenMemory = await must<WorkflowState>('window.clariprompt.workflow.get()');
    check('native forgetting removes usable derived memory', !forgottenMemory.intelligence.facts.some(f => f.id === 'source:' + nativeSource.id));
    await must('window.clariprompt.account.signOut()'); await signIn(b);
    const stolenIntake = await settled(`window.clariprompt.intake.read(${JSON.stringify(intakeProfile.id)})`);
    check('intake IPC cannot read another account profile', !stolenIntake.ok);
    await must('window.clariprompt.account.signOut()'); await signIn(a);
    await must(`window.clariprompt.profiles.remove(${JSON.stringify(intakeProfile.id)})`);
    await must(`window.clariprompt.calendars.disconnect(${JSON.stringify(calendarId)})`);
    await must(`window.clariprompt.workspace.sources.disconnect(${JSON.stringify(workConnectionId)})`);
    await must('window.clariprompt.account.signOut()');
  } catch (e) {
    check('the run completed', false, e instanceof Error ? e.message : String(e));
  }
  clearTimeout(timer);
  console.log(`[selftest-accounts] ${failures.length ? `FAILED: ${failures.join('; ')}` : 'ALL PASSED'}`);
  writeResult(argv, { name: '--selftest-accounts', ok: failures.length === 0, failures });
  return failures.length === 0;
}
