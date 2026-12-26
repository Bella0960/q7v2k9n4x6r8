# Settings re-entry: segmenting the pre-existing WPE stall

Diagnostic only, actual baseline db4d529fb7c1f547205af68c81e380633bf7c3d8 (postbuild 4/4). No product, asset, release or workflow change. This is a different investigation from the rejected desktop CSS trial: the original desktop JS and CSS were used here.

One synthetic journey per engine: unchanged built app/data, local account-ready Worker fixture, real touch on desktop Settings → return by settings title → tap Settings again. Fresh Chromium 158 / Pixel 7 profile with 4x CPU throttle and WPE 27.2 / iPhone 13 profile without CPU throttle, 390×844. Not Android/iOS hardware. External calls blocked; no paid services. Prior baseline hot WPE readings independently observed approximately 54 seconds before these diagnostic observers were installed.

|Engine/entry|HTML first/last byte|Title appears in DOM|DOMContentLoaded end / load end|1st rAF callback|1st callback observing visible title|App ready after source touch|
|---|---:|---:|---:|---:|---:|---:|
|Chromium cold|26 / 28|696|1877 / 1884|639|699|1392|
|Chromium hot|22 / 23|746|1556 / 1562|690|761|1047|
|WPE cold|32 / 40|229|843 / 886|718|718|851|
|WPE hot|16 / 21|135|251 / 268|53125|53125|53163|

Times in ms. All but the last column are relative to the target document's navigation time origin. “App ready” retains the older benchmark's definition of the first target-ready check followed by a frame, relative to source pointerdown. A rAF callback establishes browser frame scheduling, not proof of the time an actual physical display presented pixels.

**Inside the hot WebKit wait:**
- Source pointerdown → actual click: 6 ms. Relative to the host starting the tap action, the action acknowledged at 56 ms, the document network request was observed at 57 ms and the document response at 76 ms (200). A visible-title locator was satisfied at 268 ms on that host clock; that is not proof of display presentation.
- Relative to navigation, document-init at 29 ms, account scripts at 94/96, font loader at 99, title inserted at 135, settings v9 bridge loaded at 225, settings r3 sections/subpages loaded at 244/248. DOM interactive at 249, DOMContentLoaded at 251, load and nonpersisted pageshow at 268. No visibility change. Identity refresh at roughly 30 s completed in single-digit ms and was not a navigation blocker.
- First five frame callbacks at **53125, 53152, 53163, 53179, 53195 ms**. During the wait a 250 ms JavaScript timer continued to fire; 211 callbacks by collection, maximum gap 255 ms. A single continuously blocking 53 s settings business-JS task, delayed main HTML or unfinished DOM parsing does not fit these observations.
- During 52.871 s of host sampling, summed child WPE web-content CPU rose from 4410 to 10069 ticks, equivalent to **56.59 CPU seconds** (100 ticks/s). MiniBrowser rose by 9 ticks and the network process by 5. Aggregate web-content CPU does not identify a particular thread, element, or whether work came from a prior page; there is no compositor call-stack or physical iPhone trace.

**Disposition.** This run localizes the long interval to first-frame callback delivery in the WPE rendering environment, while the document, settings scripts and main JavaScript timers were already responsive. It does not isolate a faulty product function, CSS element, driver or Apple device behavior. Do not adjust the accepted UI or add a user-agent switch based on this evidence. For a reported real device slowdown the most informative next evidence would be a Safari capture of the same cold/return/hot sequence, including content loading and frame presentation. Stop this scoped experiment; no implementation candidate or deployment.
