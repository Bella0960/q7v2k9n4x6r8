import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { performance } from 'node:perf_hooks';

const source = readFileSync(new URL('../shared/js/chat-notifier.js', import.meta.url), 'utf8');
function fixture(storage) {
    const badge = { style: {} };
    const nav = {};
    const intervals = [];
    const intervalArgs = new Map();
    let nextTimer = 1;
    let visible = true;
    const eventHandlers = {};
    const popups = [];
    const session = new Map();
    let current = storage;
    let reads = 0;
    const window = {
        addEventListener: (type, callback) => (eventHandlers[type] ||= []).push(callback),
        __MAO_ACCOUNT_SCOPE__: { accountId: 'A', ready: true },
    };
    const context = {
        window,
        document: {
            readyState: 'complete',
            get visibilityState() { return visible ? 'visible' : 'hidden'; },
            querySelector: selector => selector.includes('archive-v19-rootnav') ? nav : null,
            getElementById: id => id === 'navChatBadge' ? badge : null,
            createElement: () => ({ classList: { remove() {} }, addEventListener() {} }),
            head: { appendChild() {} },
            body: { appendChild: node => popups.push(node.innerHTML) },
        },
        location: { pathname: '/chat/v21/home.html' },
        localStorage: {
            getItem: key => current.get(key) ?? null,
            setItem: (key, val) => current.set(key, val),
        },
        sessionStorage: { getItem: key => session.get(key), setItem: (key, val) => session.set(key, val) },
        setInterval: (fn, ms) => {
            const timer = nextTimer++;
            intervalArgs.set(timer, ms);
            if (ms === 1500) intervals.push(fn);
            return timer;
        },
        clearInterval: timer => intervalArgs.delete(timer),
        setTimeout: () => 1,
        clearTimeout() {},
        requestAnimationFrame() {},
        JSON: { stringify: JSON.stringify, parse: raw => {
            if (raw.includes('"fixtureHistory":true')) reads++;
            return JSON.parse(raw);
        }},
    };
    runInNewContext(source, context);
    assert.equal(intervals.length, 1);
    return {
        window, badge, popups,
        reads: () => reads,
        switchStorage: data => { current = data; },
        tick: intervals[0],
        storageChange: key => eventHandlers.storage.forEach(fn => fn({ key })),
        pageHide: () => (eventHandlers.pagehide || []).forEach(fn => fn()),
        pageShow: () => (eventHandlers.pageshow || []).forEach(fn => fn()),
        setVisible: value => { visible = value; (eventHandlers.visibilitychange || []).forEach(fn => fn()); },
        activePolls: () => [...intervalArgs.values()].filter(ms => ms === 1500).length,
    };
}

const old = Date.now() - 60000;
const msg = (n, patch = {}) => ({ fixtureHistory: true, role: 'assistant', time: old + n, text: '消息' + n, ...patch });
const set = (data, key, value) => data.set(key, JSON.stringify(value));

