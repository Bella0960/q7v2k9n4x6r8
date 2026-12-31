package com.maomao.phone;

import java.net.URI;
import java.net.URISyntaxException;

/** Applies to top-level documents and privileged callbacks, never to fetch/XHR. */
final class ShellPolicy {
    private final String host;
    final String origin;

    ShellPolicy(String packageName, boolean debug) {
        if (!(debug && "com.maomao.phone.debug".equals(packageName)) && !"com.maomao.phone".equals(packageName) && !"com.maomao.phone.test".equals(packageName)) {
            throw new IllegalArgumentException("Unknown application");
        }
        host = debug || packageName.endsWith(".test") ? "preview.mao520.com" : "app.mao520.com";
        origin = "https://" + host;
    }

    private static URI parse(String raw) {
        if (raw == null) return null;
        try {
            URI uri = new URI(raw);
            if (uri.getHost() == null || uri.getRawUserInfo() != null) return null;
            return uri;
        } catch (URISyntaxException ex) {
            return null;
        }
    }

    boolean allows(String raw) {
        URI uri = parse(raw);
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) return false;
        String authority = uri.getRawAuthority();
        return host.equalsIgnoreCase(authority) || (host + ":443").equalsIgnoreCase(authority);
    }

    boolean desktop(String raw) {
        if (!allows(raw)) return false;
        String path = parse(raw).getRawPath();
        return path.isEmpty() || path.equals("/") || path.equals("/index.html");
    }

    boolean externalLink(String raw, boolean gesture) {
        URI uri = parse(raw);
        return gesture && uri != null && !host.equalsIgnoreCase(uri.getHost())
                && !"appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())
                && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()));
    }
}
