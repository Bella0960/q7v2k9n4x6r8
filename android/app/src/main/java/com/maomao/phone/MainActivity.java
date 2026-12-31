package com.maomao.phone;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import androidx.webkit.WebResourceErrorCompat;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Button;

import androidx.annotation.Nullable;
import android.content.pm.ApplicationInfo;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.util.Collections;
import androidx.webkit.WebViewClientCompat;

import java.util.ArrayList;
import java.util.List;

public final class MainActivity extends Activity {
    private static final int REQUEST_MICROPHONE = 4201;
    private static final int REQUEST_FILE_PICKER = 4202;
    private ShellPolicy policy;
    private FrameLayout container;
    private View fullScreen;
    private WebChromeClient.CustomViewCallback fullScreenCallback;
    private Button retry;
    private int topInset;
    private boolean desktop;
    private boolean pickerActive;
    private boolean micActive;

    private WebView webView;
    private PermissionRequest pendingWebPermission;
    private ValueCallback<Uri[]> pendingFileCallback;


    @Override
    protected void onCreate(@Nullable Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureSystemBars();

        policy = new ShellPolicy(getPackageName(),
                (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        container = new FrameLayout(this);
        webView = new WebView(this);
        // 透明 WebView + edge-to-edge：网页底色/壁纸可以自然延伸到系统状态栏下方。
        webView.setBackgroundColor(Color.TRANSPARENT);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                // shouldOverrideUrlLoading is not called for POST navigations.
                if (!request.isForMainFrame() || policy.allows(request.getUrl().toString())) return null;
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                        Collections.singletonMap("Cache-Control", "no-store"),
                        new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                cancelPending();
                leaveFullScreen();
                desktop = false;
                retry.setVisibility(View.GONE);
                fitDesktop();
                if (!policy.allows(url)) {
                    view.stopLoading();
                    showRetry();
                }
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                if (!policy.allows(url) || !policy.allows(view.getUrl())
                        || retry.getVisibility() == View.VISIBLE) return;
                desktop = policy.desktop(url);
                fitDesktop();
                view.setVisibility(View.VISIBLE);
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (desktop && policy.desktop(url)) fitDesktop();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceErrorCompat error) {
                if (request.isForMainFrame()) showRetry();
            }

            // API 23 dispatches the String callback without reliable gesture metadata.
            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return !policy.allows(url);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                String raw = request.getUrl().toString();
                if (policy.allows(raw)) return false;
                if (policy.externalLink(raw, request.hasGesture())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl())
                                .addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (android.content.ActivityNotFoundException | SecurityException ignored) {
                        // No external handler. Never fall back to a privileged WebView.
                    }
                }
                return true;
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView view,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams) {
                if (pickerActive || !policy.allows(view.getUrl())) return false;
                pickerActive = true;
                pendingFileCallback = filePathCallback;
                Intent intent = fileChooserParams.createIntent();
                try {
                    startActivityForResult(intent, REQUEST_FILE_PICKER);
                    return true;
                } catch (Exception e) {
                    pickerActive = false;
                    pendingFileCallback = null;
                    return false;
                }
            }

            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> handleWebPermission(request));
            }
            @Override
            public void onPermissionRequestCanceled(PermissionRequest request) {
                if (request == pendingWebPermission) pendingWebPermission = null;
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullScreen != null || !policy.allows(webView.getUrl())) {
                    callback.onCustomViewHidden();
                    return;
                }
                fullScreen = view;
                fullScreenCallback = callback;
                container.addView(view, new FrameLayout.LayoutParams(-1, -1));
                refreshWindowInsets();
            }

            @Override
            public void onHideCustomView() { leaveFullScreen(); }
        });

        container.addView(webView, new FrameLayout.LayoutParams(-1, -1));
        retry = new Button(this);
        retry.setText("连接失败，点此重试");
        retry.setVisibility(View.GONE);
        retry.setOnClickListener(v -> webView.loadUrl(policy.origin + "/index.html"));
        container.addView(retry, new FrameLayout.LayoutParams(-2, -2, android.view.Gravity.CENTER));
        container.setOnApplyWindowInsetsListener((v, insets) -> {
            int left, right, bottom;
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                topInset = safe.top;
                left = safe.left;
                right = safe.right;
                bottom = safe.bottom;
            } else {
                // adjustResize already accounts for the keyboard on older devices.
                topInset = insets.getSystemWindowInsetTop();
                left = insets.getSystemWindowInsetLeft();
                right = insets.getSystemWindowInsetRight();
                bottom = insets.getSystemWindowInsetBottom();
            }
            v.setPadding(left, desktop && fullScreen == null ? 0 : topInset, right, bottom);
            fitDesktop();
            return insets.consumeSystemWindowInsets();
        });
        setContentView(container);
        // Never resurrect an old authenticated page from an Activity bundle.
        // Re-enter through the existing server gate. Persistent WebView data stays intact.
        webView.loadUrl(policy.origin + "/index.html");
    }

    private void showRetry() {
        if (webView == null) return;
        webView.setVisibility(View.INVISIBLE);
        retry.setVisibility(View.VISIBLE);
    }

    private void fitDesktop() {
        if (webView == null || fullScreen != null) return;
        container.setPadding(container.getPaddingLeft(), desktop ? 0 : topInset,
                container.getPaddingRight(), container.getPaddingBottom());
        if (desktop && policy.desktop(webView.getUrl())) {
            // Keep the wallpaper edge-to-edge. No bridge, data extraction or page requests.
            webView.evaluateJavascript(DesktopInsets.script(topInset), null);
        }
    }

    private void leaveFullScreen() {
        if (fullScreen == null) return;
        container.removeView(fullScreen);
        fullScreen = null;
        WebChromeClient.CustomViewCallback callback = fullScreenCallback;
        fullScreenCallback = null;
        configureSystemBars();
        if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null)
            getWindow().getInsetsController().show(WindowInsets.Type.systemBars());
        container.requestApplyInsets();
        callback.onCustomViewHidden();
    }

    private void configureSystemBars() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(0xFFF7F7F9);
        int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        window.getDecorView().setSystemUiVisibility(flags);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setNavigationBarContrastEnforced(false);
            window.setStatusBarContrastEnforced(false);
        }
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    }

    private void handleWebPermission(PermissionRequest request) {
        if (webView == null || micActive || request.getOrigin() == null
                || !policy.allows(request.getOrigin().toString())
                || !policy.allows(webView.getUrl())) {
            request.deny();
            return;
        }
        boolean asksForAudio = false;
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                asksForAudio = true;
                break;
            }
        }
        if (!asksForAudio) {
            request.deny();
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M &&
                checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            micActive = true;
            pendingWebPermission = request;
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_MICROPHONE);
            return;
        }
        grantAudioOnly(request);
    }

    private void grantAudioOnly(PermissionRequest request) {
        List<String> allowed = new ArrayList<>();
        for (String resource : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) {
                allowed.add(resource);
            }
        }
        if (allowed.isEmpty()) {
            request.deny();
        } else {
            request.grant(allowed.toArray(new String[0]));
        }
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_MICROPHONE) micActive = false;
        if (requestCode == REQUEST_MICROPHONE && pendingWebPermission != null) {
            PermissionRequest request = pendingWebPermission;
            pendingWebPermission = null;
            if (webView != null && policy.allows(webView.getUrl()) && grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                grantAudioOnly(request);
            } else {
                request.deny();
            }
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    protected void onActivityResult(int requestCode, int resultCode, @Nullable Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_FILE_PICKER) pickerActive = false;
        if (requestCode == REQUEST_FILE_PICKER && pendingFileCallback != null) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            if (results != null) {
                for (Uri uri : results) {
                    if (uri == null || !"content".equals(uri.getScheme()) || uri.getAuthority() == null
                            || getPackageName().equals(uri.getAuthority())) {
                        results = null;
                        break;
                    }
                }
            }
            pendingFileCallback.onReceiveValue(results);
            pendingFileCallback = null;
        }
    }

    @Override
    protected void onPause() {
        webView.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        webView.onResume();
        // A file picker or screen lock can restore bars while a video is still active.
        refreshWindowInsets();
    }

    private void refreshWindowInsets() {
        if (fullScreen != null) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            if (Build.VERSION.SDK_INT >= 30 && getWindow().getInsetsController() != null)
                getWindow().getInsetsController().hide(WindowInsets.Type.systemBars());
        }
        container.requestApplyInsets();
    }

    private void cancelPending() {
        if (pendingWebPermission != null) {
            pendingWebPermission.deny();
            pendingWebPermission = null;
        }
        if (pendingFileCallback != null) {
            pendingFileCallback.onReceiveValue(null);
            pendingFileCallback = null;
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (fullScreen != null) {
            leaveFullScreen();
        } else if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        cancelPending();
        leaveFullScreen();
        if (webView != null) {
            container.removeView(webView);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
