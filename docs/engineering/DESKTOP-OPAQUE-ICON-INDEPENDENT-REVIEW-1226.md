# Desktop icon compositor review — not accepted for release

2026-12-26. Source under review: a43d72685ba4a3e66e873c71892866425808c5ae. Stock-wallpaper-only draft: ec73fcf53e295ac917fe91d14a76ed6e266b0c5e. No deployment. Review disposition: hold, not an Android or iOS wide performance claim.

- The candidate touches only desktop icon CSS and a root attribute derived from the existing, scoped appearance settings. Classic opaque stock tile only. Opacity, custom background, glass theme, inline artwork and clean-mode semantics remain independent. The narrower draft also excludes the real data-home-wallpaper=custom state while a saved wallpaper is active.
- Same built files throughout each A/B comparison: the local asset fixture supplied the exact previous desktop/js/script.js to arm A; B served the candidate file. The same stylesheet was loaded in both cases; A did not set the selector attribute. Tests asserted the actual classic scene had 31 versus 0 blur filters and identical opaque RGB(201,201,201) fill. Synthetic isolated accounts, fresh browser processes/contexts, same 80 roles and two 3000-message histories, no live external requests, service workers disabled. Linux x86_64, Chromium 158 Android Pixel 7 emulation at 4x CPU slowdown; WPE WebKit 27.2 iPhone 13 emulation. Not physical devices.
- Each full journey tapped settings, returned to desktop, opened the actual chat list and r0/r1/r0 in turn, checked the expected role and last message, and scrolled 40 frames in the second conversation. The original perf/mobile-interaction.mjs definition of readyMs was retained. Browser automation, renderer startup and the CI host can influence these synthetic wall-clock measurements.

## Chromium: adjacent shared-host A/B observations (candidate a43d726)

|Ordered run|Settings ready ms|Desktop return ready ms|Return longest task ms|Return worst of 3 frames ms|List ready ms|Median room ready ms|
|---|---:|---:|---:|---:|---:|---:|
|1 A|948|925|217|17|934|1643|
|2 B|817|637|191|14|862|1715|
|3 B|2785|4781|1478|31|2660|4300|
|4 A|1785|1242|202|18|1346|2284|
|5 B|1558|2988|365|18|2175|2269|
|6 A|950|1275|207|18|1034|3509|

Another team benchmark was active. All observations retained; these are not used to dismiss or establish a regression.

## Reserved-window confirmation (narrow draft ec73fcf)

No other team browser or build ran during the reserved window 05:17:19–05:18:45 UTC. The exact draft build's postbuild checks passed 4/4. A/B here had the same default white stock desktop, so this selector narrowing must not be mistaken for a change to that measured case.

|Observation|Baseline A|Narrow B|
|---|---:|---:|
|Full journey settings ready (B tested first)|551|1649|
|Return ready / longest task|678 / 261|788 / 173|
|Chat list ready|672|586|
|Three room opens, in order|2752 / 2222 / 2137|1671 / 1106 / 966|
|Scroll p95 ms|46|40.5|

Four additional independent process/context launches only measured the first settings tap, in order **A 664 / B 1410 / B 1047 / A 696 ms**. Per launch longest reported task: 299 / 311 / 455 / 277 ms. This does not prove a universal root cause, but the direction repeats without concurrent workloads; do not accept the observed settings cost as noise. The room metric did not reproduce the claimed earlier slowdown in this pair.

## WebKit and visual verification

