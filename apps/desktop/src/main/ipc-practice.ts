import { secureIpc } from './security';
/** Practice tab: question generation, feedback, and mic-only listening for spoken answers. */
import { isPracticeKind } from '@clariprompt/shared/practice';
import { isTier } from '@clariprompt/shared/types';
import { toUint8 } from './ipc-util';
import { AnswerListener } from '@clariprompt/app/engine/answer-listener';
import { generateQuestions, practiceFeedback } from '@clariprompt/app/engine/practice';
import { getProfileForUse } from './profiles';
import { getSettings } from './settings';
import { accountOperations } from './operation-guard';

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

let listener: AnswerListener | null = null;

export function registerPracticeIpc(): void {
  accountOperations.onChange(async () => {
    const old = listener;
    listener = null;
    await old?.stop();
  });
  secureIpc.handle('practice:questions', (_e, o: Record<string, unknown>) => {
    if (!isTier(o?.tier) || !isPracticeKind(o.kind)) throw new Error('Invalid practice settings');
    const n = Math.min(10, Math.max(1, Number(o.n) || 5));
    const st = getSettings();
    return generateQuestions({
      profile: getProfileForUse(str(o.profileId, 100)),
      tier: o.tier,
      n,
      kind: o.kind,
      jobDescription: str(o.jobDescription, 8_000),
      avoid: Array.isArray(o.avoid) ? o.avoid.map((q) => str(q, 600)).slice(0, 20) : [],
      language: st.language,
      depth: st.proDepth,
    });
  });

  secureIpc.handle('practice:feedback', (_e, o: Record<string, unknown>) => {
    if (!isTier(o?.tier) || !isPracticeKind(o.kind)) throw new Error('Invalid practice settings');
    const st = getSettings();
    return practiceFeedback({
      profile: getProfileForUse(str(o.profileId, 100)),
      tier: o.tier,
      kind: o.kind,
      question: str(o.question, 2000),
      answer: str(o.answer, 20_000),
      jobDescription: str(o.jobDescription, 8_000),
      style: st.answerStyle,
      voice: st.voiceProfile,
      language: st.language,
      depth: st.proDepth,
    });
  });

  secureIpc.handle('practice:listen-start', async (e) => {
    await listener?.stop().catch(() => '');
    const to = e.sender;
    const send = (channel: string, payload: unknown) => { if (!to.isDestroyed()) to.send(channel, payload); };
    const l = new AnswerListener((u) => send('practice:update', u), (message) => send('practice:error', message), { purpose: 'practice', language: getSettings().language });
    listener = l;
    try {
      await l.open();
    } catch (err) {
      if (listener === l) listener = null;
      throw err;
    }
  });
  secureIpc.on('practice:audio', (_e, data: unknown) => {
    const bytes = toUint8(data);
    if (bytes) listener?.audio(bytes);
  });
  secureIpc.handle('practice:listen-stop', async () => {
    const l = listener;
    listener = null;
    return l ? l.stop() : '';
  });
}
