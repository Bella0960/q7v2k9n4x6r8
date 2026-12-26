# MAO role push: application-owned preview vs platform sender attribution

Scope: independent draft based on the authenticated QA source c28d8ff5 (SW 332), no deployment, no real push, no model invocation, no new enrollment, no production configuration change.

## Findings and changes

- The existing manifest already declares `name` and `short_name` as `MAO`, is standalone, and uses the confirmed launcher-cat artwork. The legacy notification icon and local self-test label were inconsistent; both now use that confirmed cat icon, and the diagnostic title is MAO. Role notification title remains the role name (not a duplicate fake application-source title).
- The cloud server and service worker independently sanitize visible author/body text. The service worker also sanitizes the locally verified role name, without enabling the local preview option or trusting the server's role name. The sanitizer now removes encoded-looking fullwidth URL forms, IDN separators in ASCII hosts, zero-width obfuscation, arbitrary domain suffixes, emails, IPv4 and bracketed IPv6, localhost-with-port, private account identifiers, and unsafe controls. Normal CJK punctuation and emoji outside matched spans are preserved. No notification payload adds a URL, link, or iframe data; same-origin route is constructed internally on tap with account/role validation. This is an app-owned content policy, not a guarantee that a browser's own sender attribution disappears.
- Preview OFF, wrong account, disabled role, unavailable local preference, and opt-out still fail closed; diagnostic text stays generic. Existing lock-screen preview consent, role account binding, server leases, dedupe, and exact local inbox persistence/ACK are unchanged. Apple tab diagnostics now use the same Home Screen requirement as push enrollment. Permission denial copy no longer spells out the hostname. Local diagnostics distinguish browser context from standalone mode and explicitly require device verification, without claiming installation classification for a browser.
- Existing V9 04 actual settings entry keeps its original layout, and its existing preview row/expanded role panel explains the app-owned preview and installed path. The older dedicated cloud-push page's guide no longer describes stale static backend readiness as fact; it refers to live status.
- No native wrapper was added. The existing bundled-assets Android WebView APK does not have a notification permission/service for real remote push. An existing QA-only Digital Asset Links implementation is separately guarded by host hash and approved signing fingerprint; that route alone does not prove a signed TWA is installed or controls notification delivery.

## Device/platform acceptance

| Environment | What is supported/required | What MAO can and cannot guarantee |
|---|---|---|
| Android ordinary Chrome/Opera or a bookmark/shortcut | Browser-owned web notification permission if Web Push is implemented by that browser | App-generated title/body/icon are sanitized. Browser may independently show its origin; there is no web API to replace that security attribution. |
| Android installed WebAPK | Actual installed application from supporting browser, not only a home-screen shortcut; launch MAO from app icon and verify system notification attribution | Chromium describes delegation of notifications to the WebAPK so they look as if the WebAPK sent them. A general standalone flag does not prove that a WebAPK was minted or that this vendor's OS shows no origin. |
| iOS/iPadOS ordinary Safari tab | Web Push requires a Home Screen web app, available from iOS/iPadOS 16.4 | No false subscription or diagnostic registration. |
| iOS/iPadOS installed Home Screen Web App | Add to Home Screen and open as web app (newer Safari has the explicit Open as Web App toggle); grant notifications via user tap | Notifications integrate with OS like app notifications. Name may be affected by user-selected installed name and OS settings; exact source label and tap behavior must be checked on real devices. |

Official platform evidence:
- Notifications API Standard: https://notifications.spec.whatwg.org/ (notification has associated origin and app-supplied title/body; no developer control over the independently attributed sender).
- Chromium NotificationBuilderBase: https://chromium.googlesource.com/chromium/src/+/98bcd85e696b5a2b236e706204da0e9936d6e1b1/chrome/browser/notifications/android/java/src/org/chromium/chrome/browser/notifications/NotificationBuilderBase.java (system notification origin subtext).
- Chromium Android WebApp Architecture: https://chromium.googlesource.com/chromium/src/+/HEAD/components/webapps/docs/android_architecture.md (WebAPK and TWA architecture; notification delegation).
- Chromium Android Web App Identifiers: https://chromium.googlesource.com/chromium/src/+/main/components/webapps/docs/identifiers.md (manifest label vs web origin).
- WebKit Web Push for iOS/iPadOS: https://webkit.org/blog/13878/ (Home Screen and user gesture).
- WebKit Safari 26.0: https://webkit.org/blog/17333/ (Open as Web App setting).

## Evidence

2026-12-26: actual Node 24 executed exact source in an in-memory VM, splitting test file sections only because the read-only environment cannot stage a checkout. Results: 13/13 existing-plus-new cloud SW/inbox/builder tests; 7/7 client permission/subscription/diagnostic tests. The new 12-variant test verifies against both independent title/body paths and local preview, with real Unicode and no real transport. Existing atomic inbox tests confirm wrong-account/corrupt/failed writes never ACK; no weakening. All changed JS/ESM syntax checked. Browser test additions use the existing dual-engine synthetic Android Chrome, Android installed, iPhone Safari tab/installed and iPad installed permission fixture, and existing actual V9 Settings 04 browser test to exercise the diagnostic control and collapsed guidance. Browser engine tests have not been run locally: managed filesystem is read-only (Chromium launch EROFS on temporary artifacts); local Playwright WebKit binaries are absent. Full official verification and independent application-version receipt are therefore required before QA.

Do not report Android/iOS physical lock-screen attribution or true remote transport as verified based on these simulated results. The customer's previous successful receipt is evidence only for that real device/test. To complete the user's exact no-URL acceptance, test an authorized real role message on their actual installed Android MAO and iPhone/iPad Home Screen MAO, verify source line and title/body separately, then tap into the same authenticated role. Real test outside an authorized device must not be initiated.
