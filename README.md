# ClariPrompt

An open-source AI call assistant that runs on your computer. Bring your own Anthropic and Deepgram API keys. There is no ClariPrompt login, subscription, hosted database or shared AI proxy.

**The app is free; connected providers may charge your own accounts.** The maintainer does not fund your AI or transcription usage.

## Use it

Windows x64 downloads are published under [Releases](https://github.com/shayankhattak/clariprompt-open-source/releases). GitHub installers are unsigned and may be blocked by Windows security policies. Building from source is also supported. Keep your security protections enabled.

1. Install or build the app.
2. Open **Settings → AI providers**.
3. Save your personal Anthropic and Deepgram keys, using encrypted or session-only storage.
4. Test the connections. Test Anthropic to list models available to your account, then select and save your model choices.
5. Create a profile and start a call after telling participants and obtaining their agreement where required.

ClariPrompt stores profiles, documents, transcripts and history locally. AI requests go directly to Anthropic; captured audio goes directly to Deepgram. Review [privacy and costs](docs/privacy.md).

## Run from source

Install Node.js 24 or later and Git. Windows is the supported desktop platform.

```sh
git clone https://github.com/shayankhattak/clariprompt-open-source.git
cd clariprompt-open-source
npm ci
npm start
```

No environment file, PostgreSQL, Neon, Fly.io, Cloudflare or other hosted backend is required. For synthetic answers and transcripts without keys:

```sh
npm run demo -w @clariprompt/desktop
```

## Features and limits

| Available locally | Requires your providers |
| --- | --- |
| Profiles and document library | Profile organization and document analysis |
| Call history and export/import | Live transcription and suggested answers |
| Notes and local memory | AI notes, translations and summaries |
| Windows overlay, shortcuts and audio capture | Practice questions, feedback and voice-style learning |

The first release supports Anthropic and Deepgram. Other providers and fully local models are roadmap items. Model features and availability differ; a connection test does not guarantee that every selected model supports structured output, images or search. Physical audio capture also depends on Windows permissions and the calling app.

Public booking pages, managed calendar/email connectors, scheduled email delivery and cross-device sync are unavailable in this server-free release. macOS, Linux and a local browser host need contributor validation. The old SaaS API is offline; existing Store users need an updated local build. See [migration notes](docs/migration.md).

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md), [architecture and development](docs/local-development.md), [provider adapters](docs/provider-adapters.md), and [ROADMAP.md](ROADMAP.md).

```sh
npm run check
npm run test:electron -w @clariprompt/desktop
```

CI uses mocks, an isolated workspace and synthetic audio. It does not require paid API keys or cloud services.

| Directory | Purpose |
| --- | --- |
| `apps/desktop` | Electron host, secure credentials, SQLite and Windows capture |
| `packages/app` | React screens and shared call engine |
| `packages/ai` | AI prompts, provider adapter and local execution |
| `packages/shared` | Schemas, types and pure helpers |
| `scripts` | Local verification and clean-source export tooling |

This is a clean source export. The former private operational history, databases, encrypted backups and cloud deployment credentials are not included.

## License and security

Apache-2.0; see [LICENSE](LICENSE), [NOTICE](NOTICE), and [third-party notices](THIRD_PARTY_NOTICES.md). Review [SECURITY.md](SECURITY.md) for private vulnerability reports. Report ordinary bugs through GitHub Issues using synthetic examples. Never post API keys or private conversations.
