import { VoiceStyleClient } from '@clariprompt/app/engine/voice-style';
import { VoiceSessionRef, VoiceWorkBody } from '@clariprompt/shared/voice-style';
import { z } from 'zod';
import { secureIpc } from './security';
import { toUint8 } from './ipc-util';
import { accountOperations } from './operation-guard';

export function registerVoiceStyleIpc() {
  const client = new VoiceStyleClient();
  accountOperations.onChange(async () => {
    client.cancel();
    await client.listenStop();
    cleanup?.(); cleanup = undefined;
  });
  secureIpc.handle('voice-style:start', (_e, id: unknown) => client.start(z.string().uuid().parse(id)));
  for (const action of ['turn', 'draft'] as const) {
    secureIpc.handle(`voice-style:${action}`, (_e, sessionRef: unknown, answers: unknown) => {
      const b = VoiceWorkBody.omit({ requestId: true }).parse({ sessionRef, answers });
      return client[action](b.sessionRef, b.answers);
    });
  }
  for (const action of ['status', 'end'] as const) secureIpc.handle(`voice-style:${action}`, (_e, ref: unknown) => client[action](VoiceSessionRef.parse(ref)));
  secureIpc.handle('voice-style:listen-start', async (e, ref: unknown) => {
    const sessionRef = VoiceSessionRef.parse(ref);
    const send = (channel: string, payload: unknown) => { if (!e.sender.isDestroyed()) e.sender.send(channel, payload); };
    const offUpdate = client.onUpdate(u => send('voice-style:update', u));
    const offError = client.onError(s => send('voice-style:error', s));
    const destroyed = () => { client.cancel(); offUpdate(); offError(); };
    e.sender.once('destroyed', destroyed);
    // Subscriptions are cleared with the stream, rather than accumulating between answers.
    cleanup?.(); cleanup = () => { offUpdate(); offError(); e.sender.removeListener('destroyed', destroyed); };
    await client.listenStart(sessionRef);
  });
  let cleanup: (() => void) | undefined;
  secureIpc.handle('voice-style:listen-stop', async () => { try { return await client.listenStop(); } finally { cleanup?.(); cleanup = undefined; } });
  secureIpc.on('voice-style:audio', (_e, data: unknown) => { const bytes = toUint8(data); if (bytes) client.sendAudio(bytes.slice().buffer as ArrayBuffer); });
  secureIpc.on('voice-style:cancel', () => { client.cancel(); cleanup?.(); cleanup = undefined; });
}
