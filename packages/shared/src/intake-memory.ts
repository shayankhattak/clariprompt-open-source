import { eligibleSources, isWithdrawn, mergeExclusions, type IntakeBundle } from './intake';
import { WorkflowSchema, type WorkflowState } from './workflow';
import { invalidateWorkEvidence } from './workspace';

/** A source remains source-backed, never silently promoted to a confirmed personal fact. */
export function reconcileIntakeMemory(previous: WorkflowState, bundle: IntakeBundle): WorkflowState {
  const w = WorkflowSchema.parse(previous), { session: s } = bundle;
  s.exclusions = mergeExclusions(s.exclusions, w.intelligence.intakeExclusions[s.profileId] ?? []);
  w.intelligence.intakeExclusions[s.profileId] = s.exclusions;
  w.intelligence.profileGuards[s.profileId] = { quarantined: s.quarantined, historyRestricted: s.historyRestricted, historyCutoffAt: s.historyCutoffAt };
  const excluded = new Set(s.exclusions.flatMap(e => e.sourceIds));
  const forgottenIds = new Set(s.exclusions.filter(e => !e.key.startsWith('removed:')).flatMap(e => e.sourceIds));
  const eligible = new Set(eligibleSources(bundle).map(v => v.id));
  const present = new Set(bundle.sources.map(v => v.id));
  // Drop restriction records for sources this profile no longer has, unless the user forgot them (that block must persist).
  for (const [key, restriction] of Object.entries(w.intelligence.sourceRestrictions)) {
    if (restriction.profileId === s.profileId && !present.has(key) && !(restriction.blocked && forgottenIds.has(key))) delete w.intelligence.sourceRestrictions[key];
  }
  for (const source of bundle.sources) if (source.referenceId) {
    // A work source is hidden from client context only when the user withdrew it, not while a copy awaits review.
    const blocked = isWithdrawn(bundle, source);
    w.intelligence.sourceRestrictions[source.id] = { referenceId: source.referenceId, blocked, profileId: s.profileId };
    if (blocked) invalidateWorkEvidence(w.workspace, source.referenceId, true);
  }
  for (const fact of w.intelligence.facts) {
    if (fact.profileId !== s.profileId || !fact.sourceIds?.length) continue;
    const source = bundle.sources.find(v => fact.sourceIds?.includes(v.id));
    if (!source || !eligible.has(source.id) || excluded.has(source.id) || source.updatedAt !== fact.updatedAt) invalidateWorkEvidence(w.workspace, `memory:${fact.id}`, true);
  }
  w.intelligence.facts = w.intelligence.facts.filter(f => !(f.profileId === s.profileId && f.sourceIds?.length));
  s.memoryOmitted = 0;
  if (!s.quarantined) for (const source of bundle.sources) {
    if (!eligible.has(source.id) || !source.policy.learning || source.kind !== 'text') continue;
    const factId = `source:${source.id}`;
    if (w.intelligence.forgotten.includes(factId) && !source.reintroduced) continue;
    if (w.intelligence.facts.length >= 5000) { s.memoryOmitted++; continue; }
    const value = source.content.length <= 2000 ? source.content : `Original source retained locally (${source.content.length} characters). Open the source for its full content; do not infer personal facts from this index entry.`;
    w.intelligence.facts.push({ id: factId, kind: 'background', label: source.title.slice(0, 120), value, status: 'source-backed', contactId: null, profileId: s.profileId, callId: null, updatedAt: source.updatedAt, sourceIds: [source.id], processing: source.policy.processing, contextAllowed: source.policy.context });
  }
  return WorkflowSchema.parse(w);
}

export function removeProfileMemory(previous: WorkflowState, profileId: string): WorkflowState {
  const w = WorkflowSchema.parse(previous);
  for (const f of w.intelligence.facts.filter(f => f.profileId === profileId)) invalidateWorkEvidence(w.workspace, `memory:${f.id}`, true);
  for (const p of w.intelligence.policies.filter(p => p.profileId === profileId)) { p.active = false; invalidateWorkEvidence(w.workspace, `policy:${p.id}`, true); }
  w.intelligence.facts = w.intelligence.facts.filter(f => f.profileId !== profileId);
  for (const [key, restriction] of Object.entries(w.intelligence.sourceRestrictions)) if (restriction.profileId === profileId && !restriction.blocked) delete w.intelligence.sourceRestrictions[key];
  w.intelligence.profileGuards[profileId] = { quarantined: true, historyRestricted: true };
  return w;
}
