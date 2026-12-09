# Contributing to ClariPrompt

ClariPrompt is a local desktop application. Contributors need no ClariPrompt account, cloud deployment, database server or paid API key to develop and test it.

## Set up

Install Node.js 24 or later and Git. Windows is the currently supported desktop platform.

```sh
git clone https://github.com/shayankhattak/clariprompt-open-source.git
cd clariprompt-open-source
npm ci
npm run demo -w @clariprompt/desktop
```

Demo mode uses synthetic answers and transcripts. Normal usage is `npm start`; configure personal keys under Settings → AI providers. Tests must use mocks. Do not introduce live or billable tests into CI.

```sh
npm run check
npm run test:electron -w @clariprompt/desktop
```

The Electron check uses an isolated profile, fake audio, mock AI and blocked network requests. It does not test a physical microphone or a real provider account. Keep dependencies pinned; review new dependencies, their licenses and install scripts. Do not require tools that change Windows security settings.

## Pull requests

1. Open an issue for substantial changes so maintainers can agree on scope.
2. Fork the repository and create a small, focused branch.
3. Add meaningful tests for behavior or security changes. Include screenshots for visible changes, using synthetic data.
4. Run the checks above and describe the result and any limitations.
5. Sign off your commits with `git commit -s`. The sign-off certifies the [Developer Certificate of Origin](https://developercertificate.org/).

Contributions are submitted under Apache-2.0. Preserve existing attribution. Code review and passing checks are required before merging. Maintainers can reject changes that add an owner-operated service, embedded credentials or a required paid development tool.

Never submit keys, environment files, recordings, customer data, private transcripts or production screenshots. Report vulnerabilities using the process in SECURITY.md rather than a public issue.

## Useful first contributions

- Improve keyboard navigation, translations and provider setup messages.
- Add provider contract tests or cancellation/reconnection tests.
- Help validate capture and packaging on additional platforms.
- Design additional provider adapters using docs/provider-adapters.md.

See ROADMAP.md and the issues labelled `good first issue` and `help wanted`. This is a volunteer-maintained project; support and review times are not guaranteed.
