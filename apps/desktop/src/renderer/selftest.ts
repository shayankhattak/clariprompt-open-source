import type { Source } from '@clariprompt/shared/types';
import { DualCapture } from '@clariprompt/app/capture';

/** Headless check: connect the speech service, stream both audio sources for 8 s, report. Saves nothing unless speech is heard. */
export async function runSelftest(): Promise<void> {
  const stats: Record<Source, { chunks: number; peakRms: number }> = {
    me: { chunks: 0, peakRms: 0 },
    them: { chunks: 0, peakRms: 0 },
  };
  const updates: string[] = [];
  const errors: string[] = [];
  const offU = window.clariprompt.live.onUpdate((u) => u.final && u.text && updates.push(`[${u.source}] ${u.text}`));
  const offE = window.clariprompt.live.onError((m) => errors.push(m));
  let speechConnected = false;
  try {
    await window.clariprompt.live.start('', ''); // transcript only
    speechConnected = true;
    const cap = new DualCapture((c) => {
      window.clariprompt.live.sendAudio(c.source, c.pcm.buffer as ArrayBuffer);
      stats[c.source].chunks++;
      stats[c.source].peakRms = Math.max(stats[c.source].peakRms, c.rms);
    });
    await cap.start();
    await new Promise((r) => setTimeout(r, 8000));
    await cap.stop();
    const savedTo = await window.clariprompt.live.stop();
    window.clariprompt.reportSelftest({ ok: errors.length === 0, speechConnected, stats, updates, errors, savedTo });
  } catch (e) {
    window.clariprompt.reportSelftest({
      ok: false,
      speechConnected,
      error: e instanceof Error ? e.message : String(e),
      errors,
    });
  } finally {
    offU();
    offE();
  }
}
