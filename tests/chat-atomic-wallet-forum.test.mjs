import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const pages = {
    'forum/forum-detail.html': {
        entry: /async function sharePost\(/,
        failure: /帖子分享失败：聊天记录没有保存成功/
    },
    'wallet/shop.html': {
        entry: /async function doPay\(/,
        failure: /订单已完成，但聊天通知未保存/
    },
    'wallet/takeout.html': {
        entry: /async function doPay\(/,
        failure: /下单成功，但聊天通知未保存/
    },
    'wallet/family-cards.html': {
        entry: /async function runAction\(/,
        failure: /卡片操作已保存，但聊天通知未写入/
    }
};

function inlineScripts(html) {
    return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
        .filter(([, attributes]) => !/\bsrc\s*=|\btype\s*=/.test(attributes))
        .map(([, , source]) => source)
        .filter(source => source.trim());
}

test('四个聊天通知入口统一加载 ChatHistoryAtomic 并通过语法检查', () => {
    for (const [file, expected] of Object.entries(pages)) {
        const html = readFileSync(resolve(root, file), 'utf8');
        assert.match(html, /shared\/js\/phone\/chat-history-atomic\.js\?v=20261129atomic1/,
            file + ' must load the SW-precached ChatHistoryAtomic module');
        assert.match(html, /appendManyIf/, file + ' must call the atomic append API');
        assert.match(html, /mid\s*[:=]/, file + ' must attach a stable message identity');
        assert.match(html, expected.entry, file + ' entry must be async so it can await atomic storage');
        assert.match(html, expected.failure, file + ' must report chat notification failure explicitly');
        for (const source of inlineScripts(html)) {
            assert.doesNotThrow(() => new Function(source), file + ' inline script must parse');
        }
    }
});

test('聊天通知失败与支付/卡片状态分开报告，不抛出回滚业务结果', () => {
    const shop = readFileSync(resolve(root, 'wallet/shop.html'), 'utf8');
    const takeout = readFileSync(resolve(root, 'wallet/takeout.html'), 'utf8');
    const family = readFileSync(resolve(root, 'wallet/family-cards.html'), 'utf8');
    assert.match(shop, /chatNoticeFailed = true/);
    assert.match(shop, /localStorage\.setItem\('workData'/);
    assert.match(shop, /saveOrders\(orders\)/);
    assert.match(takeout, /chatNoticeFailed = true/);
    assert.match(takeout, /localStorage\.setItem\('takeout_orders'/);
    assert.match(family, /noticeSaved/);
    assert.match(family, /api\.update\(id, action\)/);
});

test('论坛分享使用帖子与联系人组成稳定 mid，避免并发重复消息', () => {
    const forum = readFileSync(resolve(root, 'forum/forum-detail.html'), 'utf8');
    assert.match(forum, /mid: 'forum_share_' \+ String\(post\.id \|\| 'post'\) \+ '_' \+ String\(target\.id\)/);
    assert.match(forum, /time: Number\(post\.time\) \|\| Date\.now\(\)/);
});
