# Moving from hosted ClariPrompt

The local release replaces ClariPrompt accounts and credit balances with a device-owned workspace and your own Anthropic/Deepgram accounts. Existing purchased credits do not become provider balance. The old hosted API is offline.

On first launch, the app records a local workspace marker. If the previous login identifies an existing local account directory, it reuses that directory without decrypting its expired session or contacting a server. If there is no usable login and exactly one former account directory, it reuses that directory. Otherwise it creates a separate local workspace and leaves all former directories intact. It never silently merges several accounts.

Keep a copy of your app data before upgrading. The workspace marker is `workspace.v1.json`; existing `account.json` and account directories are preserved. Use Settings → Data to export/import the common profile/history backup format. Multiple-account workspace selection is tracked on the roadmap; preserve those directories until a supported selection/import path is available.

Confirm call-participant disclosure again in the local release. Configure your own keys under Settings → AI providers, test the connections and choose models available to your account. Provider charges are yours.

Server-dependent booking pages, managed Google/Microsoft connections, scheduled email delivery and remote feedback are unavailable in this release. Existing local history and manually exported documents remain usable. Browser data remains tied to its original browser origin; export it before the old domain is retired. The desktop does not automatically read another browser's storage.
