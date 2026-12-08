import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const visionSource = fs.readFileSync(path.join(process.cwd(), 'shared/js/phone/chat-image-vision.js'), 'utf8');
const contextSource = fs.readFileSync(path.join(process.cwd(), 'shared/js/phone/chat-context-policy.js'), 'utf8');

function createVision() {
  const window = {};
  vm.runInNewContext(visionSource, { window }, { filename: 'chat-image-vision.js' });
  return window.ChatImageVision;
}

function createContextPolicy() {
  const window = {};
  vm.runInNewContext(contextSource, { window }, { filename: 'chat-context-policy.js' });
  return window.ChatContextPolicy;
}

const dataUrl = (value) => 'data:image/jpeg;base64,' + String(value).replace(/[^A-Za-z0-9+/=]/g, 'A');

test('only explicitly selected user image messages are hydrated for the current request', async () => {
  const api = createVision();
  const history = [
    { role: 'user', type: 'image', mid: 'old-image', assetId: 'as_old' },
    { role: 'assistant', text: '看到了。', mid: 'reply-1' },
    { role: 'user', type: 'image', mid: 'new-image', assetId: 'as_new', text: '[图片]' },
    { role: 'user', text: '看看这张。', mid: 'instruction-1' },
    { role: 'assistant', text: '这是一只猫。', mid: 'reply-2' }
  ];
  const result = await api.prepareHistory(history, ['new-image'], async (assetId) => ({
    ok: true, value: dataUrl(assetId)
  }));
  assert.deepEqual(Array.from(result.images, (item) => item.mid), ['new-image']);
  assert.equal(result.history[0].visionDataUrl, undefined);
  assert.equal(result.history[2].visionDataUrl, dataUrl('as_new'));
  assert.equal(history[2].visionDataUrl, undefined, 'stored history objects are not mutated');
  assert.equal(result.failed, 0);
});

test('image hydration rejects unresolved, non-image, and oversized data URLs', async () => {
  const api = createVision();
  const history = [
    { role: 'user', type: 'image', mid: 'bad-1', assetId: 'broken' },
    { role: 'user', type: 'image', mid: 'bad-2', img: 'data:text/html;base64,AAAA' },
    { role: 'assistant', type: 'image', mid: 'not-user', img: dataUrl('AAAA') }
  ];
  const result = await api.prepareHistory(history, ['bad-1', 'bad-2', 'not-user'], async () => ({
    ok: false
  }));
  assert.equal(result.images.length, 0);
  assert.equal(result.failed, 3);
  assert.equal(result.omitted, 1, 'the selected assistant image is not an eligible user image');
});

test('vision history is limited to four selected images and preserves original message order', async () => {
  const api = createVision();
  const history = Array.from({ length: 6 }, (_, index) => ({
    role: 'user', type: 'image', mid: 'image-' + index, img: dataUrl('IMG' + index)
  }));
  const result = await api.prepareHistory(history, history.map((message) => message.mid));
  assert.equal(result.images.length, 4);
  assert.deepEqual(Array.from(result.images, (item) => item.mid), ['image-0', 'image-1', 'image-2', 'image-3']);
  assert.equal(result.omitted, 2);
});

test('avatar candidate prompts are issued only for explicit single-avatar or couple-pair requests', () => {
  const api = createVision();
  const images = [{ mid: 'message-1' }, { mid: 'message-2' }];
  assert.equal(api.buildAvatarCandidatePrompt([], '帮我们配一组情头'), '');
  assert.equal(api.buildAvatarCandidatePrompt(images), '', 'image content alone never grants save intent');

  const pairPrompt = api.buildAvatarCandidatePrompt(images, '帮我们把这两张配成一组情头');
  assert.ok(pairPrompt.includes('明确授予'));
  assert.ok(pairPrompt.includes('[[MAOMAO_AVATAR_PAIR:编号A,编号B]]'));
  assert.equal(pairPrompt.includes('[[MAOMAO_AVATAR_CANDIDATE:编号]]'), false);

  const singlePrompt = api.buildAvatarCandidatePrompt(images, '帮你把第2张设为头像');
  assert.ok(singlePrompt.includes('[[MAOMAO_AVATAR_CANDIDATE:编号]]'));
  assert.equal(singlePrompt.includes('[[MAOMAO_AVATAR_PAIR:编号A,编号B]]'), false);
});

