package com.maomao.directlaunch.qa;

import java.text.Normalizer;
import java.util.regex.Pattern;

/** Plain notification text only. The original conversation remains untouched. */
final class MaoNotificationText {
    private static final Pattern CONTROL = Pattern.compile("[\\p{Cc}\\p{Cf}<>\\u2028\\u2029]");
    private static final Pattern LINK = Pattern.compile(
        "(?iu)(?:[a-z][a-z0-9+.-]{1,23}://|www\\.|(?:mailto|tel|data|javascript|intent|weixin|tg):)[^\\s<>]+"
        + "|[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,63}"
        + "|(?:[\\p{L}\\p{N}-]+\\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]+|[\\p{IsHan}]{2,8})(?::\\d{1,5})?(?:[/?#][^\\s<>]*)?"
        + "|(?:[0-9]{1,3}\\.){3}[0-9]{1,3}(?::\\d{1,5})?(?:[/?#][^\\s<>]*)?"
        + "|\\[[0-9a-f:]{2,45}\\](?::\\d{1,5})?(?:[/?#][^\\s<>]*)?"
        + "|\\bMAO-[A-Z0-9]{12,24}\\b");
    private MaoNotificationText() {}

    static String clean(CharSequence input, int limit, String fallback) {
        if (input == null || limit < 1) return fallback;
        String original = input.toString().replaceAll("\\p{Cf}", "");
        String normalized = Normalizer.normalize(original, Normalizer.Form.NFKC)
                .replaceAll("(?<=[A-Za-z0-9])。(?=[A-Za-z0-9])", ".");
        // Only normalize the actual text when a link must be removed, not
        // ordinary Chinese/Japanese/Korean punctuation or emoji.
        var match = LINK.matcher(normalized);
        String result = match.find() ? match.replaceAll(" ") : original;
        result = CONTROL.matcher(result).replaceAll(" ").replaceAll("[\\s\\p{Z}]+", " ").trim();
        if (result.isEmpty()) return fallback;
        int end = result.offsetByCodePoints(0, Math.min(limit, result.codePointCount(0, result.length())));
        return result.substring(0, end);
    }
}
