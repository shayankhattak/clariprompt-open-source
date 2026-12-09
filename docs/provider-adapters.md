# Provider adapters

The first local release supports Anthropic for AI and Deepgram for speech. Keys and HTTP/WebSocket requests stay in `apps/desktop/src/main/local-providers.ts`. The renderer calls narrowly scoped preload methods; it never receives saved keys.

`packages/ai` contains prompts, validation, streaming, structured output and local feature dispatch. `FeatureCall` supplies cancellation and usage reporting. It has no database or credit ledger. `local-runtime.ts` validates supported operations, rejects unknown hosted routes, bounds concurrency, rejects duplicate request IDs and propagates cancellation.

The first AI interface still contains Anthropic SDK request types. A second provider should introduce neutral request/response types before adapting features. Declare and test supported capabilities: streamed text, structured output, image/PDF input, cache behavior, search and cancellation. Disable unsupported features with an actionable explanation. Do not silently send data to a fallback provider.

Speech adapters must preserve 16 kHz mono Int16 PCM input, partial/final utterances, reconnection behavior, backpressure and a clean flush on stop. Credentials must never travel in a URL or renderer message.

Add mock contract tests and a documented manual acceptance checklist. Do not commit test keys or make real-provider tests part of CI. Never load maintainer environment files or default to a maintainer-funded endpoint.
