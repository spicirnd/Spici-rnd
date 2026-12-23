# Spici Fly High • Internal preview 2

These companions run independently. They do not sign in to Spici or control the web session. Use synthetic drafts on test devices. No production signing, store approval or release distribution is implied.

| Folder | What to test |
| --- | --- |
| Android | Debug APK for Android 12+ and unsigned AAB. This build retains version 0.2.0 and uses a temporary signing key. Use a fresh test profile. Check permission denial and offline speech in each installed language. Switching apps should pause dictation by default. Opt in for one turn, switch apps, use notification Stop and confirm that the draft clears and the next turn defaults to foreground only. |
| Windows | Unsigned per-user MSI 0.3.0. Check install, launch, language selection, Guide pointer, double Escape and uninstall on an isolated account. Enable Global Stop and press Ctrl+Alt+Shift+F10 from a harmless second window during Guide. Confirm cancellation and verify the shortcut is released when disabled. |
| Linux | x86-64 AppImage. Allow execution after extraction. Requires Python 3.9+ and Tk. Read-aloud requires eSpeak NG. Review an 800-character draft, check that longer input stays editable, switch languages and cancel playback. |
| Apple | Source only. Generate the project from project.yml using XcodeGen on a Mac. The command dictionary is included. Review the bundle ID, choose your test team and run both targets in Xcode. Verify microphone denial, offline recognition availability, background cancellation and Stop. |
| TabGuide | Load this folder unpacked in a Chromium test profile. Activate it on a local test page. Try navigating buttons and fields, dismissing with double Escape and declining a skip request. Verify an obscured button cannot trigger a click. Remove the extension after testing. |

SHA256SUMS covers every payload file, excluding the checksum list itself. Verify the archive against an independently supplied checksum before opening it. Checksums alone do not identify the publisher.

Record build, operating system, language pack, steps, expected result, actual result and whether Stop released active capture. Exclude personal information, recordings and screenshots from issue reports. Treat microphone activity after Stop, an unconfirmed action or any private data exposure as a release blocker.
