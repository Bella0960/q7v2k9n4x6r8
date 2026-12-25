package com.maomao.directlaunch.qa;
import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.TwaLauncher;

/** No fallback to an ordinary Custom Tab when the device cannot delegate. */
public final class MaoPrivateLauncher extends LauncherActivity {
    @Override protected TwaLauncher.FallbackStrategy getFallbackStrategy() {
        return TwaLauncher.getBlockedDialogFallbackStrategy(null);
    }
}