test('avatar intent is classified from current user text and rejects negated or ambiguous requests', () => {
  const api = createVision();
  assert.equal(api.classifyAvatarIntent('帮你换头像'), 'single');
  assert.equal(api.classifyAvatarIntent('能不能帮你换头像？'), 'single');
  assert.equal(api.classifyAvatarIntent('帮我选个头像'), 'single');
  assert.equal(api.classifyAvatarIntent('帮你选一个适合的头像'), 'single');
  assert.equal(api.classifyAvatarIntent('把这张存到头像库'), 'single');
  assert.equal(api.classifyAvatarIntent('把这张当头像'), 'single');
  assert.equal(api.classifyAvatarIntent('Please set another avatar'), 'single');
  assert.equal(api.classifyAvatarIntent('帮我们把这两张配成一组情头'), 'pair');
  assert.equal(api.classifyAvatarIntent('我要一对情侣头像'), 'pair');
  assert.equal(api.classifyAvatarIntent('我想要情头'), 'pair');
  assert.equal(api.classifyAvatarIntent('给我一对情头'), 'pair');
  assert.equal(api.classifyAvatarIntent('给我一对头像'), 'pair');
  assert.equal(api.classifyAvatarIntent('给我们配一对情侣头像'), 'pair');
  assert.equal(api.classifyAvatarIntent('我们做一组情头'), 'pair');
  assert.equal(api.classifyAvatarIntent('把这俩弄成一对情头'), 'pair');
  assert.equal(api.classifyAvatarIntent('我想配一组情头'), 'pair');
  assert.equal(api.classifyAvatarIntent('我想要一对情头'), 'pair');
  assert.equal(api.classifyAvatarIntent('我想看看这组情头'), 'none');
  assert.equal(api.classifyAvatarIntent('我想看看情头'), 'none');
  assert.equal(api.classifyAvatarIntent('我要看看情头'), 'none');
  assert.equal(api.classifyAvatarIntent('我要看看一组情头'), 'none');
  assert.equal(api.classifyAvatarIntent('我想看看怎么换头像'), 'none');
  assert.equal(api.classifyAvatarIntent('这张适合做头像吗？'), 'none');
  assert.equal(api.classifyAvatarIntent('这张能当头像吗？'), 'none');
  assert.equal(api.classifyAvatarIntent('怎么换头像？'), 'none');
  assert.equal(api.classifyAvatarIntent('how to change an avatar'), 'none');
  assert.equal(api.classifyAvatarIntent('情头怎么配？'), 'none');
  assert.equal(api.classifyAvatarIntent('帮我看看是不是情头'), 'none');
  assert.equal(api.classifyAvatarIntent('these are matching couple avatars'), 'none');
  assert.equal(api.classifyAvatarIntent('只是看看这两张图片'), 'none');
  assert.equal(api.classifyAvatarIntent('不要帮我换头像'), 'none');
  assert.equal(api.classifyAvatarIntent('不喜欢情头'), 'none');
  assert.equal(api.classifyAvatarIntent('别把这两张配成情头'), 'none');
  assert.equal(api.classifyAvatarIntent('不要普通头像，但帮我们配一组情头'), 'pair');
});

test('only an explicitly requested current image can become one avatar candidate', () => {
  const api = createVision();
  const images = [{ index: 1, mid: 'image-a', assetId: 'as_A' }, { index: 2, mid: 'image-b', assetId: 'as_B' }];
  const parsed = api.parseAvatarCandidateReply(
    '我觉得这张更适合做头像。[[MAOMAO_AVATAR_CANDIDATE:2]][[MAOMAO_AVATAR_CANDIDATE:1]]',
    images,
    1,
    '帮你把第2张设为头像'
  );
  assert.equal(parsed.text, '我觉得这张更适合做头像。');
  assert.equal(parsed.intent, 'single');
  assert.equal(parsed.candidates.length, 1);
  assert.equal(parsed.candidates[0].mid, 'image-b');
});