- In an independent desktop journey, immediate return ready was 1530 → 2262 ms, but the *next three frames* were [47036,39,22] → [96,20,16] ms. Return including those frames was 48650 → 2403 ms. The following chat-list tap in this pair was 928 → 2490 ms. Thus the reproducible gain is the removal of the return rendering stall, not a general faster-open claim. These desktop journeys ran on the shared host. A cheap backdrop opacity(1) alternative still had a 9134 ms return frame and was discarded.
- Original-sized 134×131 Chromium stock chat icon: of 17,554 pixels, 248 changed by >4/255 on any channel, entirely at the inner glyph antialiasing (119) or outside perimeter (129); other pixels differed by at most one and equal solid-fill pixels by zero. Repeated same-arm screenshots were identical. The geometry and glyph did not change, but do not call it pixel-identical. Original a43d726 on a real saved high-contrast wallpaper had 289 such pixels. WPE's plain/wallpaper captures were pixel-identical.
- On the narrowed ec73fcf draft **actual saved custom wallpaper**, not merely mocked CSS, produced identical previous/new PNG bytes in both engines. Short SHA-256 prefixes for the paired PNGs: Chromium 754e6d4e0bc2effea5, WebKit 165a494b0dad149a3b. Both engines passed five settings cases including real save/clear and immediate style update. On synthetic accounts the real store retained A's translucent uploaded PNG across switching to B (which had no image), returning to A, switching themes, and restoring the icon. The actual chat input accepted typing with focus. WebKit's additional existing native-touch editor test verified all four original styles, saved original color samples and size. None of these tests used physical mobile keyboards.

Future experiment (not part of this draft): scope the optimization by a verified navigation phase (returning from an in-app page), not by user agent. Preserve the cold-launch scene; test repeated return → settings loops rather than only startup. Do not modify a release queue based on this report.

## Final experiment: returning from a known child only — stop

No runtime changes were committed or released. We served one exact, separately rebuilt ec73fcf snapshot to local loopback using the same synthetic fixture. Arm A served the old desktop JS; D served a temporary change in the JS and home router only, no extra storage, timer or user-agent test. Cold launch and reload were unarmed. A standard navigation from a same-origin path matching a desktop tile armed the existing stock-only rule; a persisted pageshow could only arm via the existing pending app launch. The real desktop tile click removed the transient attribute immediately before navigation. The saved custom wallpaper / inline artwork exclusions remained the ones above. Checks explicitly asserted the genuine settings → home referrer, the selected scene's computed filter, and a restored flag at the following pagehide. The BFCache-specific fallback was not separately exercised or accepted.

No other scheduled team benchmark ran in the reserved environment. Log each trip as cold desktop → actual settings → desktop → same settings, with the same role dataset, original animation, real touch, and earlier defined readyMs. On Chromium (Android emulation), ordered independent launches:

|Run|Cold settings ready ms|Return ready ms|Hot settings ready ms|
|---|---:|---:|---:|
|1 A|621|512|368|
|2 D|469|495|843|
|3 D|606|511|561|
|4 A|1247|1569|714|
|5 D|1374|1427|937|
|6 A|579|648|457|
|7 A|1141|1574|1046|
|8 D|687|715|507|

D vs A, four adjacent hot pairs: **+475, −153, +480, −539 ms**. Cold medians A 881 / D 646.5 ms; hot medians A 585.5 / D 702 ms. No consistent direction or proof of a universal regression. Equally, reproducible no-cost behavior was not established; two pairs had roughly half a second of additional wait on the second settings tap. Hot longest-task medians A 65 / D 75 ms. The original product already had an expensive WebKit hot route:

|WPE iPhone emulation|Cold ready|Return ready|Next 3 frame intervals|Return through 3 frames|Hot settings ready|Hot frame gap|
|---|---:|---:|---|---:|---:|---:|
|A|497|933|32649 / 22 / 16|33640|54210|53956|
|D|659|817|406 / 20 / 13|1271|55114|54914|

The D return improvement is real in this simulator, but it did not cure the next approximately 55-second settings wait. This **does not prove** that D moved the stall: baseline A also stalled in the hot settings route. Do not describe the result as a device-wide improvement. There was no physical-device validation. The narrowed wallpaper pixel and scoped functional evidence above belonged to the preceding selector-only experiment; no new visual acceptance is claimed for this rejected routing experiment. The original UI and release queue remain unchanged. Stop iterating on this blur strategy; profile the baseline's second settings navigation rather than adding more desktop flags.
