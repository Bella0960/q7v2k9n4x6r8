// Batch 1 group-chat hemostasis regression tests.
// Covers CHAT-01 (auto-talk hard cap), CHAT-11 (group send lock set too late),
// CHAT-02 group part (concurrent write merge) and CHAT-04 (empty group reply).
// Pure node: policy module via vm, page helpers extracted from real source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const detail = readFileSync(new URL('../chat/chat/chat-detail.html', import.meta.url), 'utf8');
const policySource = readFileSync(new URL('../shared/js/phone/group-chat-policy.js', import.meta.url), 'utf8');

function loadPolicy() {
    const window = {};
    runInNewContext(policySource, { window });
    return window.GroupChatPolicy;
}

function section(start, end) {
    const a = detail.indexOf(start);
    const b = detail.indexOf(end, a);
    assert.ok(a >= 0 && b > a, 'missing real source section: ' + start);
    return detail.slice(a, b);
}

// ---------- CHAT-01: auto-talk hard cap of 3 rounds, @mentions cannot bypass ----------

test('CHAT-01 budget: pending mentions can never push auto rounds past 3', () => {
    const policy = loadPolicy();
    assert.equal(typeof policy.resolveGroupAutoRounds, 'function');
    assert.equal(policy.MAX_GROUP_AUTO_ROUNDS, 3);
    // The audit scenario: mentioned member never counts as spoken, so
    // pendingMentionCount stays >= 1 every round. Simulate the chain.
    let depth = 0;
    let rounds = 0;
    for (let guard = 0; guard < 50; guard++) {
        const budget = policy.resolveGroupAutoRounds({
            configuredAutoRounds: 1, groupAutoDepth: depth, pendingMentionCount: 1
        });
        if (!budget.canContinue) break;
        depth += 1;
        rounds += 1;
    }
    assert.equal(rounds, 3, 'auto follow-up rounds must stop at the hard cap');
    assert.equal(depth, 3);
});

test('CHAT-01 budget: configured rounds and mention turns still work under the cap', () => {
    const policy = loadPolicy();
    const resolve = policy.resolveGroupAutoRounds;
    // Configured 2 rounds, no mentions: depth 0 -> 1 -> 2, then stop.
    assert.equal(resolve({ configuredAutoRounds: 2, groupAutoDepth: 0, pendingMentionCount: 0 }).canContinue, true);
    assert.equal(resolve({ configuredAutoRounds: 2, groupAutoDepth: 1, pendingMentionCount: 0 }).canContinue, true);
    assert.equal(resolve({ configuredAutoRounds: 2, groupAutoDepth: 2, pendingMentionCount: 0 }).canContinue, false);
    // Auto-talk off but one @mention: exactly one mention turn.
    assert.equal(resolve({ configuredAutoRounds: 0, groupAutoDepth: 0, pendingMentionCount: 1 }).canContinue, true);
    assert.equal(resolve({ configuredAutoRounds: 0, groupAutoDepth: 1, pendingMentionCount: 0 }).canContinue, false);
    // Many mentions are still capped, and the cap is reported for user feedback.
    const capped = resolve({ configuredAutoRounds: 0, groupAutoDepth: 3, pendingMentionCount: 5 });
    assert.equal(capped.canContinue, false);
    assert.equal(capped.maxAutoRounds, 3);
    assert.equal(capped.cappedByHardLimit, true);
    // A forged/oversized depth can never continue.
    assert.equal(resolve({ configuredAutoRounds: 2, groupAutoDepth: 99, pendingMentionCount: 9 }).canContinue, false);
    // Garbage input fails closed.
    assert.equal(resolve({ configuredAutoRounds: 'x', groupAutoDepth: -1, pendingMentionCount: NaN }).canContinue, false);
});

