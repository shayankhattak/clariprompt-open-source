# Third-party software

ClariPrompt uses third-party software under its respective licenses. Apache-2.0 applies to ClariPrompt's own code; it does not replace dependency licenses.

Direct runtime dependencies include React and React DOM (MIT), Zod (MIT), pdf-lib (MIT), the pinned Anthropic TypeScript SDK (Apache-2.0), ws (MIT), and electron-updater (MIT). Development and packaging use TypeScript (Apache-2.0), esbuild (MIT), ESLint (MIT), and electron-builder (MIT). Review the exact installed package's LICENSE and NOTICE files when changing versions.

Electron is distributed under MIT and includes Chromium, Node.js and additional components under their own licenses. Keep the Electron distribution's LICENSE and LICENSES.chromium.html files with distributed binaries. Node.js and bundled dependencies retain their own notices.

The source package-lock.json identifies the precise dependency tree. Binary packaging must preserve required bundled notices; these short descriptions are not substitutes for those license texts.

The build generates `dist/THIRD_PARTY_LICENSES.txt` from bundled packages' license files. The standardwebhooks 1.1.1 npm package omits its license file, so its MIT text is preserved under `third_party/`, sourced from https://github.com/standard-webhooks/standard-webhooks/blob/main/libraries/javascript/LICENSE.

lazy-val 1.0.5 also omits a license file. A version-pinned MIT notice with its package-declared author attribution is preserved under `third_party/`; project: https://github.com/develar/lazy-val. Its license and attribution are also recorded by https://doc.dataiku.com/dss/11/thirdparty/launcher/mac.html.