test('counts unchanged histories once but respects turn dedup, read pointer, mutations, mute, avatars and account changes', () => {
    const a = new Map(), b = new Map();
    const role = [{ id: 'r', name: '角色 A', avatar: '/fixture-a.png' }];
    const clean = [msg(1, { turnId: 'one' }), msg(2, { turnId: 'one' }), msg(3, { type: 'system' }), msg(4, { isError: true }), msg(5, { type: 'call' })];
    set(a, 'ai_custom_characters', role);
    set(a, 'phone_groups', [{ id: 'g', name: '群聊 A', preferences: { muted: true } }]);
    set(a, 'chat_history_r', clean);
    set(a, 'chat_history_g', [msg(6, { time: Date.now() - 100, name: '成员' })]);
    const f = fixture(a);
    assert.equal(f.badge.textContent, '2');
    assert.equal(f.popups.length, 0);
    for (let i = 0; i < 5; i++) f.tick();
    if (process.env.BASELINE !== '1') assert.equal(f.reads(), 2);

    a.set('chat_lastread_r', String(old + 2));
    f.tick();
    assert.equal(f.badge.textContent, '1');
    set(a, 'chat_history_r', [...clean, msg(7, { time: Date.now() + 100, text: '新回复' })]);
    f.storageChange('chat_history_r');
    assert.equal(f.badge.textContent, '2');
    assert.match(f.popups[0], /fixture-a.png.*角色 A.*新回复/);

    set(a, 'phone_groups', [{ id: 'g', name: '群聊 A', preferences: { muted: false } }]);
    set(a, 'chat_history_g', [msg(8, { time: Date.now() + 500, name: '成员新名' })]);
    f.storageChange('chat_history_g');
    assert.match(f.popups[1], /成员新名 在群聊 A/);

    // Deliberately reuse an identical history key across accounts: must parse again.
    set(b, 'ai_custom_characters', [{ id: 'r', name: '角色 B', avatar: '/fixture-b.png' }]);
    b.set('chat_history_r', a.get('chat_history_r'));
    b.set('chat_lastread_r', a.get('chat_lastread_r'));
    const n = f.reads();
    f.switchStorage(b);
    f.window.__MAO_ACCOUNT_SCOPE__ = { accountId: 'B', ready: true };
    f.tick();
    assert.equal(f.reads(), n + 1);
    assert.equal(f.badge.textContent, '1');
    f.window.__MAO_ACCOUNT_SCOPE__.ready = false;
    f.switchStorage(new Map());
    f.tick();
    assert.equal(f.badge.style.display, 'none');
    f.window.__MAO_ACCOUNT_SCOPE__.ready = true;
    f.switchStorage(b);
    f.tick();
    assert.equal(f.reads(), n + 2);
    if (process.env.BASELINE !== '1') {
        f.pageHide();
        f.tick();
        assert.equal(f.reads(), n + 3);
    }
    b.set('chat_history_r', '{broken');
    f.tick();
    assert.equal(f.badge.style.display, 'none');
});

test('limits memoized histories, while work after the first poll drops on stable conversations', () => {
    const data = new Map();
    const ids = Array.from({ length: 34 }, (_, i) => ({ id: 'r' + i }));
    set(data, 'ai_custom_characters', ids);
    for (const { id } of ids) {
        set(data, 'chat_history_' + id, Array.from({ length: 800 }, (_, i) => msg(i + 1)));
    }
    const start = performance.now();
    const f = fixture(data);
    const firstMs = performance.now() - start;
    const count = f.reads();
    assert.equal(count, 34);
    const p = performance.now();
    for (let i = 0; i < 18; i++) f.tick();
    const avgPollMs = (performance.now() - p) / 18;
    const laterReads = f.reads() - count;
    assert.equal(f.badge.textContent, '99+');
    if (process.env.BASELINE !== '1') {
        assert.ok(laterReads >= 2 * 18, 'must not cache more than max entry count');
        assert.ok(laterReads < 34 * 18 / 4, 'most stable histories should not be reparsed');
    }
    console.log(JSON.stringify({ baseline:process.env.BASELINE === '1', firstMs, avgPollMs, laterReads }));
});

test('hidden unread scan performs no history work and resumes account-scoped badges once', { skip: process.env.BASELINE === '1' }, () => {
    const data = new Map();
    set(data, 'ai_custom_characters', [{ id: 'a' }]);
    set(data, 'chat_history_a', [msg(1)]);
    const f = fixture(data);
    assert.equal(f.badge.textContent, '1');
    f.setVisible(false);
    assert.equal(f.activePolls(), 0);
    const reads = f.reads();
    set(data, 'chat_history_a', [msg(1), msg(2)]);
    f.storageChange('chat_history_a');
    f.tick(); // any already-queued callback must still no-op
    assert.equal(f.reads(), reads);
    assert.equal(f.badge.textContent, '1');
    f.setVisible(true);
    assert.equal(f.activePolls(), 1);
    assert.equal(f.badge.textContent, '2');
    f.pageShow();
    f.window.ChatNotifier.start();
    assert.equal(f.activePolls(), 1);
    f.pageHide();
    assert.equal(f.activePolls(), 0);
    f.pageShow();
    assert.equal(f.activePolls(), 1);
});