test('model markers cannot save avatars when current user text did not authorize that operation', () => {
  const api = createVision();
  const images = [
    { index: 1, mid: 'image-a', assetId: 'as_A' },
    { index: 2, mid: 'image-b', assetId: 'as_B' }
  ];
  assert.equal(api.parseAvatarCandidateReply(
    '这张照片里有一只猫。[[MAOMAO_AVATAR_CANDIDATE:1]]', images, 1, '看看这张照片'
  ).candidates.length, 0);
  assert.equal(api.parseAvatarCandidateReply(
    '[[MAOMAO_AVATAR_PAIR:1,2]]', images, 1, '这两张是什么风格？'
  ).pairs.length, 0);
  assert.equal(api.parseAvatarCandidateReply(
    '[[MAOMAO_AVATAR_PAIR:1,2]]', images, 1, '不要配情头'
  ).pairs.length, 0);
  assert.equal(api.parseAvatarCandidateReply(
    '[[MAOMAO_AVATAR_CANDIDATE:1]]', images, 1, '帮我们把这两张配成情头'
  ).candidates.length, 0);
});

test('ordinary image sharing, invalid indexes, disabled turns and partial markers never add candidates', () => {
  const api = createVision();
  const images = [{ index: 1, mid: 'image-a', assetId: 'as_A' }];
  assert.equal(api.parseAvatarCandidateReply('这张照片里有一只猫。', images, 1, '看看这张').candidates.length, 0);
  assert.equal(api.parseAvatarCandidateReply('头像 [[MAOMAO_AVATAR_CANDIDATE:8]]', images, 1, '帮你把这张设为头像').candidates.length, 0);
  assert.equal(api.parseAvatarCandidateReply('我收到了 [[MAOMAO_AVATAR_CANDIDATE:1]]', images, 0, '帮你把这张设为头像').candidates.length, 0);
  assert.equal(api.stripAvatarCandidateMarker('回复 [[MAOMAO_AVATAR_CANDIDATE:'), '回复');
});

test('context policy emits OpenAI-compatible multimodal user content only when a vision URL is attached', () => {
  const policy = createContextPolicy();
  const history = [
    { role: 'user', type: 'image', mid: 'image-1', text: '[图片]', visionDataUrl: dataUrl('PHOTO'), visionIndex: 3 },
    { role: 'user', text: '这是什么？' },
    { role: 'user', type: 'image', mid: 'image-2', text: '[图片]' }
  ];
  const mapped = policy.mapHistoryToApiMessages(history, (value) => value, {});
  assert.equal(Array.isArray(mapped[0].content), true);
  assert.equal(mapped[0].content[0].type, 'text');
  assert.equal(mapped[0].content[1].type, 'image_url');
  assert.equal(mapped[0].content[1].image_url.url, dataUrl('PHOTO'));
  assert.ok(mapped[0].content[0].text.includes('[本轮图片编号：3]'));
  assert.equal(mapped[1].content, '这是什么？');
  assert.equal(mapped[2].content, '[图片]');
  assert.equal(mapped.length, 3, 'legacy images without an explicitly resolved vision URL stay textual');
});


const chatDetailSource = fs.readFileSync(
  path.join(process.cwd(), 'chat/chat/chat-detail.html'), 'utf8'
);
const chatExtrasSource = fs.readFileSync(
  path.join(process.cwd(), 'chat/chat/js/chat-extras.js'), 'utf8'
);
const avatarLibrarySource = fs.readFileSync(
  path.join(process.cwd(), 'shared/js/phone/role-avatar-library.js'), 'utf8'
);
const serviceWorkerSource = fs.readFileSync(path.join(process.cwd(), 'sw.js'), 'utf8');
const characterManagerSource = fs.readFileSync(path.join(process.cwd(), 'worldbook/characters/js/characters-manager.js'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));

test('chat plus-image upload stores Blob assets and chat history stores only asset references', () => {
  assert.ok(chatExtrasSource.includes("ownerType: 'chat-message'"));
  assert.ok(chatExtrasSource.includes('putBlob(blob'));
  assert.ok(chatExtrasSource.includes("type: 'image'"));
  assert.ok(chatExtrasSource.includes('assetId: String(stored.value.assetId)'));
  assert.ok(chatExtrasSource.includes("attachmentSource: 'upload'"));
  assert.equal(chatExtrasSource.includes('img: dataUrl'), false);
});

