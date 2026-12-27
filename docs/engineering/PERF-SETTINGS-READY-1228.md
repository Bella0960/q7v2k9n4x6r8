# R3 settings interaction readiness, isolated candidate

Base: adcf14ade48db26daa870c70898205122c4fdba3. Only product file changed: settings/settings.html. This candidate contains the settings transition fix extracted from the wider performance experiment; it does not import its chat, desktop, CSS, service worker, loader, build/transpiler or other changes.

The old directory and subpage became visible before the gesture lock expired. On a return, this left the user waiting for a 920 ms decorative timer even after the directory had been revealed. Release the lock in the reveal callback, include synchronous page mounting in the existing 180 ms reveal interval, and ignore callbacks belonging to an earlier transition. Existing CSS, visual timings, page mounts, focus restoration, input protection, account isolation, font controls and storage keys are preserved.

## Verified on local built pages

One 390×844 run with five actual subpage opens and returns per engine/revision. Time from click until mounted, not inert and ready for input, in milliseconds. p95 here is the largest of five samples, not a population estimate. Built app served on loopback, synthetic data, Android-profile Chromium headless shell 158 and iPhone-profile WPE WebKit 27.2. No real mobile hardware, no paid services.

| Engine | Entry p50 / p95: old → new | Return p50 / p95: old → new |
| --- | --- | --- |
| Chromium | 1002 / 1012 → 196 / 215 | 936 / 942 → 170 / 201 |
| WebKit | 260 / 411 → 209 / 381 | 929 / 938 → 208 / 238 |

On both engines the lock was still active at every observed reveal in the baseline (11/11). In the candidate it was already released at every reveal, including a rapid re-entry; no stale visual timer corrupted the next page. The same functional check passed on both engines at 360 and 768 px. The original installed-SW iOS entry-motion and touch flows passed, including true foreground motion, rapid 04 / 05 / 04, all 13 panels, vertical travel and cancellation. Existing hidden-work tests passed 6/6, including both browser engines. Existing API key long-press / mock diagnostics and six-width font-editor/import/account-isolation tests passed both engines. The normal build safety tests passed 4/4. No original tests removed or modified.

These results apply only to interaction readiness inside Settings. They do not establish site-wide performance, real iPhone Wi-Fi behavior or a production release. No formal publication was triggered here. Reverting this isolated change restores the former lock timing without any data migration.

Release integration: this isolated patch was subsequently rebased onto 67ffcfcbc4442912e674ba574628168246369e3b. Compared with the measured baseline above, that parent changed three group browser tests and their engineering note; its application source is identical. The group fixes are retained unchanged. The coordinator owns formal QA. No changes from the independent chat-frame experiment are included.
