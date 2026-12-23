# Google Play review draft

Only the standalone Android app, version 0.3.0 (3), package io.spici.flyhigh, is covered here. Verify the developer identity, support mailbox and distribution rights before submitting. The browser agent has different capabilities and data flows.

## Store listing

**Spici Fly High Preview**

Dictate, edit and hear short drafts in English, Telugu and Hindi.

Start a voice turn, speak and review the draft on your phone. Each turn ends when recognition finishes or the app requests a stop after 30 seconds. Leaving the app pauses dictation by default. To continue while switching apps, select the background option before each turn. Use the notification to pause or stop. The floating control stays inside Fly High.

Type or edit up to 800 characters. Choose a language and tap Read aloud to listen. Dictation needs a compatible on-device recognizer. Read-aloud needs a matching offline voice. You can keep typing if speech support is unavailable.

Stop and clear erases the draft. Copy text you want to keep before you finish. Fly High does not require an account or send messages.

## Data safety worksheet

| Item | Proposed declaration and evidence to confirm |
| --- | --- |
| Microphone and voice | User starts one turn. Android on-device recognition only. Confirm behavior in airplane mode and with a missing language pack. |
| Draft text | Held in process memory. The user can edit, clear or copy it. Read aloud passes text to an installed speech engine. Verify service behavior, including third-party engines, before finalizing any no-collection or no-sharing declaration. |
| Accounts | No account creation, sign-in or connection to the Spici backend. Reassess deletion requirements before connecting accounts. |
| Device access | No internet, overlay, contacts, accessibility or screen capture permissions. No advertising, analytics or crash reporting SDK. Verify final merged manifest and dependencies again before submission. |
| Support | The preview displays the support address. Confirm correspondence handling and retention with the mailbox owner. Never request raw voice samples or private drafts in reports. |

The [Data safety guidance](https://support.google.com/googleplay/android-developer/answer/10787469?hl=en) applies to the actual distributed build. The [User Data policy](https://support.google.com/googleplay/android-developer/answer/10144311?hl=en) requires an accessible privacy policy. Review the bundled [privacy policy](../../../public/fly-high/android-privacy.txt) and [terms](../../../public/fly-high/android-terms.txt). Publish the approved policy at a public, stable URL and verify it without signing in before entering it in Play Console.

## Microphone foreground service declaration

The user initiates a single dictation turn from the visible activity. Deferring it would miss speech. The microphone service posts a notification with Pause and Stop. Each turn requires separate consent to continue when the activity leaves the foreground. The service checks microphone permission, notification access and the active notification once per second and before accepting results. It requests cancellation if these checks fail. Test actual timing and provider behavior on devices. There is no full-screen intent.

Record a demonstration on a real test device for the [foreground service declaration](https://support.google.com/googleplay/android-developer/answer/13392821?hl=en). Show permission prompts, a synthetic draft, switching apps, the microphone indicator, notification controls and the indicator disappearing. Repeat with denial, revocation and timeout. Verify the in-app stop path, large fonts, TalkBack, rotation, locked screen and each supported language.

## Release gates

- Use an owner-approved upload key and Play App Signing. The debug APK uses an ephemeral test key. Never submit the unsigned preview or reuse the debug identity.
- Confirm target API requirements at submission, content rating, audience, screenshots, store icon and developer contact. Make screenshots from the tested build.
- Run device and Play pre-launch checks, review Android vitals and investigate crashes without recording drafts. Verify rollbacks and upgrades on the release track before production.
- Capture review evidence for speech providers, permissions and data flows. Reassess AI reporting before adding generative responses to Android.
