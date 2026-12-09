/** Pin existing device data without decrypting, sending or modifying the retired login. */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { z } from 'zod';

const Workspace = z.object({ version: z.literal(1), directory: z.string().regex(/^(?:local|accounts\/[a-f0-9]{64})$/), consentAck: z.number().int().min(0).default(0) }).strict();
export function createLocalWorkspace(root: () => string) {
  const file = () => path.join(root(), 'workspace.v1.json');
  function write(data: z.infer<typeof Workspace>) {
    mkdirSync(root(), { recursive: true });
    writeFileSync(file() + '.tmp', JSON.stringify(data), { mode: 0o600 }); renameSync(file() + '.tmp', file());
  }
  function load(): z.infer<typeof Workspace> {
    if (existsSync(file())) return Workspace.parse(JSON.parse(readFileSync(file(), 'utf8')));
    let directory = 'local';
    const legacy = path.join(root(), 'account.json');
    if (existsSync(legacy)) {
      try {
        const saved = JSON.parse(readFileSync(legacy, 'utf8'));
        if (typeof saved.email === 'string' && saved.email.length <= 320) {
          const candidate = 'accounts/' + createHash('sha256').update(saved.email.trim().toLowerCase()).digest('hex');
          if (existsSync(path.join(root(), candidate))) directory = candidate;
        }
      } catch { /* A damaged retired session cannot prevent a local workspace. */ }
    }
    const accounts = path.join(root(), 'accounts');
    if (directory === 'local' && existsSync(accounts)) {
      const candidates = readdirSync(accounts, { withFileTypes: true }).filter(e => e.isDirectory() && /^[a-f0-9]{64}$/.test(e.name));
      if (candidates.length === 1) directory = 'accounts/' + candidates[0].name;
    }
    const data = { version: 1 as const, directory, consentAck: 0 }; write(data); return data;
  }
  return {
    directory: () => path.join(root(), load().directory),
    consent: () => load().consentAck,
    acknowledge(version: number) { if (!Number.isSafeInteger(version) || version < 0 || version > 1000) throw Error('Invalid consent version'); const data = load(); data.consentAck = version; write(data); },
  };
}
