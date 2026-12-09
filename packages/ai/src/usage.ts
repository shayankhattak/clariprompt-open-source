export interface Usage {
  provider: 'anthropic' | 'deepgram';
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number; // 1-hour cache writes
  cacheWrite5mTokens?: number; // 5-minute cache writes
  webSearches?: number;
  audioSeconds?: number;
  diarized?: boolean;
  /** Mixed-language recognition, billed at the provider's multilingual rate. */
  multilingual?: boolean;
  /** Individual provider attempts; never price heterogeneous turns at a single model's rate. */
  parts?: Usage[];
}
