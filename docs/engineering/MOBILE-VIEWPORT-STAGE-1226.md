# Mobile shell / safe-area focus pass, 26 Dec 2026

Base source: c28d8ff5c5249312432fb601eda707644cb13651. This is a reversible draft, not a deployment or signed QA acceptance.

## Defects and scope

- The desktop parent stage still had a 100dvh/min-height independent of the actual measured .phone. At 600–768px the tablet rule also explicitly required min-height:100dvh. This allows the stage/document to be taller than the actual visible area and can move the dock/root independently. The desktop document only now gives the root, stage and phone the same measured, unobstructed viewport height; existing home-page inner scrolling, horizontal pager and saved layout are unchanged. Existing Apple fixed-shell lock now includes the existing tablet range. No shared global scroll lock added to independent apps.
- The safe-area script created two DOM probes, read computed style twice and wrote two CSS properties per visualViewport resize, even when insets were unchanged. New code reads both in one probe, batches resize events to one frame, writes only changed values, and retains synchronous initial safe-area/height setup.
- A keyboard can reduce visualViewport less than the old 26% threshold; even innerHeight can shrink on older Android. A focused editable control (including the settings shadow host) prevents shell shrink when the physical width is unchanged and the last measured viewport loses >72 CSS px. Normal toolbar changes and rotations still update; pinch zoom is not a toolbar update. Old engines without visualViewport now get a measured innerHeight fallback. Existing page-specific editing layer still manages its own visible viewport.

## Verification

Deterministic replay against the exact base JavaScript and candidate: 40 same-frame pairs of window + visualViewport resize events, unchanged insets:
| count | old | new |
|---|---:|---:|
| probe insertion |80|1|
| getComputedStyle calls |80|1|
| unchanged root style writes |80|0|

These are instrumented JS/DOM calls, not real-device timings or guaranteed frame-rate improvements. Local deterministic checks passed normal toolbar shrink/restore, partial keyboard, shrinking innerHeight, shadow-hosted focus, legacy no-visualViewport, rotation and pinch zoom. JS syntax checked. New tests/safe-area-resize-coalescing.test.mjs captures behavior.

Actual built-page test tests/desktop-stage-visual-viewport.browser.test.mjs verifies both Chromium and WebKit with 360/375/390/393/412/430/600/768 CSS px; normal/short toolbar/restored heights, stage and phone bounds, dock visibility, root lock, genuine inner scrolling and horizontal pager. The existing settings rename test retains its previous 300px reduction and adds a 180px real focused edit check (same shell, independently repositioned panel) to all original sizes.

Local managed computer's Playwright package is present but Chromium executable and Playwright WebKit browser are absent. These browser tests are prepared, not claimed executed; formal full QA runner must run both engines. Physical Android/iPhone/iPad native browser toolbars and keyboard are not verified. No virtual/physical performance time or score claimed; do not release until full mandated 95/100 acceptance. No production, controller or QA deployment changes made. The final integration must increment SW/cache revision once for the complete batch.
