import { FollowUpDispatcher } from '@clariprompt/app/engine/follow-ups';
import { getWorkflow, actWorkflow } from './workflow';
import { sessionToken } from './service/session';
import { accountOperations } from './operation-guard';

let dispatcher: FollowUpDispatcher | undefined;
let identity = '';
export async function flushFollowUps() {
  try {
    const token = sessionToken();
    if (token === 'preview' || token === 'local-workspace') return;
    if (token !== identity) {
      identity = token;
      dispatcher = new FollowUpDispatcher(async () => getWorkflow(), async a => actWorkflow(a), () => { try { return sessionToken() === token; } catch { return false; } });
    }
    await accountOperations.run(() => dispatcher!.flush());
  } catch { /* The persistent queue retries after reconnect/sign-in; no message content in logs. */ }
}
