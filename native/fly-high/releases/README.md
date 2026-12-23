# Spici Fly High • Internal preview

These companions run independently. They do not sign in to Spici or control the web session. Use synthetic drafts on test devices. No production signing, store approval or release distribution is implied.

| Folder | What to test |
| --- | --- |
| Android | Use the debug APK on Android 12 or later. The AAB is unsigned. Check permission denial, a typed draft, offline read-aloud, and one dictation turn in each installed language. Confirm Pause keeps the draft and Stop clears it. Test notification Stop with another app visible. |
| Windows | Unsigned per-user MSI. On an isolated Windows test account check install, launch, Guide pointer, Stop, double Escape and uninstall. Use a harmless local test window. A control can receive focus or scroll only after you request it. |
| Linux | x86-64 AppImage. Allow execution in the file properties after extraction. Requires Python 3 and Tk. Read-aloud requires eSpeak NG. Verify the panel opens, reads a test draft and cancels playback. |
| Apple | Source only. Generate the project from project.yml using XcodeGen on a Mac. The command dictionary is included. Review the bundle ID, choose your test team and run both targets in Xcode. Verify microphone denial, offline recognition availability, background cancellation and Stop. |
| TabGuide | Load this folder unpacked in a Chromium test profile. On a regular test page, select the toolbar action. Try navigating buttons and fields, dismissing with double Escape and declining a skip request. Remove the extension after testing. |

SHA256SUMS covers every payload file, excluding the checksum list itself. Verify the archive against an independently supplied checksum before opening it. Checksums alone do not identify the publisher.

Record build, operating system, language pack, steps, expected result, actual result and whether Stop released active capture. Exclude personal information, recordings and screenshots from issue reports. Treat microphone activity after Stop, an unconfirmed action or any private data exposure as a release blocker.
