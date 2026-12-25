# Settings visible lifecycle pass (26 Dec 2026)

Independent draft against c28d8ff5c5249312432fb601eda707644cb13651; no deployment.
The embedded PAGES JSON (all 13 signed CSS/body/script payloads, 446044 source characters) is byte-for-byte unchanged. Only the runtime bridge and surrounding shell lifecycle are changed.

## Observed work and correction

1. The appearance overview (page 05) mounted an unrelated desktop icon archive. Its hydrate05 and bindDesktopIconArchive/refreshEntries both queried the same eight real icon keys immediately; each getExistingKeys batch performs one readonly IndexedDB transaction with one getKey/count per key. It also constructed hidden edit controls, event listeners and editor markup. The actual overview never uses these status controls. Replace eager initialization with a one-time gate on the archive’s real active state; existing signed button and programmatic deep links both activate it. The first active opening fetches the real desktop catalog and restores metadata once. On subsequent opens, refresh metadata without re-fetching the catalog; on catalog failure, restore the existing signed rows' metadata and retain existing retry. Single-file, batch, cancel, restore, old fallback keys, owner filter, existing image constraints and original UI remain. No bitmap bytes are introduced into overview initialization.

2. The legacy sample meter scheduled a 2s interval although none of its six CPU/RAM/thread nodes exists in the current V9 page (the real diagnostic page has actual storage/PWA information). Retain its original behavior only when all actual old controls are present; current V9 registers no fake meter timer. No real diagnostics or functionality removed.

3. Existing per-host decorative pause was conditional on IntersectionObserver support; older engines without it left inactive snow/orbit/archive animations running. The same signed CSS pause gate now has an active-page fallback using existing currentIdx/inert, deck visibility, document visibility and pagehide/pageshow. IntersectionObserver-capable browsers retain their visible-fraction swipe behavior. Do not mutate unchanged host visibility flags. No visible animations globally disabled.

## Measured deterministic source replay

Used the exact original and candidate hydrate05 source, original initial refreshEntries call and candidate real lazy gate, with identical synthetic storage and unopened page. Actual baseline initial icon map contains 8 keys; no physical DB latency was measured.
| Operation at appearance overview entry | Original | Candidate |
|---|---:|---:|
| Icon metadata batches/readonly transactions (with available IDB) | 2 | 0 |
| Per-key getKey/count requests | 16 | 0 |
| Legacy fake meter intervals registered on V9 DOM | 1 | 0 |

The old timer wakes up to 30 times/minute while active JS timers are not throttled; candidate registers none. This is operation-count evidence, not measured physical milliseconds/FPS. The first real archive access still pays the necessary catalog and one metadata batch once. No claims of native speed or device acceptance.

Four deterministic source-driven tests passed: hidden metadata hydrate, opening/closing/deep-link activation, missing-IntersectionObserver fallback and unchanged writes, no retired timer without nodes. Source syntax checks passed and exact embedded signed payload equality checked. New built-page Chromium/WebKit test checks actual Settings directory taps, hidden editor and metadata count, real legacy icon status/restore, leave/re-enter/reopen, and visible versus hidden animations with old missing API simulated. Existing full icon archive and workbench/deep-link tests must remain green. Browser executable not available on prior managed computer; actual browser run not claimed. Formal full 95-point QA and physical mobile verification remain pending. Integrated batch increments SW once; no controller/production/QA changes here.
