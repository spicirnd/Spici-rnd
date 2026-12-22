# Fly High browser preview

Run `node --test tests/fly-high/core.test.mjs` from the repository root. Serve the existing public directory through Spici and open /fly-high/index.html over localhost or HTTPS. Test from the signed-in AI header before launch. No new dependencies or secrets.

## Capability boundaries

- Online chat starts off. Enabling it submits new unmatched commands and up to eight previous online messages to the existing temporary voice route. Use only its sanitized final reply for display and speech. Never execute remote instructions. Aborting cancels the client request. Provider-side cancellation and retention have not been verified.
- Dictation and read-aloud depend on browser services. Test recognition, playback, denial, interruption and code-switching on real devices for each locale. Direct Gemini Live stays disconnected pending [model verification](https://aistudio.google.com/docs/models) and a separate session adapter.
- Preview screen requires a user gesture and browser permission. JPEG frames stay in memory. Test sharing, revocation, hiding the tab, and Stop with synthetic content. The preview has no vision model.
- Guide highlights the first local control. Drive asks before each of up to five steps separated by “then”. WhatsApp draft handoff puts the number and message into a URL after confirmation. Sending remains manual. Background reads a reply while the browser permits playback. Hiding the tab releases mic and screen access. Stop cancels playback and clears the session. Optional theme and language preferences expire after seven days and are removed on next load or via Forget preferences.
- Before release, validate authenticated tool authorization, sensitive-action previews, revocation, audit redaction, deletion, abuse reporting and privacy disclosures. Keep unavailable capabilities disconnected until reviewed.

## Distribution gates

Android needs a signed APK/AAB, foreground microphone and capture lifecycle tests, disclosure and consent, Data Safety answers and store review. [Google Play accessibility policy](https://support.google.com/googleplay/android-developer/answer/10964491?hl=en) prohibits autonomous planning and execution via AccessibilityService. Keep that path disabled.

Validate native adapters and emergency stop on each target before producing a Windows MSI, Linux AppImage, signed and notarized macOS app or signed iOS build. Limit iOS controls to supported surfaces. The Windows prototype is unsigned. No installer or store submission is included.

## Windows prototype

Run .\native\fly-high\windows\build.ps1 from PowerShell on Windows with .NET Framework 4.x and System.Speech. The script prints the executable path. Launch manually for device testing. The standalone panel has no connection to the web session. Optional local en-US commands are guide, mute and stop. Guide requests one UI Automation control type and bounds after a three-second countdown. It skips password controls. Stop invalidates pending results. Double Esc requires panel focus. Test microphone denial, multiple DPI settings and accessible controls before distribution.

## Read-only planning endpoint

POST /api/fly-high/mcp is registered only when FLY_HIGH_MCP_ORIGIN is configured with an exact HTTPS origin (no trailing slash). Existing Spici sign-in, matching host and browser Origin are required. No credentials are bundled. The stateless [MCP HTTP transport](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) subset accepts initialize, ping, tools/list and tools/call for preview_actions with a command string. Results contain only allowlisted step IDs. No device execution or external IDE authorization is available. Verify against staging with authenticated and expired sessions before enabling.
