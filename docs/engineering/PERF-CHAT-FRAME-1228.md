# Chat list first-tap reliability and frame work

This isolated fix does not include the experimental site-wide performance branch. The baseline is adcf14ade48db26daa870c70898205122c4fdba3. The subsequent 67ffcfcbc4442912e674ba574628168246369e3b parent preserves the identical baseline application code and adds the corrected group test fixtures.

## Reproduced and corrected

* Under a delayed deferred script, R34 can show a clickable return-to-desktop button at readyState interactive before DOMContentLoaded. The old listener did not yet exist: tapping the actual button showed the internal mockup fallback and stayed on the list. Register only the R34 desktop-return handler as soon as its existing bridge executes. Still use the same target and event; keep R21 timings and appearance unchanged.
* Re-entering conversation rows removed an animation class, synchronously read each row's offsetWidth, then added the class back. Clear the old class off-screen and reapply the original animation on re-entry. Emit the same read/unread labels with their markup, avoiding the second accessibility pass. Closing swipes now touches only open rows.
* Every composer input previously resampled the stream and its visible anchor, including a binary search over row rectangles. Save draft text synchronously as before. Reuse per-owner geometry at the identical scroll offset only while the stream is unchanged; invalidate it on stream mutations, media load, font/viewport/stream resize or scroll. Also check pending mutations and synchronous scroll changes that precede notification. An explicit save still measures a fresh anchor. No storage schema or account key changed.

## Built app, synthetic data, loopback only

Android-profile Chromium headless 158 and iPhone-profile WPE WebKit 27.2. A genuinely deferred request was held at the same point with both builds. With the old build the first touch stayed on /chat/v21/home.html on both engines. With the candidate the same first touch navigated to /index.html before the deferred resource was released.

A 30-contact list scrolled to the end and back. Both engines observed 17 forced row offsetWidth reads in the old build and zero in the new one, without losing row re-entry effects. For 32 consecutive input events, the history geometry sampler ran 32 times before and once after. Each draft was already persisted when its event returned. Both engines preserved the first visible message and exact offset on an immediate scroll-then-edit; reload restored the draft, and a different role received no draft. The probe also verifies escaped names, read/unread semantics and closing active swipe controls.

The existing 800-message role/group entry, older-history scroll, search result, restore and same-name isolation tests passed both engines. The delayed search tests with an intercepted 350 ms resource, real workbench home custom labels/layout/reset at six widths and default layout all passed both engines. Normal build safety: 4/4.

The deterministic improvements above are not a claim that every list scroll, every four typed letters or the full app meets a real-device latency budget. Shared-host cold/warm timing was noisy, and an early desktop-to-chat tap was separately observed to stall on a warm Android run; it is not resolved by this chat-only change. Production, formal QA, real phone hardware, real personal data and paid models were not used.
