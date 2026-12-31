package com.maomao.phone;

// JVM-only, no network or Android device needed.
public final class ShellPolicyTest {
    private static void check(boolean value) {
        if (!value) throw new AssertionError("Shell policy failed");
    }

    public static void main(String[] args) {
        ShellPolicy qa = new ShellPolicy("com.maomao.phone.test", false);
        ShellPolicy prod = new ShellPolicy("com.maomao.phone", false);
        check(new ShellPolicy("com.maomao.phone.debug", true).origin.equals(qa.origin));
        check(new ShellPolicy("com.maomao.phone", true).origin.equals(qa.origin));
        check(!qa.allows(prod.origin) && !prod.allows(qa.origin));
        for (ShellPolicy policy : new ShellPolicy[] {qa, prod}) {
            check(policy.allows(policy.origin + ":443/account/index.html"));
            check(policy.desktop(policy.origin + "/index.html?route=1"));
            check(!policy.desktop(policy.origin + "/chat/index.html"));
            check(!policy.externalLink("https://example.org", false));
            check(policy.externalLink("https://example.org", true));
            for (String raw : new String[] {null, "", "https://appassets.androidplatform.net/assets/www/",
                    "content://files/a", "javascript:void(0)", "file:///a",
                    policy.origin + ":8443/", policy.origin + ".example.org/",
                    policy.origin.replace("https:", "http:"), policy.origin + "@example.org/",
                    policy.origin.replace("https://", "https://name@")}) {
                check(!policy.allows(raw));
            }
        }
        try {
            new ShellPolicy("com.maomao.phone.debug", false);
            throw new AssertionError("Unexpected debug channel");
        } catch (IllegalArgumentException expected) { }
        System.out.println("PASS Android origin and channel policy");
    }
}
