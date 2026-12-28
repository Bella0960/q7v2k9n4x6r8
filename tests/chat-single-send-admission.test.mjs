import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../chat/chat/chat-detail.html', import.meta.url), 'utf8');
// Batch 1 wrapped group sends in an entry lock declared just above sendMsg
// and gave sendMsgTurn a groupOwner parameter; extract from the lock
// declarations so the sandbox carries the real group-lock variables the
// wrapper and the retry handler reference. Fail loudly if markers move
// again instead of slicing from -1 and swallowing the rest of the page.
function extract(startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    assert.ok(start >= 0, `extraction start marker missing: ${startMarker.trim()}`);
    assert.ok(end > start, `extraction end marker missing: ${endMarker.trim()}`);
    return source.slice(start, end);
}
const admission = extract(
    '        let groupChatSendPending = false;',
    '        async function sendMsgTurn(opts, groupOwner) {'
);
const retry = extract(
    '        var _retryInFlight',
    '        // ================= 礼物拆开动画'
);

function setup(isGroupChat, sendMsgTurn) {
    const toasts = [];
    const sandbox = { window: {}, isGroupChat, sendMsgTurn, showToast: message => toasts.push(message), setSingleChatTyping: () => {}, document: { getElementById: () => ({ value: '' }) } };
    runInNewContext('let aiSending = false, singleChatSendPending = false, inflightSnapshot = null, singleChatPartialSaved = false, groupAutoFollowupToken = 0;\n' + admission + retry, sandbox);
    return { send: sandbox.sendMsg, retry: sandbox.window.retryFailedMessage, toasts };
}

test('single chat blocks competing sends and retries during asynchronous preparation', async () => {
    let finish;
    const turns = [];
    const { send, retry, toasts } = setup(false, opts => {
        turns.push(opts.text);
        return new Promise(resolve => { finish = resolve; });
    });
    const first = send({ text: 'first' });
    await send({ text: 'second' });
    retry('old-message', 1);
    assert.deepEqual(turns, ['first']);
    assert.equal(toasts.length, 2);
    finish();
    await first;
    const next = send({ text: 'second' });
    finish();
    await next;
    assert.deepEqual(turns, ['first', 'second']);
});

test('single chat releases its admission lock when preparation rejects', async () => {
    const { send } = setup(false, async opts => {
        if (opts.fail) throw new Error('preparation failed');
        return 'sent';
    });
    await assert.rejects(send({ fail: true }), /preparation failed/);
    assert.equal(await send({ fail: false }), 'sent');
});

test('group follow-ups keep the existing send path', async () => {
    let send;
    // A real auto follow-up re-enters sendMsg carrying the chain owner
    // token it was handed as sendMsgTurn's groupOwner (see the follow-up
    // dispatch in chat-detail.html); mirror that legitimate re-entry.
    ({ send } = setup(true, async (opts, groupOwner) => (
        opts.groupFollowup ? 'follow-up sent' : send({ groupFollowup: true, __groupChainToken: groupOwner })
    )));
    assert.equal(await send({}), 'follow-up sent');
});
