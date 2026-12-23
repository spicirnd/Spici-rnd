# Spici Fly High • Internal preview 5

These companions run independently. They do not sign in to Spici or control the web session. Use synthetic drafts on test devices. No production signing, store approval or release distribution is implied.

| Folder | What to test |
| --- | --- |
| Android | Version 0.3.0 for Android 12+. Use a fresh test profile for the temporarily signed debug APK. The AAB is unsigned. Check offline speech in each installed language and pause playback from the bubble. Switching apps should pause dictation by default. Opt in for one turn and test notification Stop. On another turn revoke notification access and verify listening ends without replacing the draft. |
| Windows | Unsigned per-user MSI 0.5.0. Test install and uninstall on an isolated account. Read a synthetic draft using an installed local voice. Check Guide, Dry-run and Drive · limited mode switches, Pause/Resume cancelling pending Guide actions, redacted recent action labels, Mute audio keeping the draft and Stop clearing it. Test double Escape and optional Global Stop (Ctrl+Alt+Shift+F10) from another window. Verify shortcut release when disabled. Guide requires a fresh selection after one action or 12 seconds. |
| Linux | x86-64 AppImage. Allow execution after extraction. Requires Python 3.9+ and Tk. Read-aloud requires eSpeak NG. Review an 800-character draft, check Dry-run/Guide mode switching, redacted recent action label, longer input staying editable, language switching and cancelling playback. |
| Apple | Source only. Generate the project from project.yml using XcodeGen on a Mac. The command dictionary is included; FlyHighLiveActivity.swift stays compile-gated behind FLY_HIGH_LIVE_ACTIVITY until a Widget Extension target is added. Review the bundle ID, choose your test team and run both targets in Xcode. Verify microphone denial, offline recognition availability, background cancellation and Stop. |
| TabGuide | Load this folder unpacked in a Chromium test profile. Activate it on a local test page. Try navigating buttons and fields, dismissing with double Escape and declining a skip request. Verify an obscured button cannot trigger a click. Remove the extension after testing. |

SHA256SUMS covers every payload file, excluding the checksum list itself. Verify the archive against an independently supplied checksum before opening it. Checksums alone do not identify the publisher.

Record build, operating system, language pack, steps, expected result, actual result and whether Stop released active capture. Exclude personal information, recordings and screenshots from issue reports. Treat microphone activity after Stop, an unconfirmed action or any private data exposure as a release blocker.
