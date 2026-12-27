# R34 chat-list payload specialization

Base: 957c14aeb055a46df55a7e4e987db6d1f071bc01. This changes the build of chat/v21/home.html only, plus two public app-shell asset precache entries. No product HTML, CSS, live chat source or helper source is hand-forked. Development still uses the two original files.

The list executes the R34 branch of chat-v21-bridge and chat-v21-p0; both also shipped very large installers for an entirely separate document (R21 message detail). The build finds the actual top-level installer via the canonical helper's parsed syntax tree. It emits a small sibling for the list, removing only the detail-only installer body and marking the specialized document as not R21. If the expected wrapper or declarations change, if installR21 is referenced except by a call under if(isR21), or if dynamic scope is introduced outside it, the build fails instead of emitting a potentially broken specialization. The original scripts remain present at their original URLs and bytes and are selected by message detail. Both helpers still resolve dynamic child clients from the same directory and release. The new public aliases are added to APP_SHELL with their usual version guard, not to the root/account BUILD_CORE_ASSETS allowlist. No change to private routes, authorization, payment, storage formats or caches holding user media.

## Actual bytes / timings, local synthetic fixtures

The two original built files total 447,990 bytes (gzip: 99,475 bytes). The actual specialized files total 88,427 bytes (gzip: 22,702 bytes). This saves 359,563 bytes uncompressed, or 76,773 bytes under this gzip configuration, on a cold list fetch. The full detail scripts are bit-identical across the compared builds. Optional installation prefetch gains the two small aliases; no compressed-byte reduction for the *whole* install is claimed.

Each paired test created 30 synthetic conversations, then tapped the real desktop shortcut and waited for a visible first role row. Chromium headless 158 and WPE WebKit 27.2 are browser simulations, not hardware Safari/vivo. No private data or paid service. The assets emitted to the page were the same in both timing passes; the final SW registration change uses the dedicated static app shell and was separately checked with an actual installed SW offline.

| Profile | Paired n per build | p50/p95 cold chat list, ms | p50/p95 warm, ms |
|---|---:|---|---|
| Chromium 4× CPU; 120 ms latency; 500,000 bytes/s down | 5 | 2418/2997 → 1635/1853 | 606/983 → 634/792 |
| WebKit unthrottled loopback | 5 | 465/669 → 536/643 | 163/293 → 161/194 |
| Chromium 4×; actual gzip of the 2 files, 100 ms initial delay and 2048 bytes per 20 ms per helper | 4 | 1158/1387 → 731/789 | not measured |
| WebKit; same controlled gzip delivery | 4 | 1116/1183 → 534/684 | not measured |

Small-sample nearest-rank p95 here is a sample maximum. Local-gzip only constrains these two real responses, not the entire internet. Natural WebKit cold p50 and Chromium warm p50 did not improve in all runs. This supports a narrower conclusion: the list no longer fetches the unused detail installer, and constrained first entry improved substantially on both tested engines. It is not proof of a universal or physical-device latency bound. All raw paired samples retained alongside this report.

## Regression

Normal build safety 4/4. The focused source guard, build/asset contracts, old-release mismatches, failure propagation, account/asset separation and SW stamp tests passed 24/24. On both browser engines: observed exact-release lightweight scripts once on the list and never the heavy equivalents; created an actual two-role group through the existing UI; entered full R21 with the original two helpers; successfully read the two version-matched assets with the browser set offline after service-worker activation. Existing delayed archive search (400 ms resource hold), 800-row role/group chat histories, draft/anchor restoration, account isolation, and six-width workbench controls, CSS round trip and default reset all passed. No old assertion was removed or relaxed. Raw and built entry paths both remain supported. No production or formal QA request made by this branch.
