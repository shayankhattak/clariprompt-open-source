# Security

The supported security target is the latest published release. Use GitHub's **Security → Report a vulnerability** feature for private reports. If private reporting is unavailable, open an issue asking for a private reporting channel without disclosing exploit details or sensitive data.

Include the affected version, reproduction steps, impact and a minimal example using synthetic data. Never send provider keys, private transcripts, recordings or real user databases.

Provider credentials belong in the desktop main process, encrypted with the operating system's credential protection or kept only in memory for the session. An unavailable secure store must never cause plaintext persistence. Settings views, exports, logs and error reports must not return keys.

IPC operations must validate the sending frame and their inputs. Provider destinations are fixed by the adapter; renderer-supplied URLs must not receive credentials. Preserve context isolation, sandboxing and disabled Node integration in windows.

Provider-key revocation is performed in the provider's own account. Removing a local key prevents future app use but does not revoke the key at the provider. Local encryption does not protect against malware already running as the same OS user.
