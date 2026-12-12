import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

function fixture(values = new Map()) {
    const window = {
        navigator: { locks: { request: (_key, _opts, run) => Promise.resolve().then(run) } },
        localStorage: {
            getItem: key => values.get(key) ?? null,
            setItem: (key, value) => values.set(key, value)
        }
    };
    for (const file of ['chat-message-policy', 'chat-history-atomic', 'chat-context-policy']) {
        const src = readFileSync(new URL('../shared/js/phone/' + file + '.js', import.meta.url), 'utf8');
        runInNewContext(src, { window });
    }
    return { window, values };
}

const message = { mid: 'sent', role: 'user', type: 'image', time: 12, text: 'SECRET', assetId: 'image' };
const reply = { mid: 'reply', role: 'assistant', text: 'reply survives', quote: { mid: 'sent', text: 'SECRET' } };
const history = [message, reply];
const plain = value => JSON.parse(JSON.stringify(value));

test('recall keeps position and identity, erases payload and quote snapshots, and stays unsearchable', () => {
    const { window } = fixture();
    const policy = window.ChatMessagePolicy;
    const recalled = policy.recallMessage(history, 0, '');
    assert.deepEqual(plain(recalled), [
        { mid:'sent', time:12, role:'system', type:'recalled', recallBy:'' },
        { mid:'reply', role:'assistant', text:'reply survives', quote:{ mid:'sent', recalled:true } }
    ]);
    assert.equal(message.text, 'SECRET');
    assert.equal(reply.quote.text, 'SECRET');
    assert.equal(policy.recallNotice(recalled[0]), '你撤回了一条消息');
    assert.equal(policy.recallNotice(policy.recallMessage(history, 1, '群成员甲')[1]), '群成员甲 撤回了一条消息');
    assert.equal(policy.isOnlineSearchIndexVisible(recalled[0]), true);
    assert.equal(policy.isSearchableMessage(recalled[0]), false);
    assert.equal(policy.resolveBubble(recalled, 'sent'), null);
    assert.equal(policy.recallMessage(recalled, 0, ''), recalled);
});

test('AI history excludes recall notices and quote snapshots even on a stale copy', () => {
    const { window } = fixture();
    const [tombstone] = window.ChatMessagePolicy.recallMessage(history, 0, '');
    const mapped = window.ChatContextPolicy.mapHistoryToApiMessages([
        { ...tombstone, text:'stale message' }, reply
    ]);
    assert.deepEqual(plain(mapped), [
        { role:'assistant', content:'reply survives' }, { role:'user', content:'(继续)' }
    ]);
});

test('atomic replacement survives reopening and rejects a late quote or stale replacement', async () => {
    const values = new Map([['chat_history_a', JSON.stringify(history)]]);
    const first = fixture(values).window;
    const replacement = first.ChatMessagePolicy.recallMessage(history, 0, '');
    assert.equal((await first.ChatHistoryAtomic.replaceIfUnchanged('a', history, replacement)).ok, true);
    const reopened = fixture(values).window;
    const late = await reopened.ChatHistoryAtomic.appendIf('a', {
        mid:'late', role:'user', text:'late', quote:{ mid:'sent', text:'SECRET' }
    });
    assert.equal(late.error.code, 'STALE_CONTEXT');
    assert.equal((await reopened.ChatHistoryAtomic.replaceIfUnchanged('a', history, history)).error.code, 'CONFLICT');
    assert.deepEqual(JSON.parse(values.get('chat_history_a')), plain(replacement));
});

test('history storage events match only the trusted active namespace', () => {
    const { window } = fixture();
    const matches = window.ChatMessagePolicy.isChatHistoryStorageKey;
    assert.equal(matches('chat_history_a', 'a'), true);
    window.__MAO_ACCOUNT_SCOPE__ = { ready:true, accountId:'account-a', role:'member' };
    assert.equal(matches('__mao_account_v1__account-a__chat_history_a', 'a'), true);
    assert.equal(matches('__mao_account_v1__account-b__chat_history_a', 'a'), false);
    assert.equal(matches('chat_history_a', 'a'), false);
    window.__MAO_ACCOUNT_SCOPE__.ready = false;
    assert.equal(matches('__mao_account_v1__account-a__chat_history_a', 'a'), false);
});
