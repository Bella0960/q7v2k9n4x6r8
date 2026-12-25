package com.maomao.directlaunch.qa;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationManagerCompat;
import com.google.androidbrowserhelper.trusted.DelegationService;

/**
 * Called only via the official TWA provider delegation token and existing
 * signed QA association. Do not register a WebView Javascript interface or
 * an ordinary exported BroadcastReceiver for this operation.
 */
public final class MaoNotificationDelegationService extends DelegationService {
    private static final String CHANNEL_ID = "mao_role_messages";
    private static final String CHANNEL_LABEL = "角色消息";

    private NotificationManager manager() { return getSystemService(NotificationManager.class); }

    private boolean permitted() {
        NotificationManager nm = manager();
        if (nm == null || !NotificationManagerCompat.from(this).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT >= 33 &&
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL_ID, CHANNEL_LABEL,
                    NotificationManager.IMPORTANCE_DEFAULT));
            NotificationChannel channel = nm.getNotificationChannel(CHANNEL_ID);
            return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
        }
        return true;
    }

    @Override public boolean onAreNotificationsEnabled(@NonNull String ignored) {
        return permitted();
    }

    @Override public boolean onNotifyNotificationWithChannel(@NonNull String platformTag,
            int platformId, @NonNull Notification incoming, @NonNull String ignored) {
        if (!permitted()) return false;
        Bundle extras = incoming.extras;
        if (extras == null || incoming.contentIntent == null) return false;
        String title = MaoNotificationText.clean(extras.getCharSequence(Notification.EXTRA_TITLE), 48, "角色消息");
        String text = MaoNotificationText.clean(extras.getCharSequence(Notification.EXTRA_TEXT), 120, "打开查看新消息");

        // Rebuild, rather than recovering the browser builder: that could retain
        // its origin subtext, extras, custom view, publicVersion and grouping.
        Notification.Builder clean = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(this, CHANNEL_ID) : new Notification.Builder(this);
        clean.setSmallIcon(R.drawable.ic_mao_notice)
                .setContentTitle(title).setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setContentIntent(incoming.contentIntent)
                .setDeleteIntent(incoming.deleteIntent)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setAutoCancel(true).setOnlyAlertOnce(true);
        if (Build.VERSION.SDK_INT < 26) clean.setPriority(Notification.PRIORITY_DEFAULT);
        // Stable tag/id is supplied by the authenticated browser and allows
        // inherited onCancelNotification to work. No tag or URL is displayed.
        if (!permitted()) return false;
        try { manager().notify(platformTag, platformId, clean.build()); return true; }
        catch (SecurityException revoked) { return false; }
    }
}
