# Fly High browser preview

In the Spici AI menu, choose **Spici Fly High** for the dashboard or **Floating controls** for the compact overlay. Home accepts text immediately. Ctrl + Space toggles the command bar. Tasks contains the mode selector, session note, video search, screen preview and WhatsApp draft. Activity exports action labels only. Esc stops and clears the browser session. The opt-in “Hey Fly High” listener uses browser speech recognition for one task and ends when the tab is hidden.

Run `node --test tests/fly-high/core.test.mjs tests/fly-high/live.test.mjs tests/fly-high/platform.test.mjs tests/fly-high/assist.test.mjs` from the repository root. Serve the existing public directory through Spici and open /fly-high/index.html over localhost or HTTPS. Test from the signed-in AI header before launch. No new dependencies or secrets.

## Capability boundaries

- Online chat starts off. Enabling it submits new unmatched commands and up to eight previous online messages to the existing temporary voice route. Use only its sanitized final reply for display and speech. Never execute remote instructions. Aborting cancels the client request. Provider-side cancellation and retention have not been verified.
- Dictation and read-aloud depend on browser services. Test recognition, playback, denial, interruption and code-switching on real devices for each locale. Direct voice defaults off. FLY_HIGH_LIVE=1 registers the HTTPS readiness check behind existing sign-in. The adapter uses the existing token endpoint and only accepts [catalogued models](https://aistudio.google.com/docs/models) gemini-4-live and gemini-3.8-live. This flag gates the Fly High UI only. Existing Spici token and chat access policies are unchanged. Verify ephemeral token shape, supported account models, spoken relay, quota, network recovery and immediate cancellation in staging before enabling.
- Preview screen requires a user gesture and browser permission. JPEG frames stay in memory. Test sharing, revocation, hiding the tab, and Stop with synthetic content. Guide outlines the last changed area on a 32 × 18 sample grid. The optional screen help feature freezes one image and releases capture before asking for approval.
- Guide highlights each local control on request. Drive asks before each of up to five steps separated by “then”. WhatsApp draft handoff puts the number and message into a URL after confirmation. Sending remains manual. Background can finish one approved chat request or read the last reply while the browser permits it. Hiding the tab always stops screen capture. Voice ends too, except when an explicitly opened floating Live panel remains visible. Stop cancels playback and clears the session. Optional theme and language preferences expire after seven days and are removed on next load or via Forget preferences.
- Before release, validate authenticated tool authorization, sensitive-action previews, revocation, audit redaction, deletion, abuse reporting and privacy disclosures. Keep unavailable capabilities disconnected until reviewed.

## Distribution gates

Android needs release signing, foreground microphone and capture lifecycle tests, disclosure and consent, Data Safety answers and store review. [Google Play accessibility policy](https://support.google.com/googleplay/android-developer/answer/10964491?hl=en) prohibits autonomous planning and execution via AccessibilityService. Keep that path disabled.

Validate native adapters and emergency stop on each target before producing a Windows MSI, Linux AppImage, signed and notarized macOS app or signed iOS build. Limit iOS controls to supported surfaces. The Windows prototype is unsigned. The unsigned MSI preview targets one Windows user. WiX ICE91 reflects the intentional per-user install path. Install, upgrade, uninstall and signing remain untested. No store submission was made.

## Windows prototype

Run `.\native\fly-high\windows\build.ps1` in Windows PowerShell with .NET Framework 4.x and System.Speech. Launch the executable it prints. Ctrl + Space toggles the draggable bar while Fly High is running. If the shortcut is taken, use it inside the app. The optional localhost bridge does not share the web session. Double Esc in either window stops the session. Settings offers Ctrl + Alt + Shift + F10 for emergency Stop from another app.

Use an installed English, Telugu or Hindi recognizer for Guide, Mute and Stop. English also supports “Hey Fly High” and the commands listed under Voice. Read aloud uses an installed voice and disables microphone capture. Mute preserves the note. Playback accepts up to 800 characters. Stop clears the note, command fields and activity.

In Tasks choose a mode and then Guide pointer. Move to another app within three seconds. Guide skips password, disabled, offscreen and same-process controls. Drive offers one focus, downward scroll or confirmed button click for 12 seconds. It rechecks eligibility and bounds. Click also verifies the original point and Windows Invoke support. Stop invalidates pending results but cannot undo a call already accepted by Windows. Test microphone denial, DPI changes and accessible controls before distribution.

## Read-only planning endpoint

POST /api/fly-high/mcp is registered only when FLY_HIGH_MCP_ORIGIN is configured with an exact HTTPS origin (no trailing slash). Existing Spici sign-in, matching host and browser Origin are required. The stateless [MCP HTTP transport](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) accepts initialize, ping, tools/list and tools/call for preview_actions. Verify authenticated and expired sessions on staging before enabling.

Enabling online chat on HTTPS starts tool discovery without sending a draft or command. If discovery succeeds, enter “change theme then open whatsapp” and select Check steps with Spici MCP. Only approved commands go to the endpoint. The browser rejects a different sequence and requires review before continuing. Drive still confirms each action.

### Optional local editor preview

The same planner can run as a [stdio server](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) in an editor. It uses the local command dictionary only. No network listener, login, browser session or device permissions are involved. To generate the configuration snippet from the repository root in PowerShell, run

```powershell
@{mcpServers=@{'spici-fly-high'=@{command=(Get-Command node.exe).Source;args=@((Resolve-Path 'src/fly-high/mcp.js').Path)}}} | ConvertTo-Json -Depth 5
```

Use the resulting entry in the chosen client's [Claude Code](https://code.claude.com/docs/en/mcp) or [Cursor](https://cursor.com/docs/context/mcp) configuration. No client settings were changed. The local process and HTTP handshake were tested with `node --test tests/fly-high/mcp.test.mjs` using synthetic commands and a simulated session guard. Real editor connections and production credentials were not used.

## Packaging

From the repository root run .\native\fly-high\windows\package.ps1 -WixBin <WiX-3.14.1-directory> -OutputDirectory <empty-directory> with real directory paths. The MSI contains the standalone panel only. It does not start automatically. The browser manifest is scoped to /fly-high/ and requires connectivity.

## Data disclosure worksheet for release review

| Feature | Data flow | Revocation or retention |
| --- | --- | --- |
| Chat | Text and up to eight history entries to Spici and configured providers | Clear chat removes local history. Server and provider retention require verification. |
| Live voice | Microphone audio to Google. Model questions and recent history to Spici. Replies returned to Google for speech. | Mute, Stop, mode changes or closing the voice panel end Live. A hidden tab retains Live only with a visible floating panel. No recording stored by this client. |
| Screen | Local preview and motion bounds. Optional review shares one JPEG and question with Spici and Google. | Stop, freeze or hide the tab to release capture. Discard clears the still. Sharing cannot be retracted. |
| Draft handoff | Recipient and draft in a WhatsApp URL after confirmation | Clear chat removes local fields. External browser history and recipient service are separate. |
| Preferences | Language and theme only, stored on request | Seven-day expiry checked on load. Forget preferences removes them immediately. |

Before external testing verify provider terms, retention and training settings, publish reviewed privacy and service terms, test account deletion and data export, verify incoming safety reports and moderation procedures and validate store disclosures. Do not label any provider flow as local-only. The temporary Android toolchain is outside the repository. Apple signing is unavailable on this host. No native Android, Apple or Linux release has been validated.

## Android companion preview

The isolated project at native/fly-high/android targets Android 12 and later. Use JDK 17, Gradle 8.11.1, Node 20 and a licensed Android SDK with platform 36 and build tools 35.0.0. From the repository root run:

~~~powershell
gradle -p native/fly-high/android :app:assembleDebug :app:bundleRelease
~~~

The release bundle is unsigned. The build exports a subset of the browser commands to a local asset. No network, overlay, contact, screen or accessibility permission is declared. On-device recognition requires a compatible recognizer and installed language pack. Starting a turn requires a visible activity, notifications and microphone permission. The foreground service requests one turn and cancels after 30 seconds or on Stop. Switching apps pauses the turn unless the user opted in for that turn. A one-second monitoring loop checks microphone access and the notification. The service checks again before accepting results. No automatic restart. Transcript text stays in memory until replaced, cleared or the process exits. The notification opens the panel, pauses the turn or stops and clears it. The draggable control is confined to the app. Resume requires another explicit tap.

Before release test permission denial and revocation, missing language packs, notification stop, background transitions, device lock, rapid restarts and task removal on supported devices. Review [microphone foreground-service requirements](https://developer.android.com/develop/background-work/services/fgs/service-types) and [on-device speech limitations](https://developer.android.com/reference/android/speech/SpeechRecognizer). The APK passed signature and alignment verification. Google bundletool validated the unsigned AAB. Neither has been tested on an Android device.

## Desktop tab guide

Load native/fly-high/tab-guide as an unpacked Chromium extension on a test profile. On a regular HTTP or HTTPS page, select its toolbar icon. Choose a role and use Show, Next or Previous. Each request scans up to 250 eligible controls per category in the top document. No form values, site text or screen images leave the tab. In Skip ad mode the guide can click an enabled native button within the viewport with a matching label after explicit confirmation. It rejects form buttons, conflicting accessible names, obstruction at any of nine sample points, changed bounds after confirmation and controls that become disabled. No automatic skipping or field filling. It closes on Stop, double Esc, toolbar toggle, tab hiding, page exit or two minutes. The [activeTab grant](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) is managed by the browser independently of this cleanup. Protected pages, cross-origin frames and closed shadow roots are unsupported.

The Windows, Android and tab companions run independently. None inherits Spici credentials. The Linux archive is built but untested on Linux. Apple signing and builds remain outstanding.

## Linux x86-64 preview

The local AppImage includes the Python panel, icon, desktop entry and command dictionary. It needs Python 3.9+ with Tk. Optional eSpeak NG reads drafts from standard input. The panel has no microphone or online connection. Read-aloud can be stopped with Mute, Pause, Stop or double Escape in the panel. Pause cancels speech. Resume permits another playback request.

For packaging, supply the [type-2 x86-64 runtime](https://github.com/AppImage/type2-runtime/releases/tag/continuous) pinned by SHA-256 in package.py and a directory containing PySquashfsImage 0.9.0. The continuous release can change. Check the upstream checksum before reviewing a new pin. From the repository root, with the PowerShell variables pointing at those files, run

~~~powershell
python -B native/fly-high/linux/package.py $runtime $newAppImage $readerDirectory
python -B tests/fly-high/companion_test.py
~~~

The packaging check independently reads back all four files and verifies the launcher's executable bit. Test on an x86-64 Linux desktop with execute permission, both normal and extract-and-run modes, optional speech installed and missing, and window manager pinning. The hidden Tk smoke test on Windows cannot establish Linux compatibility.

## Apple source preview

From native/fly-high/apple run the following with Node and XcodeGen on a Mac.

~~~powershell
node ../commands.mjs commands.json
xcodegen generate
~~~

Open the generated project in Xcode. Review the provisional bundle identifier, set the signing team and supply original app icons before archiving. Test both targets, permissions, language availability, timeout, switching apps and Stop with VoiceOver. The shared SwiftUI panel requests one on-device speech turn at a time. When [on-device recognition](https://developer.apple.com/documentation/speech/sfspeechrecognizer/supportsondevicerecognition) is unavailable, typed drafts remain available. Only foreground in-app controls are implemented. No universal overlay, cross-app control or Live Activity is included.

## Web safety and account checks

The user reviews a report before submission. Only the category and entered report text go to the existing feedback service, which links the account when signed in. Reports remain after local Stop. Verify moderator access, escalation, retention and deletion with test accounts before release. The privacy summary and preview terms in the web UI are not final legal documents. The standalone Android companion has no account creation or AI generation. Reassess disclosures when connecting it to the web agent. Confirm an external deletion-request path where required by [Google Play account deletion rules](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en).

## Optional planning, screen guidance and translation

The assist routes are absent unless FLY_HIGH_ASSIST_ORIGIN specifies the exact HTTPS origin without a trailing slash and the existing Gemini key is available. No configuration was enabled. Sign in and opt into online chat to check availability. Each approved request uses the existing text quota. Check the configured provider tier and authorization before enabling in staging. Live [model](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) responses and quota consumption were simulated in tests.

The service submits only the approved request to Google, never the prior conversation or recipient field. It emits progress and at most five validated suggestions. Suggestions require review, then per-step confirmation in Drive. Screen guidance only annotates the frozen image. Translation requires separate acceptance before changing the draft. The tab retains up to 20 action labels and times in memory until Stop or Clear. No durable audit store is configured.

## Android artifact verification

The command-line preview build uses JDK 17, Android platform 36, Build Tools 35.0.0 and [bundletool](https://github.com/google/bundletool/releases/tag/1.18.3). Pass the directories containing the JDK, android.jar, aapt2.exe and the full path of the bundletool JAR respectively. The script requires an output path without existing artifacts.

~~~powershell
.\native\fly-high\android\package.ps1 -Jdk $jdk -Platform $platform -Tools $tools -Bundletool $bundletool -OutputDirectory $newDirectory
~~~

Each build uses a fresh debug key. It cannot update an APK signed with another key. Use the APK only for isolated testing. The unsigned AAB needs a managed upload key before Play submission. The Gradle release path has not been verified.

### Android 0.3.0 preview

The portable build takes version 0.3.0 (3) from app/build.gradle. The debug APK passed signature and alignment checks and bundletool validated the unsigned AAB. Neither package was installed. Confirm on a device that the bubble shows offline read-aloud, Pause interrupts playback, each background grant expires, and notification loss stops a live turn.

Run `python -B tests/fly-high/verify_android.py native/fly-high/android/out/0.3.0` to compare the notices and command map against source and check the packaged launcher icon. The [Play review draft](native/fly-high/android/PLAY_REVIEW.md) identifies outstanding evidence and submission requirements.

## Local preview verification

### Preview 4 evidence and limits

| Area | Local evidence | Remaining release checks |
| --- | --- | --- |
| Voice, planning and tools | 20 focused Node tests across core, Live, assist, MCP and platform. Synthetic planner tests cover timeout and disconnect during quota checks and provider requests. Late results cannot publish steps. Cancellation does not reverse quota accounting. | Test actual HTTPS sign-in, session expiry, tool permissions, configured Gemini models and multilingual interruption on staging. |
| Browser | Five Edge fixtures cover navigation, synthetic audio and screen input, draft controls, tab-guide registration and simulated skip decisions. | Test physical media, toolbar activation and assistive technology. External messages remain manual. |
| Windows | Hidden forms verified UI Automation self-target rejection, selection expiry, single use and shortcut release. English recognition was emulated. The synthesizer produced a WAV in memory. Editing, switching the playback language and Stop interrupted playback. Stop also cleared undo history. | Install and uninstall, exercise approved focus and scroll in another test app, test microphones and other language packs. |
| Android | APK and AAB archive checks passed. Notification and microphone conditions were simulated in Java. | Check actual foreground-service timing, permission revocation, battery restrictions and notification controls. Resolve the Play review draft before distribution. |
| Linux and Apple | Four companion tests ran on Windows. AppImage archive contents were checked. Apple source passed syntax parsing and command-map checks. | Run on Linux with Tk and eSpeak NG. Build both Apple targets in Xcode and verify audio sessions, accessibility, signing and device behavior. |

Preview 4 is for internal testing. The native companions are independent of the web agent. Cross-app control beyond the scoped adapters, system-wide mobile overlays, persistent background conversations and saved personal memory remain unavailable.

Run `powershell.exe -NoProfile -NonInteractive -STA -File .\tests\fly-high\verify_windows.ps1` on Windows with the per-user MSI at native/fly-high/windows/out/0.4.0/SpiciFlyHigh-Preview.msi. The hidden panel check covers extraction, initial microphone state, a pending Guide countdown, Stop, double Escape and eight target-eligibility combinations. It does not install the MSI or interact with live accessibility targets.

Run `python -B native/fly-high/releases/package.py` after building the platform previews. The local ZIP at native/fly-high/releases/out/Spici-Fly-High-preview-5.zip includes the Android 0.3.0 APK and unsigned AAB, Windows 0.5.0 unsigned MSI (Guide, Dry-run, Drive · limited, Pause/Resume, redacted action history), Linux x86-64 AppImage (Dry-run/Guide mode, redacted history), Apple sources with generated commands and compile-gated FlyHighLiveActivity.swift, unpacked tab guide, Android notices, device test instructions and SHA-256 manifest. assist.js adds allowlisted transient model fallback (gemini-3.5-flash-lite → gemini-2.5-flash-lite, configurable to gemini-3.8-flash), strict payload bounds and optional redacted audit hooks. Packaging verifies integrity only. No release key, user configuration or web server is included.

## WhatsApp draft controls

Use “draft message”, “వాట్సాప్ సందేశం” or “व्हाट्सएप संदेश” to open the editor. In a supported secure top-level browser, the [Contact Picker](https://developer.chrome.com/docs/capabilities/web-apis/contact-picker) requests only telephone numbers for one selected contact. Choose an international number or enter it manually. Draft dictation uses browser speech recognition and stays separate from online chat. Translation sends the approved text only. Drive requires another confirmation to open WhatsApp with the recipient and draft. The user sends manually. A link can remain in browser history after local clearing.

Run `node tests/fly-high/draft-browser.mjs` with Edge installed on Windows. The loopback test substitutes synthetic contacts, dictation and handoff. Verify OS picker permissions, language recognition and WhatsApp app switching on actual devices before release.

## Live language and floating controls

When Live is enabled, Follow language uses the current voice tool’s English, Telugu or Hindi language hint. The selected language is the fallback. Turn off Follow language to keep the selection fixed. Live microphone captions are temporary and clear on interruption, completion or Stop. A 30-second limit cancels a stalled answer.

On browsers with [Document Picture-in-Picture](https://developer.chrome.com/docs/web-platform/document-picture-in-picture), start Live and choose Float live voice controls. The panel shows microphone state and offers Mute, Pause and Stop. Closing or hiding the panel ends Live. No new session starts automatically. Normal browser permission and lifecycle restrictions apply. Escape stops the session when either browser window has focus.

The synthetic checks cover PCM frame size, multilingual turn hints, interruption, late answers, split commands and panel revocation. The Edge fixture uses a simulated window and voice service. Real provider playback, OS window visibility, browser suspension and microphone indicators still require device validation.

## Background reply verification

Choose Background, enable online chat, enter a question and review the confirmation. A refusal keeps the text in the input and sends nothing. Approval allows this single question and the normal recent chat history to go to the existing Spici voice chat route. No app control is authorized. The task releases screen capture, reports progress in the page and tab title, and stays silent until Read last reply is selected.

Cancel task, Pause, Stop, changing modes, revoking online chat or leaving the page aborts the browser request. The timeout is two minutes of browser timer operation. A frozen browser can delay it. No automatic retries or durable background jobs are created. Client cancellation cannot guarantee that provider processing stops.

Reply notifications require an explicit tap and browser permission. Only a generic completion notice appears, never the question or response. Returning dismisses the notice. Stop resets the app preference, but the OS permission remains under browser control. On browsers without [desktop notification support](https://developer.mozilla.org/en-US/docs/Web/API/Notification/Notification), use the tab title and page status.

The Edge fixture simulates page visibility, completion, notification delivery, refusal, delayed results, Pause and Stop. Verify real browser throttling and permission behavior on each target before launch.

## Local media and privacy checks

Run `node tests/fly-high/media-browser.mjs` with Edge installed. This loopback fixture denies device capture, routes a generated tone through the actual AudioWorklet and streams a generated canvas through the screen preview. It checks PCM frame size, suppression of duplicate JPEGs, changed-frame decoding and track release. The socket and provider are simulated.

For one-image assistance, freeze the local preview and select Cover private areas. Select tiles by keyboard or pointer to overwrite the corresponding pixels in the frozen copy. Finish editing, review the entire image and question, then choose whether to share. Discard the image if unsure. The mask does not detect sensitive content automatically, alter the source application or redact question text. Stop clears the copy. The Edge draft fixture decodes the outgoing test JPEG and verifies both covered and uncovered pixels before checking Stop cleanup.