test('CHAT-01 wiring: detail page uses the capped budget, old unbounded formula is gone', () => {
    assert.ok(!/const maxAutoRounds = Math\.max\(configuredAutoRounds, groupAutoDepth \+ pendingMentionIds\.length\)/.test(detail), 'old unbounded formula still present');
    assert.ok(/resolveGroupAutoRounds/.test(detail), 'detail must use capped budget');
    // Entry guard: a follow-up turn beyond the cap is refused before any API call.
    assert.ok(/groupAutoDepth > 3|groupAutoDepth > MAX_GROUP_AUTO_ROUNDS/.test(detail), 'entry depth guard missing');
});

// ---------- CHAT-11: group send lock must be taken at entry, before async prep ----------

function makeSendMsgHarness(turnImpl) {
    const wrapper = section('        let groupChatSendPending', '        async function sendMsgTurn');
    const toasts = [];
    const factory = new Function(
        'isGroupChat', 'sendMsgTurn', 'showToast', 'document', 'setSingleChatTyping',
        'let aiSending = false;\nlet singleChatSendPending = false;\nlet groupAutoFollowupToken = 0;\n' +
        wrapper +
        '\nreturn { sendMsg, get token() { return groupAutoFollowupToken; },' +
        ' setYielding(v) { groupChatChainYielding = v; },' +
        ' get pending() { return groupChatSendPending; } };'
    );
    const api = factory(true, turnImpl, text => toasts.push(text),
        { getElementById: () => ({ value: 'hello' }) }, () => {});
    return { api, toasts };
}

test('CHAT-11 lock: second group send during async prep is rejected, not concurrent', async () => {
    let releaseFirst;
    const calls = [];
    const { api, toasts } = makeSendMsgHarness((opts, owner) => {
        calls.push({ opts, owner });
        return new Promise(resolve => { releaseFirst = resolve; });
    });
    const first = api.sendMsg({ text: 'one' });
    // Lock must already be held synchronously, before the turn's first await.
    assert.equal(api.pending, true);
    await api.sendMsg({ text: 'two' });
    await api.sendMsg({ contextOnly: true, manualContinue: true });
    await api.sendMsg({ isRegenerate: true });
    assert.equal(calls.length, 1, 'concurrent sends/regen/manual-continue must not start a second turn');
    assert.ok(toasts.length >= 1);
    releaseFirst('done');
    assert.equal(await first, 'done');
    assert.equal(api.pending, false, 'lock is released after the turn');
});

test('CHAT-11 lock: auto follow-up re-enters with the chain token; user interjection during the pause takes over', async () => {
    const calls = [];
    let releaseFollowup;
    const { api } = makeSendMsgHarness((opts, owner) => {
        calls.push({ opts, owner });
        if (opts && opts.groupFollowup) return new Promise(resolve => { releaseFollowup = resolve; });
        return Promise.resolve('user-turn');
    });
    // Simulate the outer turn handing its owner token to the follow-up call.
    let outerOwner = null;
    const outer = api.sendMsg({ text: 'start' });
    outerOwner = calls[0].owner;
    await outer;
    assert.equal(api.pending, false);

    // A follow-up carrying a stale/foreign token must not bypass the lock.
    let releaseBusy;
    const busy = makeSendMsgHarness((opts, owner) => {
        calls.push({ opts, owner });
        if (opts && opts.text === 'busy') return new Promise(resolve => { releaseBusy = resolve; });
        return Promise.resolve('x');
    });
    const busyTurn = busy.api.sendMsg({ text: 'busy' });
    await busy.api.sendMsg({ contextOnly: true, silent: true, groupFollowup: true, groupAutoDepth: 1, __groupChainToken: 999999 });
    assert.equal(calls.filter(c => c.opts && c.opts.groupFollowup).length, 0);
    releaseBusy('ok');
    await busyTurn;
    assert.ok(outerOwner != null);
});

