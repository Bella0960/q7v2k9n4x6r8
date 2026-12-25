# R21 outgoing history append optimization (independent draft, 2026-12-26)

Base: c28d8ff5c5249312432fb601eda707644cb13651. No deployment or production change.

The canonical ChatHistoryAtomic transaction already verifies the committed history. Seven call sites ignored the history array returned by appendMessages but still called the old default that reparsed the full history after every atomic write. They now use its existing skipRenderRead option. The outgoing local card and poke paths now request the existing exact-prefix incremental renderer; this path falls back to the full renderer if prior storage bytes, owner, account, history list, selection or render window no longer match. The caller still follows the newest row as before. Data, visual style, interaction and real provider call policy are unchanged.

Isolated V8 comparison of the actual appendMessages function with a no-op synthetic successful atomic transaction, same randomly unmodified synthetic history payload; 10 warm-ups, 21 batches of 25 iterations, elapsed millisecond clock resolution. This measures only the eliminated redundant read/parse, not atomic persistence itself or mobile screen response.
| History rows | old extra reads / 535 | new extra reads / 535 | old median / p95 ms per call | new median / p95 ms per call |
|---:|---:|---:|---:|---:|
|500|535|0|0.24 / 0.36|below measurement resolution|
|3000|535|0|1.04 / 1.40|below measurement resolution|

Independent repeat on the actual cloud Node process with performance.now(), 50 warm-ups and 250 individual samples per row count, same successful synthetic transaction: 500 rows old median 0.242 ms / p95 2.099 ms, new median 0.000445 ms / p95 0.000762 ms; 3000 rows old 1.987 / 9.870 ms, new 0.001032 / 0.001421 ms; old extra reads 300, new 0 in each group. These are deliberately isolated measurements, not UI/device times.

Both updated source and new browser test pass JS syntax validation only. No actual browser or phone timing claimed. New test uses original R21 gift menu and composer with synthetic history (500 / 3000), actual atomic local write, row identity, reload, canonical prefix and same-name other-role isolation in Chromium and WebKit. It prints same-workload click-to-next-frame timing and history reads. Run against built baseline with BASELINE=1 DIST=older-dist node --test tests/chat-outgoing-append-perf.browser.test.mjs, then against built candidate with DIST=dist and BASELINE unset. Full release runner and physical Android/iOS tests remain outstanding. SW version must be reconciled against actual latest release on integration; this isolated draft does not increase it.
