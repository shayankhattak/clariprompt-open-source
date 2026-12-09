import type { Usage } from './usage';

/** Cancellation and usage reporting shared by local and hosted callers. */
export interface FeatureCall {
  readonly signal: AbortSignal;
  add(usage: Usage): Promise<void>;
}