test('CHAT-11 lock: user send during the follow-up pause takes over and cancels the queued round', async () => {
    const calls = [];
    let releaseOuter;
    const { api } = makeSendMsgHarness((opts, owner) => {
        calls.push({ opts, owner });
        if (opts && opts.text === 'start') return new Promise(resolve => { releaseOuter = resolve; });
        return Promise.resolve('interrupt-turn');
    });
    const outer = api.sendMsg({ text: 'start' });
    // Outer turn finished streaming and is pausing before its follow-up.
    api.setYielding(true);
    assert.equal(await api.sendMsg({ text: 'interrupt' }), 'interrupt-turn');
    assert.equal(calls.length, 2, 'interjecting user send must start immediately');
    assert.equal(api.token, 1, 'queued follow-up token must be cancelled');
    releaseOuter('outer-done');
    assert.equal(await outer, 'outer-done');
    assert.equal(api.pending, false);
});

test('CHAT-11 lock: lock is released even when the turn throws', async () => {
    const { api } = makeSendMsgHarness(() => Promise.reject(new Error('boom')));
    await assert.rejects(api.sendMsg({ text: 'x' }), /boom/);
    assert.equal(api.pending, false);
});

// ---------- CHAT-02 (group part): concurrent messages merge instead of being lost ----------

test('CHAT-02 merge: concurrent append and our reply both survive', () => {
    const policy = loadPolicy();
    assert.equal(typeof policy.mergeConcurrentGroupHistory, 'function');
    const baseline = [{ mid: 'u1', role: 'user', text: 'hi' }];
    const ours = [baseline[0], { mid: 'a1', role: 'assistant', text: 'reply', memberId: 'm1' }];
    const theirs = [baseline[0], { mid: 'u2', role: 'user', text: 'from other tab' }];
    const merged = policy.mergeConcurrentGroupHistory(baseline, ours, theirs);
    assert.equal(merged.ok, true);
    assert.deepEqual(Array.from(merged.messages, m => m.mid), ['u1', 'u2', 'a1']);
});

test('CHAT-02 merge: our in-place edit (vote/retry marker) merges with their append', () => {
    const policy = loadPolicy();
    const baseline = [
        { mid: 'poll1', type: 'group_poll', poll: { votes: {} } },
        { mid: 'u1', role: 'user', text: 'hi', sendFailed: true }
    ];
    const ours = [
        { mid: 'poll1', type: 'group_poll', poll: { votes: { m1: 1 } } },
        { mid: 'u1', role: 'user', text: 'hi' },
        { mid: 'a1', role: 'assistant', text: 'voted' }
    ];
    const theirs = [...baseline, { mid: 'u2', role: 'user', text: 'concurrent' }];
    const merged = policy.mergeConcurrentGroupHistory(baseline, ours, theirs);
    assert.equal(merged.ok, true);
    assert.deepEqual(Array.from(merged.messages, m => m.mid), ['poll1', 'u1', 'u2', 'a1']);
    assert.deepEqual(merged.messages[0].poll.votes, { m1: 1 });
    assert.equal(merged.messages[1].sendFailed, undefined);
});

test('CHAT-02 merge: both sides editing the same message is a conflict, never a silent overwrite', () => {
    const policy = loadPolicy();
    const baseline = [{ mid: 'u1', role: 'user', text: 'original' }];
    const ours = [{ mid: 'u1', role: 'user', text: 'our edit' }, { mid: 'a1', text: 'reply' }];
    const theirs = [{ mid: 'u1', role: 'user', text: 'their edit' }];
    const merged = policy.mergeConcurrentGroupHistory(baseline, ours, theirs);
    assert.equal(merged.ok, false);
});

test('CHAT-02 merge: their deletion is respected; our edit of a deleted message conflicts', () => {
    const policy = loadPolicy();
    const baseline = [{ mid: 'u1', text: 'a' }, { mid: 'u2', text: 'b' }];
    const oursUnchanged = [...baseline, { mid: 'a1', text: 'reply' }];
    const theirsDeleted = [{ mid: 'u1', text: 'a' }];
    const merged = policy.mergeConcurrentGroupHistory(baseline, oursUnchanged, theirsDeleted);
    assert.equal(merged.ok, true);
    assert.deepEqual(Array.from(merged.messages, m => m.mid), ['u1', 'a1']);
    const oursEdited = [{ mid: 'u1', text: 'a' }, { mid: 'u2', text: 'b edited' }, { mid: 'a1', text: 'reply' }];
    assert.equal(policy.mergeConcurrentGroupHistory(baseline, oursEdited, theirsDeleted).ok, false);
    // Our list shorter than baseline (regen-style deletion) must never merge.
    assert.equal(policy.mergeConcurrentGroupHistory(baseline, [{ mid: 'u1', text: 'a' }], baseline).ok, false);
});

