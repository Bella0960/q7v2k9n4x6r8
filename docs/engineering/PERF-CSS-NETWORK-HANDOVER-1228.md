# Restore the stamped desktop stylesheet after a transient transport failure

Parent ae463ae575e9afeb1a4e48426c7360280f53da41. This isolates only resource recovery; no Apple status bar, icon, theme, layout or gesture change.

On an initial desktop document without an active Service Worker, one failed fetch of the current build's main CSS previously left the document unstyled. The new handler retries that same same-origin URL once after 350 ms. When the browser reports it is offline it waits for the online event instead. It will not substitute a different URL or release; it stops on a real HTTP error when the browser exposes a status and never loops. The Service Worker path uses the existing bounded transport retry only for a GET of active-release JS/CSS on a cache miss. Every response still verifies the requested release; non-GET, API, admin and account-guard paths are not added to this flow. A bona-fide HTTP response, including 401/403/409/503, is not retried by the SW.

Controlled local actual stylesheet requests and real taps, Chromium 158 (Android profile) and WPE WebKit 27.2 (iPhone profile), 390×844:
* For both engines on the old build: one first CSS request was aborted, no retry occurred, zero stylesheet rules were applied.
* For both engines on the new build: when the first request was aborted and the second succeeded, the same stamped URL was requested exactly twice, the actual CSS rules and normal three-page layout were restored, and a first touch opened chat.
* A permanent failure stopped after the second attempt and applied zero failed rules. A simulated offline flag held the attempt until an online event and then successfully restored the real CSS. An incorrect release token was never retried.
* Service Worker transport and release/authorization/cache guards, desktop network and stamping contracts passed 31/31. An actual old→new Service Worker upgrade preserved synthetic user records and rejected stale resources. Normal build safety passed 4/4.

The interrupted response is a test fixture, not a real iPhone network switch. Native Wi-Fi, DNS, carrier, TLS and response-body failures after response headers are not claimed as verified. No new backend, polling or API calls.
