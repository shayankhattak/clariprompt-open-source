# Privacy and provider costs

ClariPrompt's local desktop release requires no ClariPrompt account or server. Profiles, imported documents, transcripts and history are stored in the app's local data directory. Device backups are your responsibility. App data is not automatically synchronized between devices.

AI features send the relevant profile, conversation context, selected document content and any explicitly requested screen image directly to Anthropic. Transcription sends captured microphone or selected call audio directly to Deepgram while listening. Provider processing, retention and charges are governed by your own provider agreements and account settings. Web search, when enabled, can incur additional provider usage.

API keys stay in the desktop main process. Choose operating-system-encrypted persistence or session-only storage in Settings → AI providers. Session keys disappear when the process ends. Keys are excluded from profile/history exports. Removing a key cancels active provider operations but does not revoke the key at the provider; revoke it in your provider account if needed.

ClariPrompt does not upload app telemetry or operate a shared AI proxy. Manual update checks contact GitHub. Opening project, issue or Store links contacts those services. Optional Slack or webhook exports send the content you select to the destinations you configure.

Before recording or transcribing, tell other participants and obtain any required permission. Keep the app's recording indicators visible. Review AI suggestions before using them. Do not publish private conversations or keys in GitHub issues.

The original hosted service has been retired. Old Store packages that require that service must be updated or replaced with a local release. This document describes the local release, not the former SaaS service or its historical records.