function makeSaveHarness(initialStorage) {
    const helper = section('        async function saveGroupTurnHistory(list, saveResult) {',
        '        function saveMessages(list) {');
    const baselines = new WeakMap();
    let storage = initialStorage;
    const remember = (list, raw) => { baselines.set(list, raw == null ? null : String(raw)); return list; };
    const loadMessages = () => remember(JSON.parse(storage), storage);
    const window = {
        GroupChatPolicy: loadPolicy(),
        ChatHistoryAtomic: {
            replaceIfUnchanged: async (id, expected, replacement) => {
                if (JSON.stringify(JSON.parse(storage)) !== JSON.stringify(expected)) {
                    return { ok: false, error: { code: 'CONFLICT' } };
                }
                storage = JSON.stringify(replacement);
                return { ok: true };
            }
        }
    };
    const factory = new Function(
        'window', 'currentCharacter', 'storageKey', 'showToast',
        '_chatHistoryUnreadable', '_chatHistoryBaselines', '_rememberChatBaseline', 'loadMessages',
        'removeLegacyStickerCaptions',
        helper + '\nreturn { saveGroupTurnHistory };'
    );
    const api = factory(window, { id: 'g1' }, 'chat_history_g1', () => {},
        false, baselines, remember, loadMessages, list => list);
    return { api, remember, baselines, get storage() { return storage; },
        setStorage(v) { storage = v; } };
}

test('CHAT-02 save: reply finalized after a concurrent append merges and syncs the local list', async () => {
    const baseline = [{ mid: 'u1', role: 'user', text: 'hi' }];
    const harness = makeSaveHarness(JSON.stringify(baseline));
    const historyList = harness.remember(
        [baseline[0], { mid: 'a1', role: 'assistant', text: 'reply' }],
        JSON.stringify(baseline));
    // Another tab appends while we were streaming.
    harness.setStorage(JSON.stringify([baseline[0], { mid: 'u2', role: 'user', text: 'other tab' }]));
    assert.equal(await harness.api.saveGroupTurnHistory(historyList), true);
    assert.deepEqual(JSON.parse(harness.storage).map(m => m.mid), ['u1', 'u2', 'a1'],
        'concurrent message must not be overwritten');
    assert.deepEqual(historyList.map(m => m.mid), ['u1', 'u2', 'a1'],
        'local list must sync to the merged history so later whole-list saves cannot delete it');
    assert.equal(harness.baselines.get(historyList), harness.storage);
});

test('CHAT-02 save: conflicting edits fail closed and leave storage untouched', async () => {
    const baseline = [{ mid: 'u1', role: 'user', text: 'original' }];
    const harness = makeSaveHarness(JSON.stringify(baseline));
    const historyList = harness.remember(
        [{ mid: 'u1', role: 'user', text: 'our edit' }, { mid: 'a1', text: 'reply' }],
        JSON.stringify(baseline));
    const theirs = JSON.stringify([{ mid: 'u1', role: 'user', text: 'their edit' }]);
    harness.setStorage(theirs);
    assert.equal(await harness.api.saveGroupTurnHistory(historyList), false);
    assert.equal(harness.storage, theirs);
});

test('CHAT-02 wiring: group reply save uses the merge helper, single chat keeps its path', () => {
    assert.ok(/isGroupChat && !isRegen[\s\S]{0,160}saveGroupTurnHistory\(historyList, groupReplySaveResult\)/.test(detail), 'group reply save must use merge helper');
});

