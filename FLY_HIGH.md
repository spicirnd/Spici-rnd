# Fly High browser preview

Run `node --test tests/fly-high/core.test.mjs` from the repository root. Serve the existing public directory through Spici and open /fly-high/index.html over localhost or HTTPS. Test from the signed-in AI header before launch. No new dependencies or secrets.

## Capability boundaries

- Online chat starts off. Enabling it submits new unmatched commands and up to eight previous online messages to the existing temporary voice route. Use only its sanitized final reply for display and speech. Never execute remote instructions. Aborting cancels the client request. Provider-side cancellation and retention have not been verified.
- Dictation and read-aloud depend on browser services. Test recognition, playback, denial, interruption and code-switching on real devices for each locale. Direct Gemini Live stays disconnected pending [model verification](https://aistudio.google.com/docs/models) and a separate session adapter.
- Preview screen requires a user gesture and browser permission. JPEG frames stay in memory. Test sharing, revocation, hiding the tab, and Stop with synthetic content. The preview has no vision model.
- Guide highlights local controls. Drive confirms individual theme, screen preview and WhatsApp Web requests. No contact access, sending, native input, background work, MCP or persistent memory is connected.
- Before release, validate authenticated tool authorization, sensitive-action previews, revocation, audit redaction, deletion, abuse reporting and privacy disclosures. Keep unavailable capabilities disconnected until reviewed.

## Distribution gates

Android needs a signed APK/AAB, foreground microphone and capture lifecycle tests, disclosure and consent, Data Safety answers and store review. [Google Play accessibility policy](https://support.google.com/googleplay/android-developer/answer/10964491?hl=en) prohibits autonomous planning and execution via AccessibilityService. Keep that path disabled.

Validate native adapters and emergency stop on each target before producing a Windows MSI, Linux AppImage, signed and notarized macOS app or signed iOS build. Limit iOS controls to supported surfaces. No native build or store submission is included.
