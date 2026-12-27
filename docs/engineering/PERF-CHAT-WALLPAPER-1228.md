# Scoped conversation wallpaper: one read on return

Candidate parent: 67ffcfcbc4442912e674ba574628168246369e3b. Isolates a subset of the prior performance experiment on the same product source as the paired baseline. No font, conversation UI, desktop, signature, cache migration or site-wide build changes.

On the selected R21 conversation route only, start one account-bound read as the wallpaper store finishes loading. Consume the result only if the owning scope, role, route and revision still match. On returning from conversation settings, the R4 renderer owns the background: R3 no longer independently asks for the same image. Keep its original fallback when the R4 route is not installed. Preserve legacy storage fallback, global workbench background versus per-conversation override and dimming; clear stale role-owned inline styles at a real owner switch. Keep the original upload encoder and its quality/size unchanged. A late save doesn't apply a result or navigate the new conversation after an owner change.

## Observations from two built versions

Loopback web app; Android-profile headless Chromium 158 and iPhone-profile WPE WebKit 27.2. Three alternating baseline/candidate rounds, two synthetic role IDs per round, six samples per version per engine. Start in Settings, open the conversation with an actual stored wallpaper, wait for image decode and two frames, enter settings and return, upload an actual 1800×2400 PNG via file chooser, verify the saved 1200×1600 pixels. Nearest-rank p50 / p95 below; here p95 is the six-sample maximum, not an estimate for all devices.

| Engine | First scoped read (ms) | Background applied (ms) | Decoded + two frames (ms) | Reads on each return |
| --- | --- | --- | --- | --- |
| Chromium | 321/505 → 138/195 | 371/541 → 341/539 | 421/638 → 394/624 | 2 → 1 |
| WebKit | 730/1273 → 331/1069 | 856/1368 → 647/1338 | 1056/1614 → 774/1529 | 2 → 1 |

The raw 24 observations are in PERF-CHAT-WALLPAPER-1228.ndjson. Caution: on this shared host the upload-to-readback Chrome p95 ranged from 284 to 383 ms; its encoder did not change. No blanket claim for upload or full app speed.

## Isolation and existing behavior

The new delayed-read test held A's real saved pixels, switched to B using the app's formal contacts entry, then released A. B remained visible. Two authenticated synthetic account scopes in the same browser context had the same role IDs and different image bytes; switching and switching back preserved each owner's exact background. Both engines passed. Existing settings global versus role-specific background, 24% default wash and explicit workbench dim: 10/10 on each engine. Other six local background-picker/scope/legacy migration tests passed, including actual file selection, reset, no accidental picker on blank taps and legacy migration races. Build safety 4/4.

This addresses conversation background readiness, not the system lock screen, every screen transition, or complete real-device validation. No production changes, fee-bearing APIs or real personal photos.