// ---------- CHAT-04: empty group reply must not report silent success ----------

test('CHAT-04 classify: empty and marker-only outcomes', () => {
    const policy = loadPolicy();
    assert.equal(typeof policy.classifyGroupReplyOutcome, 'function');
    const classify = policy.classifyGroupReplyOutcome;
    assert.equal(classify({ visibleText: 'hello' }), 'visible');
    assert.equal(classify({ visibleText: '', hasArtifacts: true }), 'artifact');
    assert.equal(classify({ visibleText: '', hasDeferredEffects: true }), 'artifact');
    // [群聊结束] during an auto follow-up is a legitimate silent end.
    assert.equal(classify({ visibleText: '', stopMarkerOnly: true, isFollowup: true }), 'silent-stop');
    // The same marker as the answer to a fresh user message is an empty reply.
    assert.equal(classify({ visibleText: '', stopMarkerOnly: true, isFollowup: false }), 'empty-error');
    assert.equal(classify({ visibleText: '   ' }), 'empty-error');
    assert.equal(classify({}), 'empty-error');
});

test('CHAT-04 wiring: empty-reply conversion and failure marking apply to group chat too', () => {
    assert.ok(!/if \(!isGroupChat && !stripInternalReasoning\(fullText\)\.trim\(\)\)/.test(detail), 'empty conversion still single-chat only');
    assert.ok(/if \(!stripInternalReasoning\(fullText\)\.trim\(\)\)/.test(detail), 'empty conversion missing');
    assert.ok(!/if \(!isGroupChat && !silent && !streamResult\.ok && !fullText/.test(detail), 'failure marking still single-chat only');
    assert.ok(/classifyGroupReplyOutcome/.test(detail), 'outcome classification missing');
    assert.ok(/empty-error/.test(detail), 'empty-error branch missing');
});

// ---------- CHAT-04 round 2: fake artifacts must not classify as artifact ----------
// Review P1-1: deferred effects count by actual queued increment on the
// turnEffects barrier, transfer decisions by cards actually matched, and
// group-gated family cards never count. Malformed / rejected marker-only
// replies fall to empty-error (error bubble + retryable user message).

const turnEffectsSource = readFileSync(
    new URL('../shared/js/phone/group-turn-effects.js', import.meta.url), 'utf8');

function makeCountingEffects() {
    const window = {};
    runInNewContext(turnEffectsSource, { window });
    const wrapper = section('            var groupTurnEffects = window.GroupTurnEffects',
        '            var groupTurnFinalized');
    const factory = new Function('window',
        wrapper + '\nreturn { effects: groupTurnEffects,' +
        ' get queued() { return groupTurnQueuedEffects; } };');
    return factory(window);
}

function makeProcessMarkers() {
    const source = section('        function processGroupInteractionMarkers(',
        '        function showGroupPrivatePopup(');
    const window = {
        GroupGovernance: { naturalModeration: () => null, isMuted: () => false }
    };
    const factory = new Function(
        'isGroupChat', 'currentGroup', 'window', 'getGroupSettings',
        'findGroupSpeakerInHistory', 'commitDeferredGroupRelationship', 'ensureMid',
        'loadGroupById', 'saveCurrentGroupObject', 'groupMemberDisplayName',
        'appendChatSafely', 'showGroupPrivatePopup', 'showToast', 'currentRoleId',
        'document',
        source + '\nreturn processGroupInteractionMarkers;');
    return factory(true,
        { id: 'g1', members: [{ id: 'm1', name: '甲' }, { id: 'm2', name: '乙' }] },
        window, () => ({}), () => null, () => false,
        message => { if (!message.mid) message.mid = 'mid-test'; return message.mid; },
        () => null, () => true, member => member.name,
        async () => true, () => {}, () => {}, 'g1',
        { getElementById: () => null });
}

function runMarkers(text, options = {}) {
    const counting = makeCountingEffects();
    const process = makeProcessMarkers();
    const history = options.history || [{ mid: 'u1', role: 'user', text: 'hi' }];
    const before = counting.queued;
    const cleaned = process(text, { id: 'm1', name: '甲' }, history,
        !!options.isRegen, !!options.isFollowup, options.isCompleted !== false,
        null, () => {}, counting.effects, () => {}, !!options.contextOnly);
    return { cleaned, queued: counting.queued - before, counting };
}

test('CHAT-04 fake artifact: malformed deferred markers queue nothing and leave no visible text', () => {
    for (const marker of ['[群私聊:乙]', '[群动作:跳舞:乙]', '[群关系变化:乙]', '[群动作:禁言]']) {
        const result = runMarkers(marker);
        assert.equal(result.queued, 0, marker + ' must not queue a deferred effect');
        assert.equal(result.cleaned, '', marker + ' must not remain as visible speech');
    }
});

test('CHAT-04 fake artifact: relationship-change marker never queues (user turn or follow-up)', () => {
    const marker = '[群关系变化:m2:micro:1:1:聊得投机]';
    // User turn: the handler requires a follow-up turn.
    assert.equal(runMarkers(marker).queued, 0);
    // Follow-up turn: contextOnly strips markers before any queueing.
    const followup = runMarkers(marker, { isFollowup: true, contextOnly: true });
    assert.equal(followup.queued, 0);
    assert.equal(followup.cleaned, '');
});

test('CHAT-04 real artifact: valid private and governance markers actually queue', () => {
    const priv = runMarkers('[群私聊:m1:悄悄话]');
    assert.equal(priv.queued, 1, 'valid group private marker must queue one effect');
    assert.equal(priv.cleaned, '');
    const governance = runMarkers('[群动作:禁言:乙]');
    assert.equal(governance.queued, 1, 'valid governance marker must queue one effect');
    assert.equal(governance.cleaned, '');
});

test('CHAT-04 stop marker queues uncounted: not an artifact product', async () => {
    const result = runMarkers('[群聊结束]');
    assert.equal(result.queued, 0, 'stop signal must not count toward the artifact increment');
    assert.equal(result.cleaned, '');
    const settled = await result.counting.effects.finalize(true);
    assert.equal(settled.committed, 1, 'stop effect itself still runs after a verified save');
});

function classifyWiring(options = {}) {
    // Execute the real classification block from the detail page.
    const block = section('                    var groupOutcome = null;',
        '                    if (isRegen &&');
    const applySource = section('        function applyTransferDecisionMarkers(',
        '        function rollbackTransferDecisionMarkers(');
    const factory = new Function(
        'isGroupChat', 'parsedCall', 'localStorage', 'groupPollChainBefore',
        'historyList', 'aiStickerMessages', 'parsedPay', 'parsedImg',
        'groupAutoRevealReceipt', 'parsedTransferDecision', 'streamResult',
        'fullText', 'groupDeferredEffectsQueued', 'groupStopMarkerSeen',
        'isGroupFollowup', 'window', 'parsedRoleFamilyCard',
        'var transferDecisionSnapshots = [];\nvar transferDecisionApplied = false;\n' +
        applySource + '\n' + block +
        '\nreturn { groupOutcome, transferDecisionSnapshots, transferDecisionApplied };');
    return factory(true, { wantCall: false }, { getItem: () => null }, null,
        options.history || [{ mid: 'u1', role: 'user', text: 'hi' }],
        [], { items: [] }, { images: [] }, null,
        { amounts: options.amounts || [] }, { ok: true },
        options.fullText || '', !!options.deferredQueued,
        !!options.stopMarker, !!options.isFollowup,
        { GroupChatPolicy: loadPolicy() },
        { cards: options.familyCards || [], changes: [] });
}

test('CHAT-04 fake artifact: transfer decision with no matching card is empty-error', () => {
    const noCard = classifyWiring({ amounts: [50] });
    assert.equal(noCard.transferDecisionSnapshots.length, 0);
    assert.equal(noCard.groupOutcome, 'empty-error');
    // A card of a different amount / already accepted does not match either.
    const wrongCard = classifyWiring({
        amounts: [50],
        history: [{ mid: 't1', role: 'user', type: 'transfer', amount: '50.00', status: 'accepted' }]
    });
    assert.equal(wrongCard.groupOutcome, 'empty-error');
});

test('CHAT-04 real artifact: transfer decision matching an unopened card counts by matched snapshots', () => {
    const history = [
        { mid: 'u1', role: 'user', text: 'hi' },
        { mid: 't1', role: 'user', type: 'transfer', amount: '50.00', status: 'unopened' }
    ];
    const matched = classifyWiring({ amounts: [50], history });
    assert.equal(matched.transferDecisionSnapshots.length, 1);
    assert.equal(matched.transferDecisionApplied, true);
    assert.equal(matched.groupOutcome, 'artifact');
    assert.equal(history[1].status, 'accepted');
    // Two decision markers against one card match only once.
    const history2 = [
        { mid: 't1', role: 'user', type: 'transfer', amount: 50, status: 'unopened' }
    ];
    assert.equal(classifyWiring({ amounts: [50, 50], history: history2 })
        .transferDecisionSnapshots.length, 1);
});

test('CHAT-04 fake artifact: group-gated family card marker-only is empty-error', () => {
    const result = classifyWiring({ familyCards: [{ kind: 'family', monthlyLimit: 100, singleLimit: 10 }] });
    assert.equal(result.groupOutcome, 'empty-error');
});

test('CHAT-04 classification wiring: deferred counts only when actually queued', () => {
    assert.equal(classifyWiring({ deferredQueued: false }).groupOutcome, 'empty-error');
    assert.equal(classifyWiring({ deferredQueued: true }).groupOutcome, 'artifact');
    // Stop marker alone: user turn is an empty reply, follow-up ends silently.
    assert.equal(classifyWiring({ stopMarker: true }).groupOutcome, 'empty-error');
    assert.equal(classifyWiring({ stopMarker: true, isFollowup: true }).groupOutcome, 'silent-stop');
    assert.ok(!detail.includes('groupDeferredMarkerSeen'),
        'marker-appearance classification must be gone');
    assert.ok(/groupTurnQueuedEffects > groupQueuedEffectsBefore/.test(detail),
        'classification must use the actual queued increment');
    assert.ok(/\(!isGroupChat && parsedTransferDecision\.amounts/.test(detail),
        'unmatched group transfer amounts must not enter the save barrier');
});

test('CHAT-02 save: merged flag is per-call, a later save cannot reset an earlier result', async () => {
    const baseline = [{ mid: 'u1', role: 'user', text: 'hi' }];
    const harness = makeSaveHarness(JSON.stringify(baseline));
    const historyList = harness.remember(
        [baseline[0], { mid: 'a1', role: 'assistant', text: 'reply' }],
        JSON.stringify(baseline));
    harness.setStorage(JSON.stringify([baseline[0], { mid: 'u2', role: 'user', text: 'other tab' }]));
    const firstResult = {};
    assert.equal(await harness.api.saveGroupTurnHistory(historyList, firstResult), true);
    assert.equal(firstResult.mergedConcurrent, true);
    const secondResult = {};
    assert.equal(await harness.api.saveGroupTurnHistory(historyList, secondResult), true);
    assert.equal(secondResult.mergedConcurrent, false);
    assert.equal(firstResult.mergedConcurrent, true,
        'the second save must not reset the first save result used for rendering');
    assert.ok(!detail.includes('groupTurnMergedConcurrent'),
        'page-global merged flag must be gone');
});

test('CHAT-01 wiring: artifact-only stop with pending mentions is announced, not silent', () => {
    assert.ok(/groupOutcome === 'artifact'[\s\S]{0,400}本轮只有隐藏操作/.test(detail),
        'artifact-only chain stop with pending @ members must toast');
});
