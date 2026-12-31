# Android test rehearsal

From this directory run `python -B rehearse.py OLD.apk NEW.apk PRIVATE_DIRECTORY --pin EXPECTED_TEST_CERT_SHA256`. This only runs signed test package preflight. Obtain the public certificate digest independently. Never use a commercial key here.

For installation append `--emulator emulator-5554` with the actual local serial. Use a fresh disposable Android emulator with WebView, no personal accounts, and authorized synthetic QA accounts only. No reinstall over a pre-existing app. The tool checks the package, signer, origin and version before ADB. The operator creates synthetic data and checks the UI at each prompt. Stop on any mismatch. Never type passwords into the terminal. It leaves the emulator intact. Only a completed run creates an owner-only receipt. A failed attempt requires another clean emulator. No device data, screenshots or UI text are collected. UID and first-install time are continuity checks and do not establish content retention.

Verify chat text and image bytes against a synthetic backup, role and mask IDs, selected mask, book and references, and settings before and after. Test logout, account isolation and foreground resume. Test disabled accounts and revocation separately. The old local-origin app requires a separate export and restore rehearsal. Never uninstall it or install the connected shell over it.

## Owner signing custody

Keep the commercial key in owner custody outside Git, CI, chat and build directories. For existing installations use the original identity and independently recorded certificate SHA-256. Keep two encrypted offline copies in separate locations. Keep access credentials separately in an owner-controlled password manager. Before release restore one copy in an isolated owner session, export only the public certificate, compare its SHA-256, sign an internal verification artifact locally and verify its signer. Record date, operator and pass/fail privately. Never substitute a temporary test key. Use delivery.py shell and sign as documented, verify the unsigned file digest independently, then verify the signed APK and retained release receipt. No distribution until physical device, authorization and data isolation have passed.

## Offline release checks
Run `python -B artifact_check.py DIST TEST.apk COMMERCIAL_UNSIGNED.apk` locally. Exit status is nonzero on review findings. Counts only. Checks selected file names, backend paths, literal patterns and APK entries. This cannot certify the absence of secrets or determine server access control. The pinned public Kokoro chunk exception is limited to one SHA-256 and one rule. Reassemble model-*.bin in numeric order and verify the full digest against scripts/prepare-builtin-voice-pack.mjs before reviewing a new model.

After account handoff bind commercial-cases.mjs to an isolated local Worker fixture. Each case needs a new synthetic database. The fixture supplies actual observed responses and audit counts. No fallback implementation, external URLs or production identities. Do not count the contract as passed until the real fixture runs.

## Compatibility evidence
- Image and book selection use the native file picker. Test single and multiple content URIs and cancellation on Android. Browser restore does not prove picker access.
- The backup page downloads Blob URLs. No native download sink has been verified. Preserve the old installation until a real readable export is confirmed.
- The music page uses MediaSession. Android pauses WebView on activity pause. Browser focus and simulated media actions cannot certify lock-screen playback.
- PWA push uses service worker events. The current shell has no native notification service or notification permission flow. Keep notification parity pending.
- Desktop inset CSS and adjustResize require physical keyboard, cutout, fullscreen return and wallpaper contrast checks.
