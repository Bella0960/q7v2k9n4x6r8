// Keep the explicit manager label regression while honoring the latest blank-tap behavior.
import {runDesktopWallpaper} from './r4-desktop-wallpaper.browser.mjs';
await runDesktopWallpaper({labelOnly:true});
