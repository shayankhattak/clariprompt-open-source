# Dependency review — 9 December 2026

The local release updates ws to 8.23.1 and electron-builder to 26.18.1. Overrides pin patched minimatch 11.0.10, glob 14.0.6 for compatible consumers, cross-spawn 7.1.1 and tar 8.0.2. Node.js 24 or later is required. The real packaging-library API checks and desktop acceptance must pass after these changes.

The online audit after these patches reported no high or critical advisories. Ten moderate findings remained in the legacy packaging dependency chain, rooted in glob's handling of absolute ignore patterns when a checkout path contains braces. These are build dependencies, not the shipped AI or speech implementation. Packaging rejects checkout paths containing braces, and stages only explicit compiled code, assets and license files before invoking the packager.

Do not use `npm audit fix --force` to downgrade the packager merely to silence these findings. Reassess the affected call paths when upstream fixes are available. CI and release jobs run an online audit that fails for high or critical findings; advisory status can change after this record.

Provider tests and the Electron acceptance run use mocks. A real provider account, physical audio hardware and Store certification were not exercised by those checks.
