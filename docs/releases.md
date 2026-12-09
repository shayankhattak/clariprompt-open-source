# Windows releases

The public repository uses standard GitHub-hosted runners and GitHub Releases. It requires no Fly.io, Neon, Cloudflare, object bucket, signing subscription or owner API keys.

Run `npm run check` and `npm run test:electron -w @clariprompt/desktop`. Bump `apps/desktop/package.json` and update the lockfile. Tag the reviewed main commit as `desktop-vX.Y.Z`. The release workflow checks the version, runs verification, packages x64 Windows builds, writes SHA-256 checksums and publishes a GitHub release.

Default GitHub installers are unsigned. Windows may warn about or block them, including on computers using Smart App Control. Do not tell users to disable security protections. Building from source is available; Microsoft Store distribution can remain an optional separately certified channel.

Store packaging remains available with `npm run package:store -w @clariprompt/desktop`. Maintainers must supply their own registered package identity and submit the update through Partner Center. Source availability does not automatically update the existing Store package, and the old listing must not claim personal-key support until a certified local build is published.

Preserve this project's notices and the Electron/Chromium notices in binary distributions. Use short CI artifact retention, standard runners and no paid cache/storage upgrades. Provider tests use mocks; CI contains no model or transcription secrets.
