# Notification privacy QA prototype — not an APK delivery

This is a separate, manual-only prototype; existing Android WebView application,
current PWA, the real server-side message generator and its outbox are unchanged.
Do not publish, re-arm the founder one-shot, or enable ordinary Web Push in
unverified devices. This prototype is not accepted or deployed.

Chrome adds the source origin to its native notification. A WebAPK or TWA may
delegate the notification, but attribution alone does not establish absence of
origin subtext (including expanded and public/lock-screen notifications). The
native TWA service creates a new Notification from verified browser-provided
title and body alone, with MAO app label and an internal browser click intent.
No external URL, origin metadata, publicVersion or custom views are copied.
It accepts the official TWA authenticated service binder only.

- Preserve the existing QA package `com.maomao.directlaunch.qa` and its existing
  host-hash and certificate proof. The prior launcher was reported to exit on
  vivo. Never ship this prototype before reproducing successful launch.
- No host, key, certificate private material, cloud token or user data in Git.
  A signed build requires the original signing key in its authorized private
  environment; an ephemeral debug key does not match the existing association.
- Manual toolchain: AGP 8.10.2 / Gradle 8.11.1 / Java 17 / platform 36; separate
  app module, official Apache-2.0 Android Browser Helper 2.8.0. Supply the
  approved QA origin, host hash and verified higher version through environment
  variables only. Do not run automated APK publication; validate certificate
  association and actual device launch before a private test.
- All browser/device pairs retain the real in-app outbox and account/role
  isolation. Do not run the normal role-notification dispatcher for a browser
  that still displays its origin. TWA requires a supported trusted provider:
  its blocked fallback is deliberate. A vendor-native transport is a distinct
  later option, not implemented here; free and GMS availability must be
  verified per provider. Do not claim this prototype makes every browser
  directly receive URL-free system notifications.
- iPhone/iPad: iOS 16.4+ installed home-screen web app, explicit permission;
  newer iOS supports allowing third-party browsers to add a home-screen app.
  Manifest label MAO is in the preceding candidate. User does not need Android
  APK on Apple devices. Older browser tab or unsupported mode remains in-app.
- Physical checklist: vivo/Chrome WebAPK, Chrome via approved TWA, vivo/Opera
  and other Android browsers with/without trusted provider, iPhone Safari and
  another iOS browser's installed app. Check notification center, collapsed,
  expanded and lockscreen with app permission on/off; MAO + role title + body,
  no domain, no duplicate, click opens correct account/role, revoke/logout
  blocks later disclosure. Use synthetic fixed preview first, no real role
  generation or repeat push without consent. If actual WebAPK wins, prefer it
  without forcing the new package. Preserve existing user data at all times.

References: official Android TrustedWebActivityService, Google Android Browser
Helper notification-delegation demo, WebKit iOS/iPadOS home-screen Web Push.
The text sanitizer's JVM test can be run from the repository root using
`java android/qa-notification-delegation/tests/CheckText.java`.
Native service compilation and device OS display are pending; a JVM test is
not proof of notification delivery. Do not merge into the queued web QA release.
