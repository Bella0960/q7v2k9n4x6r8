package com.maomao.phone;

/** Scoped CSS also covers markup created after onPageCommitVisible. */
final class DesktopInsets {
    static String script(int pixels) {
        return "(()=>{const root=document.documentElement;if(!root)return;"
            + "let s=document.querySelector('style[data-mao-native-insets]');"
            + "if(!s){s=document.createElement('style');s.setAttribute('data-mao-native-insets','');"
            + "(document.head||root).appendChild(s)}"
            + "const css='html body.maomao-home .phone-screen{padding-top:max(env(safe-area-inset-top,0px),'+("
            + Math.max(0, pixels) + "/(window.devicePixelRatio||1))+'px)!important}';"
            + "if(s.textContent!==css)s.textContent=css})()";
    }
}