test('user image shares require first-use privacy confirmation and pass only current image mids to sendMsg', () => {
  // Both V19 media entry points must pass through the existing first-use consent.
  assert.match(chatExtrasSource, /function featImage\(\)\s*\{\s*confirmChatImagePrivacy\(function \(\) \{ openChatImagePicker\(false\); \}\);\s*\}/);
  assert.match(chatExtrasSource, /function featCamera\(\)\s*\{\s*confirmChatImagePrivacy\(function \(\) \{ openChatImagePicker\(true\); \}\);\s*\}/);
  assert.ok(chatExtrasSource.includes('if (cancel) cancel.onclick = closeModal;'));
  assert.ok(chatExtrasSource.includes('if (!files.length) return;'));
  assert.ok(chatExtrasSource.includes('saveChatImageBatch(files);'));
  assert.ok(chatExtrasSource.includes('chatImagePrivacyContinue'));
  assert.ok(chatExtrasSource.includes('本轮图片会提交给你配置的 AI 服务'));
  assert.ok(chatExtrasSource.includes('maomao_chat_image_privacy_v1'));
  assert.ok(chatExtrasSource.includes('visionImageMids'));
  assert.ok(chatExtrasSource.includes("options.visionImageMids"));
  assert.ok(chatExtrasSource.includes('Math.min(files.length, maxFiles)'));
});

