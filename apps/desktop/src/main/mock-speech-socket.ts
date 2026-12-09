/** Synthetic audio transport used only when the unpackaged app explicitly requests mocks. */
export function createMockSpeechSocket(): WebSocket {
  let state = 0, bytes = 0, line = 0;
  const lines = ['Thanks for joining today.', 'Can you tell me about a project you are proud of?', 'How did you measure the result?', 'What would you do differently next time?'];
  const facade = {
    binaryType: 'arraybuffer', onmessage: null as ((event: { data: string }) => void) | null,
    onclose: null as ((event: { code: number; reason: string }) => void) | null,
    onerror: null as (() => void) | null,
    get readyState() { return state; },
    send(data: string | Uint8Array) {
      if (state !== 1) return;
      if (typeof data === 'string') { if (data.includes('CloseStream')) facade.close(); return; }
      bytes += data.byteLength;
      while (bytes >= 96000) {
        bytes -= 96000;
        facade.onmessage?.({ data: JSON.stringify({ type: 'Results', is_final: true, speech_final: true, channel: { alternatives: [{ transcript: lines[line++ % lines.length], words: [] }] } }) });
      }
    },
    close() { if (state === 3) return; state = 3; setTimeout(() => facade.onclose?.({ code: 1000, reason: '' }), 0); },
  };
  setTimeout(() => { if (state === 3) return; state = 1; facade.onmessage?.({ data: JSON.stringify({ type: 'ClariPrompt', event: 'ready' }) }); }, 0);
  return facade as unknown as WebSocket;
}
