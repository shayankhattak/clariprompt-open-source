import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DualCapture } from '../src/capture';

function fixtureStream(audio = true) {
  const track = Object.assign(new EventTarget(), { label: 'Synthetic audio', stopped: false, stop() { this.stopped = true; } });
  const video = Object.assign(new EventTarget(), { stopped: false, stop() { this.stopped = true; } });
  let hasVideo = true;
  const stream = {
    getAudioTracks: () => audio ? [track] : [], getVideoTracks: () => hasVideo ? [video] : [],
    getTracks: () => [...(audio ? [track] : []), ...(hasVideo ? [video] : [])],
    removeTrack: () => { hasVideo = false; },
  };
  return { stream, track, video };
}

async function withMedia(devices: object, run: () => Promise<void>) {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: devices });
  try { await run(); }
  finally {
    if (descriptor) Object.defineProperty(navigator, 'mediaDevices', descriptor);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
  }
}

test('desktop denied loopback releases the microphone and permits retry', async () => {
  const mic = fixtureStream(); const display = fixtureStream(); let denied = true;
  await withMedia({ getUserMedia: async () => mic.stream, getDisplayMedia: async () => {
    if (denied) throw new DOMException('Synthetic denial', 'NotAllowedError');
    return display.stream;
  } }, async () => {
    const cap = new DualCapture(() => undefined);
    (cap as any).setupGraph = async () => ({});
    (cap as any).attach = () => undefined;
    await assert.rejects(cap.start(), /Synthetic denial/);
    assert.equal(mic.track.stopped, true);
    denied = false;
    await cap.start(); await cap.stop();
    assert.equal(display.track.stopped, true);
  });
});

test('missing call audio and microphone permission failure release all acquired tracks', async () => {
  for (const hasAudio of [false, true]) {
    const display = fixtureStream(hasAudio);
    await withMedia({ getDisplayMedia: async () => display.stream,
      getUserMedia: async () => { throw new DOMException('denied', 'NotAllowedError'); } }, async () => {
      const cap = new DualCapture(() => undefined, { picker: true });
      await assert.rejects(cap.start(), hasAudio ? /Microphone access is blocked/ : /No call audio/);
      assert.equal(display.video.stopped, true);
      if (hasAudio) assert.equal(display.track.stopped, true);
    });
  }
});

test('stopping during a pending permission dialog discards its eventual stream', async () => {
  const display = fixtureStream(); let resolve!: (value: object) => void; let micRequests = 0;
  await withMedia({ getDisplayMedia: () => new Promise(r => { resolve = r; }),
    getUserMedia: async () => { micRequests++; return fixtureStream().stream; } }, async () => {
    const cap = new DualCapture(() => undefined, { picker: true });
    const starting = cap.start();
    await cap.stop(); resolve(display.stream);
    await assert.rejects(starting, /cancelled/);
    assert.equal(display.track.stopped, true); assert.equal(display.video.stopped, true);
    assert.equal(micRequests, 0);
  });
});

test('audio graph failure closes both sources without reporting intentional cleanup as a lost device', async () => {
  const mic = fixtureStream(); const display = fixtureStream(); const ended: string[] = [];
  await withMedia({ getUserMedia: async () => mic.stream, getDisplayMedia: async () => display.stream }, async () => {
    const cap = new DualCapture(() => undefined, { onEnded: source => ended.push(source) });
    (cap as any).setupGraph = async () => { throw new Error('Synthetic worklet failure'); };
    await assert.rejects(cap.start(), /worklet failure/);
    assert.ok(mic.track.stopped && display.track.stopped);
    mic.track.dispatchEvent(new Event('ended')); display.track.dispatchEvent(new Event('ended'));
    assert.deepEqual(ended, []);
  });
});

test('microphone device loss reports its source and intentional cleanup never reports a second loss', async () => {
  const track = new EventTarget();
  const audio = Object.assign(track, { label: 'Fixture mic', stop() { track.dispatchEvent(new Event('ended')); } });
  const media = { getAudioTracks: () => [audio], getTracks: () => [audio] };
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => media } });
  const ended: string[] = [];
  const cap = new DualCapture(() => undefined, { micOnly: true, onEnded: source => ended.push(source) });
  // The graph is independent of device-lifecycle handling; no real hardware is used in this regression.
  (cap as unknown as { setupGraph(): Promise<object> }).setupGraph = async () => ({});
  (cap as unknown as { attach(): void }).attach = () => undefined;
  try {
    await cap.start();
    track.dispatchEvent(new Event('ended'));
    await new Promise((r) => setTimeout(r, 0)); // another microphone is tried first (none can be wired in here)
    assert.deepEqual(ended, ['me']);
    await cap.stop();
    assert.deepEqual(ended, ['me']);
  } finally {
    await cap.stop();
    if (descriptor) Object.defineProperty(navigator, 'mediaDevices', descriptor);
    else Reflect.deleteProperty(navigator, 'mediaDevices');
  }
});

test('a microphone that disappears mid-call is replaced by the default one instead of ending the call', async () => {
  const first = fixtureStream();
  const second = fixtureStream();
  second.track.label = 'Laptop microphone';
  const requests: unknown[] = [];
  await withMedia({ getUserMedia: async (c: { audio: unknown }) => { requests.push(c.audio); return requests.length === 1 ? first.stream : second.stream; } }, async () => {
    const ended: string[] = [];
    const switched: string[] = [];
    const cap = new DualCapture(() => undefined, { micOnly: true, micDeviceId: 'headset-1', onEnded: (s) => ended.push(s), onMicSwitched: (n) => switched.push(n) });
    const connected: unknown[] = [];
    const fakeCtx = { state: 'running', close: async () => undefined, createMediaStreamSource: (stream: unknown) => ({ stream, connect: (n: unknown) => connected.push(n), disconnect: () => undefined }) };
    (cap as any).setupGraph = async () => { (cap as any).ctx = fakeCtx; return {}; };
    (cap as any).attach = (source: string, stream: unknown) => { (cap as any).micInput = { src: { stream, disconnect: () => undefined }, node: 'worklet' }; };
    await cap.start();
    assert.deepEqual((requests[0] as { deviceId?: unknown }).deviceId, { exact: 'headset-1' });
    first.track.dispatchEvent(new Event('ended'));
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(ended, []);
    assert.deepEqual(switched, ['Laptop microphone']);
    assert.equal((requests[1] as { deviceId?: unknown }).deviceId, undefined, 'the default microphone');
    assert.deepEqual(connected, ['worklet'], 'the new microphone feeds the same capture node');
    await cap.stop();
    assert.equal(second.track.stopped, true);
  });
});

test('a chosen microphone that is missing falls back to the default one', async () => {
  const mic = fixtureStream();
  const requests: { deviceId?: unknown }[] = [];
  await withMedia({ getUserMedia: async (c: { audio: { deviceId?: unknown } }) => {
    requests.push(c.audio);
    if (c.audio.deviceId) throw new DOMException('gone', 'OverconstrainedError');
    return mic.stream;
  } }, async () => {
    const cap = new DualCapture(() => undefined, { micOnly: true, micDeviceId: 'unplugged' });
    (cap as any).setupGraph = async () => ({});
    (cap as any).attach = () => undefined;
    await cap.start();
    assert.equal(requests.length, 2);
    assert.equal(requests[1].deviceId, undefined);
    await cap.stop();
  });
});
