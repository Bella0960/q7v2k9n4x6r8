/* Keep legacy preference and extension APIs without device feedback. */
(function (root) {
    'use strict';

    if (root.MAOMAOHaptics) return;

    var STORAGE_KEY = 'maomao_haptics_enabled_v1';
    var profiles = Object.create(null);
    var defaults = {
        send: 12,
        receive: 9,
        navigate: 8,
        swipe: 11,
        longpress: 18,
        success: 12
    };
    Object.keys(defaults).forEach(function (name) { profiles[name] = defaults[name]; });

    function supported() { return false; }

    // 角色级作用域：由聊天页注入「当前角色是否允许震动」的解析器，
    // 让角色独立偏好真正覆盖全局默认（undefined / 非函数 = 只看全局键）。
    var scopeResolver = null;

    function isEnabled() {
        if (typeof scopeResolver === 'function') {
            try {
                var scoped = scopeResolver();
                if (typeof scoped === 'boolean') return scoped;
            } catch (err) { /* 解析失败回退全局键，不因角色配置损坏而静音 */ }
        }
        try { return root.localStorage.getItem(STORAGE_KEY) !== '0'; }
        catch (err) { return true; }
    }

    function setScopeResolver(resolver) {
        scopeResolver = typeof resolver === 'function' ? resolver : null;
        return true;
    }

    function setEnabled(value) {
        try {
            root.localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
            root.dispatchEvent(new CustomEvent('maomao:hapticschange', {
                detail: { enabled: !!value }
            }));
            return true;
        } catch (err) {
            return false;
        }
    }

    function register(type, milliseconds) {
        if (typeof type !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(type) ||
            !Number.isFinite(milliseconds) || milliseconds < 1 || milliseconds > 40) return false;
        profiles[type] = Math.round(milliseconds);
        return true;
    }

    function trigger() { return false; }

    root.MAOMAOHaptics = Object.freeze({
        key: STORAGE_KEY,
        supported: supported,
        isEnabled: isEnabled,
        setEnabled: setEnabled,
        setScopeResolver: setScopeResolver,
        register: register,
        trigger: trigger
    });

})(window);
