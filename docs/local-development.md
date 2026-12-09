# Local development

Use Node.js 24 or later. Install with `npm ci`, then run `npm start` from the repository root. No `.env` file, PostgreSQL, Docker, cloud account or ClariPrompt sign-in is required.

Use `npm run demo -w @clariprompt/desktop` to develop with synthetic AI and speech. Mock mode requires an explicit flag and an unpackaged app; it cannot be enabled in a distributed package. Run `npm run check` for static checks, unit tests and compilation. Run `npm run test:electron -w @clariprompt/desktop` for the actual desktop flow with fake audio and blocked network access.

The desktop uses Electron, React, TypeScript, esbuild and Node's built-in SQLite. Shared screens and the call engine are in `packages/app`, schemas and pure helpers in `packages/shared`, and AI prompts/adapters in `packages/ai`.

The Electron check creates an isolated profile under `apps/desktop/.data/`. Do not use a real profile for testing. Unit fixtures are synthetic. Physical microphone/system audio and real provider compatibility need separate manual acceptance on the target computer.

Windows security can block unsigned helper executables. Keep those protections enabled; use the public CI release job for packaging if needed. macOS and Linux are contribution targets and are not yet supported release platforms.