test('AI sees current-turn images and can only add an explicit avatar candidate after a successful reply', () => {
  assert.ok(chatDetailSource.includes('chat-image-vision.js?v=20261113v1'));
  assert.match(chatDetailSource, /role-avatar-library\.js\?v=20261121avatar\d+/, 'chat loads a versioned role avatar library');
  assert.ok(chatDetailSource.indexOf('storage/media-repository.js') < chatDetailSource.indexOf('role-avatar-library.js'));
  assert.ok(chatDetailSource.includes('ChatImageVision.prepareHistory'));
  assert.ok(chatDetailSource.includes('visionImageMids'));
  assert.ok(chatDetailSource.includes('buildAvatarCandidatePrompt'));
  assert.ok(chatDetailSource.includes('parseAvatarCandidateReply'));
  assert.ok(chatDetailSource.includes('avatarCandidateLimit,\n                            text'));
  assert.ok(chatDetailSource.includes('buildAvatarCandidatePrompt(avatarCandidateImages, text)'));
  assert.ok(chatDetailSource.includes('streamResult.ok'));
  assert.ok(chatDetailSource.includes('window.RoleAvatarLibrary.addAsset'));
  assert.match(chatDetailSource, /if\s*\(replySaved\s*&&\s*!isGroupChat\s*&&\s*window\.RoleAvatarLibrary/);
  assert.ok(chatDetailSource.includes("source: 'chat'"));
  assert.ok(chatDetailSource.includes('var avatarPairs = parsedAvatarCandidate.pairs || [];'));
  assert.ok(chatDetailSource.includes('window.RoleAvatarLibrary.addAssetPair'));
  assert.ok(avatarLibrarySource.includes('function addAssetPair(roleId, firstAssetId, secondAssetId, options)'));
});

test('ordinary group, background and non-image silent turns cannot add avatar candidates', () => {
  assert.ok(chatDetailSource.includes('!isGroupChat && !isRegen && !contextOnly && (!silent || visionImageMids.length)'));
  assert.ok(chatDetailSource.includes('streamResult.ok && !isGroupChat && !isRegen'));
  assert.ok(chatDetailSource.includes('avatarCandidateImages.length'));
  assert.ok(chatDetailSource.includes('avatarCandidateLimit'));
});

test('candidate assets share the original media blob and do not change the active avatar', () => {
  assert.ok(avatarLibrarySource.includes('function addAsset(roleId, assetId, options)'));
  assert.ok(avatarLibrarySource.includes('media.getAsset(assetId)'));
  assert.ok(avatarLibrarySource.includes("media.addRef(assetId, OWNER_TYPE, String(roleId))"));
  assert.ok(avatarLibrarySource.includes("source: options.source === 'legacy' ? 'legacy' : (options.source === 'chat' ? 'chat' : 'upload')"));
  assert.match(avatarLibrarySource,
    /media\.addRef\(assetId, OWNER_TYPE, String\(roleId\)\)[\s\S]*?var latestResult = readStateResult\(roleId\);[\s\S]*?var latest = latestResult\.value/);
  assert.ok(avatarLibrarySource.includes("activeId: latest.activeId, items: [item].concat(latest.items)"));
  assert.ok(avatarLibrarySource.includes("return { ok: true, value: copyItem(item, next.activeId), meta: { linked: true } }"));
});

test('deleted chat images release only chat references after single or bulk deletion is saved', () => {
  assert.ok(chatDetailSource.includes('function releaseDeletedChatImageReferences(messages)'));
  assert.ok(chatDetailSource.includes("String(message.assetId),\n                        'chat-message',"));
  const single = chatDetailSource.slice(chatDetailSource.indexOf('function deleteOneMessage(bubbleId)'));
  const bulk = chatDetailSource.slice(chatDetailSource.indexOf("document.getElementById('selectDeleteBtn').addEventListener"));
  // Both single and bulk deletion now share the same locked compare-and-swap path.
  for (const [handler, saveCall] of [
    [single, 'if (!await replaceChatSafely(list, keep))'],
    [bulk, 'if (!await replaceChatSafely(originalSnapshot, keep))']
  ]) {
    const save = handler.indexOf(saveCall);
    const release = handler.indexOf('releaseDeletedChatImageReferences(removedMessages)');
    assert.ok(save >= 0 && release > save, 'reference cleanup must follow a successful, verified save');
    assert.match(handler.slice(save, release), /删除失败[\s\S]*?return;/);
    assert.match(handler.slice(0, release), /removedMessages = list\.filter\(function \(m\) \{ return !keptMids\.has/);
  }
  assert.match(single, /await replaceChatSafely\(list, keep\)/);
  assert.match(single, /rerenderFromList\(loadMessages\(\)\)/);
  assert.doesNotMatch(single.slice(0, single.indexOf('releaseDeletedChatImageReferences(removedMessages)')), /saveMessages\(/);
  assert.match(bulk, /await replaceChatSafely\(originalSnapshot, keep\)/);
  assert.doesNotMatch(bulk.slice(0, bulk.indexOf('releaseDeletedChatImageReferences(removedMessages)')),
    /saveMessages\(/);
  assert.ok(chatExtrasSource.includes('releaseDeletedChatImageReferences(previousMessages)'));
  assert.ok(chatDetailSource.includes('window.releaseDeletedChatImageReferences = releaseDeletedChatImageReferences'));
});

test('PWA shell and package contracts include the chat vision runtime', () => {
  const currentCacheVersion = Number(serviceWorkerSource.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)'/m)?.[1] || 0);
  assert.ok(currentCacheVersion >= 203, 'PWA app shell must not regress below feature minimum v203');
  assert.ok(serviceWorkerSource.includes('chat-image-vision.js?v=20261113v1'));
  assert.ok(serviceWorkerSource.includes('chat-context-policy.js?v=20261118historybudget1'));
  const extrasVersion = chatDetailSource.match(/src="js\/(chat-extras\.js\?t=[^"]+)"/)?.[1];
  assert.ok(extrasVersion, 'chat details load versioned extras');
  assert.ok(serviceWorkerSource.includes("'./chat/chat/js/" + extrasVersion + "'"),
    'PWA precaches the exact extras URL used by chat details');
  assert.ok(packageJson.scripts['test:chat:image-vision']);
  assert.ok(packageJson.scripts['test:chat:contract'].includes('tests/chat-image-vision.test.mjs'));
});


test('forwarding an asset-backed chat image adds a destination chat reference', () => {
  const forwardStart = chatDetailSource.indexOf('async function forwardMessage(resolved, targetId, targetName) {');
  const forwardEnd = chatDetailSource.indexOf('// 点 AI 头像', forwardStart);
  assert.ok(forwardStart >= 0 && forwardEnd > forwardStart, 'real forward handler must exist');
  const forwardBody = chatDetailSource.slice(forwardStart, forwardEnd);
  // The destination storage guard must run before any image ref is acquired.
  // A previous test required 'var msg' to be the first statement and broke
  // when forwarding was made safe against missing/corrupt target history.
  const storageGuard = forwardBody.indexOf("typeof historyStorage.appendIf !== 'function'");
  const messageRead = forwardBody.indexOf('var msg = resolved.message;');
  const imageRef = forwardBody.indexOf("_chatImageMediaRepo.addRef(fwd.assetId, 'chat-message', String(fwd.mid))");
  const append = forwardBody.indexOf('historyStorage.appendIf(targetId, fwd, null, [])');
  assert.ok(storageGuard >= 0 && messageRead > storageGuard,
    'destination storage is validated before accessing forwarded message');
  assert.ok(imageRef > messageRead && append > imageRef,
    'forwarded image ref is linked before writing destination history');
  assert.ok(chatDetailSource.includes("_chatImageMediaRepo.addRef(fwd.assetId, 'chat-message', String(fwd.mid))"));
  assert.ok(chatDetailSource.includes('fwd.assetId = String(msg.assetId)'));
  // A definitive failed append must roll back the image ref, but an uncertain
  // readback may have persisted the message and must keep its media alive.
  assert.ok(forwardBody.includes('var unverified = saved.meta && saved.meta.writeMayHavePersisted;'));
  assert.ok(forwardBody.includes('if (linkedImageRef && !unverified)'));
  assert.ok(forwardBody.includes('await _chatImageMediaRepo.removeRef(fwd.assetId'));
});

test('paired avatar markers resolve two distinct current images and never collapse into two unrelated singles', () => {
  const api = createVision();
  const images = [
    { index: 1, mid: 'image-a', assetId: 'as_A' },
    { index: 2, mid: 'image-b', assetId: 'as_B' },
    { index: 3, mid: 'image-c', assetId: 'as_C' }
  ];
  const parsed = api.parseAvatarCandidateReply(
    '这两张是一组情头。[[MAOMAO_AVATAR_PAIR:2,1]][[MAOMAO_AVATAR_CANDIDATE:3]]',
    images,
    1,
    '帮我们把这两张配成一组情头'
  );
  assert.equal(parsed.text, '这两张是一组情头。');
  assert.equal(parsed.pairs.length, 1);
  assert.deepEqual(Array.from(parsed.pairs[0].images, image => image.mid), ['image-b', 'image-a']);
  assert.equal(parsed.candidates.length, 0, 'a valid pair takes precedence over individual candidate markers');
});

test('pair recognition rejects two message rows that reference the same underlying media asset', () => {
  const api = createVision();
  const sharedAssetId = 'as_' + 'A'.repeat(32);
  const images = [
    { index: 1, mid: 'message-a', assetId: sharedAssetId },
    { index: 2, mid: 'message-b', assetId: sharedAssetId }
  ];
  const parsed = api.parseAvatarCandidateReply('[[MAOMAO_AVATAR_PAIR:1,2]]', images, 1, '帮我们把这两张配成情头');
  assert.equal(parsed.pairs.length, 0);
  assert.equal(parsed.candidates.length, 0);
});

test('invalid, repeated, unavailable, and interrupted pair markers never create a relationship', () => {
  const api = createVision();
  const images = [
    { index: 1, mid: 'image-a', assetId: 'as_A' },
    { index: 2, mid: 'image-b', assetId: 'as_B' }
  ];
  assert.equal(api.parseAvatarCandidateReply('[[MAOMAO_AVATAR_PAIR:1,1]]', images, 1, '帮我们把这两张配成情头').pairs.length, 0);
  assert.equal(api.parseAvatarCandidateReply('[[MAOMAO_AVATAR_PAIR:1,8]]', images, 1, '帮我们把这两张配成情头').pairs.length, 0);
  assert.equal(api.parseAvatarCandidateReply('[[MAOMAO_AVATAR_PAIR:1,2]]', images, 0, '帮我们把这两张配成情头').pairs.length, 0);
  assert.equal(api.parseAvatarCandidateReply('[[MAOMAO_AVATAR_PAIR:1,2', images, 1, '帮我们把这两张配成情头').pairs.length, 0);
  assert.equal(api.stripAvatarCandidateMarker('回复 [[MAOMAO_AVATAR_PAIR:'), '回复');
});

test('profile archive renders paired previews and supports switching either side or unlinking only the relation', () => {
  assert.ok(characterManagerSource.includes('id="avatarPairList"'));
  assert.ok(characterManagerSource.includes('getPairs(roleId)'));
  assert.ok(characterManagerSource.includes('data-avatar-pair-asset'));
  assert.ok(characterManagerSource.includes('data-avatar-pair-action="use"'));
  assert.ok(characterManagerSource.includes('data-avatar-pair-action="swap"'));
  assert.ok(characterManagerSource.includes('swapRoleAvatarPair'));
  assert.ok(characterManagerSource.includes('data-avatar-pair-label-input'));
  assert.ok(characterManagerSource.includes('data-saved-value'));
  assert.ok(characterManagerSource.includes('content.onkeydown = function (event)'));
  assert.ok(characterManagerSource.includes("if (event.key === 'Enter')"));
  assert.ok(characterManagerSource.includes('event.isComposing || event.keyCode === 229'));
  assert.ok(characterManagerSource.includes("else if (event.key === 'Escape')"));
  assert.ok(characterManagerSource.includes('renameRoleAvatarPair'));
  assert.ok(characterManagerSource.includes('library.renamePair(roleId, pairId, label)'));
  assert.ok(avatarLibrarySource.includes('renamePair: renamePair'));
  assert.ok(avatarLibrarySource.includes('swapPair: swapPair'));
  assert.ok(avatarLibrarySource.includes('getPairForAvatar: getPairForAvatar'));
  assert.ok(characterManagerSource.includes('library.getPairForAvatar(roleId, item.id)'));
  assert.ok(characterManagerSource.includes('unlinkRoleAvatarPair'));
  assert.ok(characterManagerSource.includes('library.unlinkPair(roleId, pairId)'));
  assert.ok(characterManagerSource.includes('两张原图仍保留在收藏中'), 'unlinking retains both original portraits');
});

test('portrait archive provides a two-image manual pairing fallback for AI recognition misses', () => {
  assert.ok(characterManagerSource.includes('id="avatarPairBuilder"'));
  assert.ok(characterManagerSource.includes('data-avatar-pair-action="pick"'));
  assert.ok(characterManagerSource.includes('data-avatar-pair-action="create"'));
  assert.ok(characterManagerSource.includes('data-avatar-pair-action="cancel"'));
  assert.ok(characterManagerSource.includes("if (viewId !== 'profileView')"));
  assert.ok(characterManagerSource.includes("avatarPairDraftIds = [];"));
  assert.ok(characterManagerSource.includes('avatarPairDraftIds.length >= 2'));
  assert.ok(characterManagerSource.includes("label: '手动配对'"));
  assert.ok(characterManagerSource.includes('const originLabel = item.source === \'chat\''));
});

test('paired avatar library operations preserve isolated references and never change the active portrait', () => {
  assert.ok(avatarLibrarySource.includes('function linkPair(roleId, firstAvatarId, secondAvatarId, options)'));
  assert.ok(avatarLibrarySource.includes('function unlinkPair(roleId, pairId)'));
  assert.ok(avatarLibrarySource.includes('pairs: latest.pairs'));
  assert.ok(avatarLibrarySource.includes("return Promise.resolve(failure('PAIR_EXISTS'"));
  assert.ok(avatarLibrarySource.includes('getPairs: getPairs'));
  assert.ok(avatarLibrarySource.includes('unlinkPair: unlinkPair'));
});

test('paired portraits cannot be removed from the archive before the pair is unlinked', () => {
  assert.ok(characterManagerSource.includes('active || isPaired ?'));
  assert.ok(characterManagerSource.includes('先解除配对再移除'));
  assert.ok(characterManagerSource.includes('data-avatar-pair-action="unlink"'));
});

test('role deletion waits for portrait cleanup and persists retryable failures', () => {
  assert.ok(characterManagerSource.includes('async function handleDeleteRole(id)'));
  assert.ok(characterManagerSource.includes('await library.removeRole(String(id))'));
  assert.ok(characterManagerSource.includes('ROLE_AVATAR_CLEANUP_QUEUE_KEY'));
  assert.ok(characterManagerSource.includes('enqueueRoleAvatarCleanup(id)'));
  assert.ok(characterManagerSource.includes('retryPendingRoleAvatarCleanup()'));
  assert.ok(characterManagerSource.includes("try {\n        renderRoleList();\n    } catch (error)"));
  assert.ok(characterManagerSource.includes("角色已删除，但当前联系人状态暂时无法清理"));
  assert.ok(characterManagerSource.includes('function writeRoleAvatarCleanupQueue(queue)'));
});


test('active avatar changes require an explicit character change instruction', () => {
  const api = createVision();
  for (const text of ['把这张设为你的头像', '换个头像', '请把这张换成你的头像']) {
    assert.equal(api.requestsAvatarChange(text), true, text);
  }
  for (const text of ['收藏这张头像', '这张适合做头像吗', '不要换头像', '帮我换头像', '把这张设为我的头像', '这两张配成情头', '只收藏，不要换头像']) {
    assert.equal(api.requestsAvatarChange(text), false, text);
  }
});
