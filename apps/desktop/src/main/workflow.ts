import { emptyWorkflow, reduceWorkflow, WorkflowSchema, type WorkflowAction } from '@clariprompt/shared/workflow';
import { getDb } from './db';
import { allProfileIntake, actIntake, forgetIntakeSourceFact } from './intake-store';
import type { IntakeSource } from '@clariprompt/shared/intake';

const normalizedText = (text: string) => text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
const sourceMentions = (v: IntakeSource, value: string) => v.kind === 'text' && !!normalizedText(value) && normalizedText(v.content).includes(normalizedText(value));

export function getWorkflow() {
  const db = getDb();
  db.exec('CREATE TABLE IF NOT EXISTS local_workflow (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL)');
  const row = db.prepare('SELECT value FROM local_workflow WHERE id=1').get() as { value: string } | undefined;
  return row ? WorkflowSchema.parse(JSON.parse(row.value)) : emptyWorkflow();
}
export function saveWorkflow(value: unknown) {
  const parsed = WorkflowSchema.parse(value);
  getWorkflow();
  getDb().prepare('INSERT INTO local_workflow(id,value) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value').run(JSON.stringify(parsed));
  return parsed;
}
export function actWorkflow(action: WorkflowAction) {
  if (action.type === 'forget-fact') {
    const fact = getWorkflow().intelligence.facts.find(f => f.id === action.id);
    if (fact?.sourceIds?.length) for (const id of fact.sourceIds) forgetIntakeSourceFact(id);
    // Only sources that actually contain the fact are withdrawn, including profiles not yet migrated.
    else if (fact) for (const b of allProfileIntake()) {
      if (fact.profileId && fact.profileId !== b.session.profileId) continue;
      const sourceIds = b.sources.filter(v => sourceMentions(v, fact.value)).map(v => v.id);
      if (sourceIds.length) actIntake(b.session.profileId, { type: 'forget', key: fact.id, sourceIds });
    }
  }
  return saveWorkflow(reduceWorkflow(getWorkflow(), action));
}
