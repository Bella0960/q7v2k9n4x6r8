import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const source = fs.readFileSync(path.join(process.cwd(), 'shared/js/phone/role-avatar-library.js'), 'utf8');
const mediaRepositorySource = fs.readFileSync(
  path.join(process.cwd(), 'shared/js/phone/storage/media-repository.js'), 'utf8'
);

function createLibrary(seed, options = {}) {
  const optionKeys = ['failWrites', 'failMedia', 'failAddRefFor', 'failRemoveRefFor', 'failRemoveAssetFor', 'failListByOwner', 'retainAssets', 'deferPutBlob', 'deferGetAssetFor', 'failChatPairWrite', 'failChatPairRemove'];
  if (seed && Object.keys(seed).some(key => optionKeys.includes(key)) && !Object.keys(options).length) {
    options = seed;
    seed = {};
  }
  const values = new Map(Object.entries(seed || {}));
  const assets = new Map();
  const refs = new Set();
  const contentAssets = new Map();
  let sequence = 0;
  const localStorage = {
    get length() {
      if (options.failReads) throw new Error('storage unavailable');
      return values.size;
    },
    key(index) {
      if (options.failReads) throw new Error('storage unavailable');
      return Array.from(values.keys())[index] || null;
    },
    getItem(key) {
      if (options.failReads) throw new Error('storage unavailable');
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      if (options.failWrites || (options.failCharacterWrite && key === 'ai_custom_characters') ||
        (options.failChatPairWrite && key.startsWith('maomao_chat_pair_user_avatar_v1_'))) throw new Error('storage quota');
      values.set(key, String(value));
    },
    removeItem(key) {
      if (options.failWrites ||
        (options.failChatPairRemove && key.startsWith('maomao_chat_pair_user_avatar_v1_'))) {
        throw new Error('storage quota');
      }
      values.delete(key);
    }
  };
  class MediaRepository {
    putBlob(input, opts) {
      if (options.failMedia) return Promise.resolve({ ok: false, error: { code: 'DB_UNAVAILABLE', message: 'offline' } });
      if (typeof input === 'string' && contentAssets.has(input)) {
        const existingAssetId = contentAssets.get(input);
        const refKey = existingAssetId + '|' + opts.ownerType + '|' + opts.ownerId;
        const refAdded = !refs.has(refKey);
        refs.add(refKey);
        if (options.failReadsOnPutBlob) options.failReads = true;
        return Promise.resolve({
          ok: true,
          value: { assetId: existingAssetId, reused: true },
          meta: { reused: true, refAdded }
        });
      }
      sequence += 1;
      const suffix = sequence.toString(2).replace(/0/g, 'A').replace(/1/g, 'B');
      const assetId = 'as_' + suffix.padStart(32, 'A');
      assets.set(assetId, input);
      if (typeof input === 'string') contentAssets.set(input, assetId);
      const refKey = assetId + '|' + opts.ownerType + '|' + opts.ownerId;
      const refAdded = !refs.has(refKey);
      refs.add(refKey);
      if (options.failReadsOnPutBlob) options.failReads = true;
      const result = {
        ok: true,
        value: { assetId, reused: false },
        meta: { reused: false, refAdded }
      };
      if (options.deferPutBlob) {
        return new Promise(resolve => { options.releasePutBlob = () => resolve(result); });
      }
      return Promise.resolve(result);
    }
    removeRef(assetId, ownerType, ownerId) {
      if (options.failRemoveRefFor === assetId) {
        return Promise.resolve({ ok: false, error: { code: 'DB_UNAVAILABLE', message: 'write failed' } });
      }
      const removed = refs.delete(assetId + '|' + ownerType + '|' + ownerId);
      return Promise.resolve({ ok: true, value: { removed } });
    }
    addRef(assetId, ownerType, ownerId) {
      if (options.failAddRefFor === assetId) {
        return Promise.resolve({ ok: false, error: { code: 'DB_UNAVAILABLE', message: 'link failed' } });
      }
      const refKey = assetId + '|' + ownerType + '|' + ownerId;
      const added = !refs.has(refKey);
      refs.add(refKey);
      if (options.failReadsOnAddRefFor === assetId) options.failReads = true;
      return Promise.resolve({
        ok: true,
        value: { added, refCount: Array.from(refs).filter(ref => ref.startsWith(assetId + '|')).length }
      });
    }
    getAsset(assetId) {
      if (!assets.has(assetId)) return Promise.resolve({ ok: false, error: { code: 'NOT_FOUND' } });
      const stored = assets.get(assetId);
      const mimeType = stored && stored.type ? stored.type : 'image/jpeg';
      const blob = stored instanceof Blob ? stored : new Blob([String(stored)], { type: mimeType });
      const result = { ok: true, value: { asset: { mimeType }, blob } };
      if (options.deferGetAssetFor === assetId) {
        return new Promise(resolve => {
          options.releaseGetAsset = () => {
            if (options.failReadsOnGetAssetRelease) options.failReads = true;
            resolve(result);
          };
        });
      }
      return Promise.resolve(result);
    }
    removeAsset(assetId) {
      if (options.failRemoveAssetFor === assetId) {
        return Promise.resolve({ ok: false, error: { code: 'DB_UNAVAILABLE', message: 'asset deletion temporarily unavailable' } });
      }
      const remainingRefs = Array.from(refs).filter(ref => ref.startsWith(assetId + '|'));
      if (remainingRefs.length || options.retainAssets) {
        return Promise.resolve({
          ok: false,
          error: { code: 'VALIDATION_FAILED' },
          meta: { refCount: remainingRefs.length, refs: remainingRefs }
        });
      }
      assets.delete(assetId);
      return Promise.resolve({ ok: true });
    }
    listByOwner(ownerType, ownerId) {
      if (options.failListByOwner) {
        return Promise.resolve({ ok: false, error: { code: 'DB_UNAVAILABLE', message: 'owner index read failed' } });
      }
      const value = [];
      const missingIds = [];
      Array.from(refs).forEach(ref => {
        const parts = ref.split('|');
        if (parts[1] !== ownerType || parts[2] !== ownerId) return;
        if (assets.has(parts[0])) value.push({ assetId: parts[0] });
        else missingIds.push(parts[0]);
      });
      return Promise.resolve({ ok: true, value, meta: { count: value.length, missingIds } });
    }
    toDataUrl(assetId) {
      return Promise.resolve(assets.has(assetId)
        ? { ok: true, value: 'data:image/jpeg;base64,AVATAR' }
        : { ok: false, error: { code: 'NOT_FOUND' } });
    }
    toObjectUrl(assetId) {
      return Promise.resolve(assets.has(assetId)
        ? { ok: true, value: { url: 'blob:avatar/' + assetId, revoke() {} } }
        : { ok: false, error: { code: 'NOT_FOUND' } });
    }
  }
  const window = { localStorage, PhoneStorage: { MediaRepository } };
  vm.runInNewContext(source, { window }, { filename: 'role-avatar-library.js' });
  return { api: window.RoleAvatarLibrary, values, assets, refs };
}

test('a pending portrait upload cannot recreate a library after its character is deleted', async () => {
  const options = { deferPutBlob: true };
  const { api, assets, refs } = createLibrary({}, options);
  const pending = api.add('role-deleted', 'data:image/jpeg;base64,LATE_UPLOAD');
  assert.equal(typeof options.releasePutBlob, 'function');

  const deleted = await api.removeRole('role-deleted');
  assert.equal(deleted.ok, true);
  options.releasePutBlob();

  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'ROLE_DELETED');
  assert.equal(api.list('role-deleted').length, 0);
  assert.equal(Array.from(refs).some(ref => ref.endsWith('|role-avatar|role-deleted')), false);
  assert.equal(assets.size, 0, 'a newly uploaded orphan is removed after its role reference is released');
});

test('temporary storage read failure after chat asset lookup never deletes the shared source image', async () => {
  const assetId = 'as_' + 'C'.repeat(32);
  const options = { deferGetAssetFor: assetId, failReadsOnGetAssetRelease: true };
  const { api, assets, refs } = createLibrary({}, options);
  assets.set(assetId, new Blob(['shared'], { type: 'image/jpeg' }));
  refs.add(assetId + '|chat-message|message-shared');

  const pending = api.addAsset('role-a', assetId, { source: 'chat' });
  for (let i = 0; i < 8 && typeof options.releaseGetAsset !== 'function'; i += 1) await Promise.resolve();
  assert.equal(typeof options.releaseGetAsset, 'function');
  options.releaseGetAsset();

  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'STORAGE_FAILED');
  assert.equal(refs.has(assetId + '|chat-message|message-shared'), true);
  assert.equal(refs.has(assetId + '|role-avatar|role-a'), false);
  assert.equal(assets.has(assetId), true, 'a temporary storage read failure must not delete the source image');
});

test('storage read failure immediately after chat reference creation rolls back only the new role reference', async () => {
  const assetId = 'as_' + 'D'.repeat(32);
  const options = { failReadsOnAddRefFor: assetId };
  const { api, assets, refs } = createLibrary({}, options);
  assets.set(assetId, new Blob(['shared'], { type: 'image/jpeg' }));
  refs.add(assetId + '|chat-message|message-shared');

  const result = await api.addAsset('role-a', assetId, { source: 'chat' });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'STORAGE_FAILED');
  assert.equal(api.list('role-a').length, 0);
  assert.equal(refs.has(assetId + '|role-avatar|role-a'), false);
  assert.equal(refs.has(assetId + '|chat-message|message-shared'), true);
  assert.equal(assets.has(assetId), true, 'rollback must not delete an image still owned by chat history');
});

test('single portrait upload rolls back only its new reference when storage becomes unreadable after putBlob', async () => {
  const options = { failReadsOnPutBlob: false };
  const { api, assets, refs } = createLibrary({}, options);
  const source = await api.add('chat-owner', 'data:image/jpeg;base64,SHARED_UPLOAD');
  assert.equal(source.ok, true);
  options.failReadsOnPutBlob = true;

  const result = await api.add('role-a', 'data:image/jpeg;base64,SHARED_UPLOAD');
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'STORAGE_FAILED');
  assert.equal(refs.has(source.value.assetId + '|role-avatar|chat-owner'), true);
  assert.equal(refs.has(source.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(assets.has(source.value.assetId), true, 'the shared source image must survive the failed role upload');

  options.failReads = false;
  assert.equal(api.list('role-a').length, 0, 'failed upload must not create a role library entry');
});

test('failed duplicate upload preserves the existing role-owned portrait reference', async () => {
  const options = { failReadsOnPutBlob: false };
  const { api, assets, refs } = createLibrary({}, options);
  const original = await api.add('role-a', 'data:image/jpeg;base64,ROLE_OWNED_DUPLICATE');
  assert.equal(original.ok, true);
  options.failReadsOnPutBlob = true;

  const duplicate = await api.add('role-a', 'data:image/jpeg;base64,ROLE_OWNED_DUPLICATE');
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.error.code, 'STORAGE_FAILED');

  options.failReads = false;
  assert.equal(api.list('role-a').length, 1);
  assert.equal(refs.has(original.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(assets.has(original.value.assetId), true, 'duplicate upload failure must preserve the existing portrait blob');
});

test('role deletion fails closed when its avatar index cannot be read and can be retried', async () => {
  const options = {};
  const { api, values, refs } = createLibrary({}, options);
  const avatar = await api.add('role-a', 'data:image/jpeg;base64,KEEP_ON_READ_FAILURE');
  assert.equal(avatar.ok, true);
  options.failReads = true;

  const firstAttempt = await api.removeRole('role-a');
  assert.equal(firstAttempt.ok, false);
  assert.equal(firstAttempt.error.code, 'STORAGE_FAILED');
  assert.equal(refs.has(avatar.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(values.has(api._storageKey('role-a')), true, 'the index must not be cleared when it could not be read');

  options.failReads = false;
  const discovered = api.listPendingRoleCleanups();
  assert.equal(discovered.ok, true);
  assert.deepEqual(Array.from(discovered.value), ['role-a'], 'the durable tombstone discovers deletion even without the queue');
  const retry = await api.removeRole('role-a');
  assert.equal(retry.ok, true);
  assert.equal(refs.has(avatar.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(values.has(api._storageKey('role-a')), false);
  assert.deepEqual(Array.from(api.listPendingRoleCleanups().value), [], 'successful cleanup marks the tombstone complete');
  assert.equal((await api.add('role-a', 'data:image/jpeg;base64,AFTER_CLEANUP')).error.code, 'ROLE_DELETED',
    'completed tombstones still prevent stale async work from recreating a deleted library');
});



test('pending cleanup markers are recoverable for encoded role IDs after a failed media listing', async () => {
  const roleId = 'role/with spaces + 中文';
  const options = { failListByOwner: true };
  const { api, refs } = createLibrary({}, options);
  const avatar = await api.add(roleId, 'data:image/jpeg;base64,RECOVER_TOMBSTONE');
  assert.equal(avatar.ok, true);

  const interrupted = await api.removeRole(roleId);
  assert.equal(interrupted.ok, false);
  assert.equal(interrupted.error.code, 'DB_UNAVAILABLE');
  assert.equal(refs.has(avatar.value.assetId + '|role-avatar|' + roleId), true);

  options.failListByOwner = false;
  const pending = api.listPendingRoleCleanups();
  assert.equal(pending.ok, true);
  assert.deepEqual(Array.from(pending.value), [roleId], 'URL-encoded storage keys resolve back to the original role ID');

  const retried = await api.removeRole(roleId);
  assert.equal(retried.ok, true);
  assert.equal(refs.has(avatar.value.assetId + '|role-avatar|' + roleId), false);
  assert.deepEqual(Array.from(api.listPendingRoleCleanups().value), []);
});



test('role deletion retains its portrait index and tombstone when blob cleanup fails, then retries the orphan safely', async () => {
  const options = {};
  const { api, values, assets, refs } = createLibrary({}, options);
  const avatar = await api.add('role-a', 'data:image/jpeg;base64,RETRY_ORPHAN_BLOB');
  assert.equal(avatar.ok, true);
  options.failRemoveAssetFor = avatar.value.assetId;

  const interrupted = await api.removeRole('role-a');
  assert.equal(interrupted.ok, false);
  assert.equal(interrupted.error.code, 'STORAGE_FAILED');
  assert.equal(refs.has(avatar.value.assetId + '|role-avatar|role-a'), false,
    'the role owner reference is released before blob cleanup');
  assert.equal(values.has(api._storageKey('role-a')), true,
    'the portrait index is retained as the durable cleanup manifest');
  assert.equal(assets.has(avatar.value.assetId), true);
  assert.deepEqual(Array.from(api.listPendingRoleCleanups().value), ['role-a']);

  options.failRemoveAssetFor = null;
  const retried = await api.removeRole('role-a');
  assert.equal(retried.ok, true);
  assert.equal(values.has(api._storageKey('role-a')), false);
  assert.equal(assets.has(avatar.value.assetId), false);
  assert.deepEqual(Array.from(api.listPendingRoleCleanups().value), []);
});

test('a pending chat asset lookup reclaims an unowned source image after character deletion', async () => {
  const assetId = 'as_' + 'A'.repeat(32);
  const options = { deferGetAssetFor: assetId };
  const { api, assets, refs } = createLibrary({}, options);
  assets.set(assetId, new Blob(['orphan'], { type: 'image/jpeg' }));

  const pending = api.addAsset('role-deleted', assetId, { source: 'chat' });
  for (let i = 0; i < 8 && typeof options.releaseGetAsset !== 'function'; i += 1) await Promise.resolve();
  assert.equal(typeof options.releaseGetAsset, 'function', 'the source image lookup is still pending');

  const deleted = await api.removeRole('role-deleted');
  assert.equal(deleted.ok, true);
  options.releaseGetAsset();

  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'ROLE_DELETED');
  assert.equal(api.list('role-deleted').length, 0);
  assert.equal(refs.has(assetId + '|role-avatar|role-deleted'), false);
  assert.equal(assets.has(assetId), false, 'an image with no remaining references is reclaimed');
});

test('a pending chat pair cannot leave a late portrait reference after character deletion', async () => {
  const firstAssetId = 'as_' + 'A'.repeat(32);
  const secondAssetId = 'as_' + 'B'.repeat(32);
  const options = { deferGetAssetFor: secondAssetId };
  const { api, assets, refs } = createLibrary({}, options);
  assets.set(firstAssetId, new Blob(['first'], { type: 'image/jpeg' }));
  assets.set(secondAssetId, new Blob(['second'], { type: 'image/jpeg' }));
  refs.add(firstAssetId + '|chat-message|message-a');
  refs.add(secondAssetId + '|chat-message|message-b');

  const pending = api.addAssetPair('role-deleted', firstAssetId, secondAssetId);
  for (let i = 0; i < 8 && typeof options.releaseGetAsset !== 'function'; i += 1) await Promise.resolve();
  assert.equal(typeof options.releaseGetAsset, 'function', 'the second pair image is waiting on media lookup');

  const deleted = await api.removeRole('role-deleted');
  assert.equal(deleted.ok, true);
  options.releaseGetAsset();

  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'ROLE_DELETED');
  assert.equal(api.list('role-deleted').length, 0);
  assert.equal(api.getPairs('role-deleted').length, 0);
  assert.equal(refs.has(firstAssetId + '|role-avatar|role-deleted'), false);
  assert.equal(refs.has(secondAssetId + '|role-avatar|role-deleted'), false);
  assert.equal(refs.has(firstAssetId + '|chat-message|message-a'), true, 'chat-owned source image is retained');
  assert.equal(refs.has(secondAssetId + '|chat-message|message-b'), true, 'chat-owned source image is retained');
});

test('deleted role tombstones block later portrait and pair mutations', async () => {
  const { api } = createLibrary();
  const first = await api.add('role-a', 'data:image/jpeg;base64,FIRST');
  const second = await api.add('role-a', 'data:image/jpeg;base64,SECOND');
  assert.equal((await api.removeRole('role-a')).ok, true);

  assert.equal((await api.add('role-a', 'data:image/jpeg;base64,AFTER_DELETE')).error.code, 'ROLE_DELETED');
  assert.equal((await api.addAsset('role-a', first.value.assetId, { source: 'chat' })).error.code, 'ROLE_DELETED');
  assert.equal(api.linkPair('role-a', first.value.id, second.value.id).error.code, 'ROLE_DELETED');
  assert.equal(api.setActive('role-a', first.value.id).error.code, 'ROLE_DELETED');
  assert.equal(api.list('role-a').length, 0);
});

test('MediaRepository reports whether putBlob created a new owner reference', () => {
  assert.ok(mediaRepositorySource.includes('var refAdded = false;'));
  assert.ok(mediaRepositorySource.includes('refAdded = true;'));
  assert.ok(mediaRepositorySource.includes('meta: { reused: reused, refAdded: refAdded }'));
});

test('avatar libraries are isolated by character and store only asset references', async () => {
  const { api, values } = createLibrary();
  const first = await api.add('role-a', new Blob(['one'], { type: 'image/jpeg' }), { label: '日常头像' });
  const second = await api.add('role-b', new Blob(['two'], { type: 'image/jpeg' }), { label: '旅行头像' });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(api.list('role-a').length, 1);
  assert.equal(api.list('role-b').length, 1);
  assert.notEqual(api.list('role-a')[0].assetId, api.list('role-b')[0].assetId);
  const saved = values.get(api._storageKey('role-a'));
  assert.equal(saved.includes('data:image'), false);
  assert.equal(saved.includes('blob:'), false);
  assert.equal(saved.includes(first.value.assetId), true);
});

test('active avatar can only point to an item in the same character library', async () => {
  const { api } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,AAA');
  const b = await api.add('role-b', 'data:image/jpeg;base64,BBB');
  assert.equal(api.setActive('role-a', a.value.id).ok, true);
  assert.equal(api.getActive('role-a').assetId, a.value.assetId);
  assert.equal(api.getActive('role-b'), null);
  assert.equal(api.setActive('role-a', b.value.id).ok, false);
  assert.equal(api.setActive('role-a', '').ok, true);
});

test('duplicate image assets do not create duplicate library entries', async () => {
  const { api } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,AAA');
  const duplicate = await api.add('role-a', 'data:image/jpeg;base64,AAA');
  assert.equal(a.ok, true);
  assert.equal(duplicate.ok, true);
  assert.equal(api.list('role-a').length, 1);
  assert.equal(duplicate.value.id, a.value.id);
});

test('parallel portrait uploads merge into the latest role snapshot instead of overwriting each other', async () => {
  const { api } = createLibrary();
  const results = await Promise.all([
    api.add('role-a', 'data:image/jpeg;base64,PARALLEL_A', { label: '并发头像 A' }),
    api.add('role-a', 'data:image/jpeg;base64,PARALLEL_B', { label: '并发头像 B' })
  ]);
  assert.equal(results.every(result => result.ok), true);
  assert.equal(api.list('role-a').length, 2);
  assert.deepEqual(
    Array.from(api.list('role-a'), item => item.label).sort(),
    ['并发头像 A', '并发头像 B']
  );
});

test('parallel chat asset links preserve every portrait reference in the role library', async () => {
  const { api, assets, refs } = createLibrary();
  const firstAssetId = 'as_' + 'A'.repeat(32);
  const secondAssetId = 'as_' + 'B'.repeat(32);
  assets.set(firstAssetId, new Blob(['first'], { type: 'image/jpeg' }));
  assets.set(secondAssetId, new Blob(['second'], { type: 'image/jpeg' }));

  const results = await Promise.all([
    api.addAsset('role-a', firstAssetId, { source: 'chat', label: '聊天头像 A' }),
    api.addAsset('role-a', secondAssetId, { source: 'chat', label: '聊天头像 B' })
  ]);
  assert.equal(results.every(result => result.ok), true);
  assert.equal(api.list('role-a').length, 2);
  assert.equal(refs.has(firstAssetId + '|role-avatar|role-a'), true);
  assert.equal(refs.has(secondAssetId + '|role-avatar|role-a'), true);
});

test('current avatar cannot be removed before another avatar is selected', async () => {
  const { api } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,AAA');
  assert.equal(api.setActive('role-a', a.value.id).ok, true);
  const blocked = await api.remove('role-a', a.value.id);
  assert.equal(blocked.ok, false);
  assert.equal(api.list('role-a').length, 1);
  assert.equal(api.getActive('role-a').id, a.value.id);
});

test('removing an inactive avatar releases only this character reference', async () => {
  const { api, refs, assets } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,AAA');
  const b = await api.add('role-a', 'data:image/jpeg;base64,BBB');
  api.setActive('role-a', a.value.id);
  const removed = await api.remove('role-a', b.value.id);
  assert.equal(removed.ok, true);
  assert.equal(api.list('role-a').length, 1);
  assert.equal(refs.has(b.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(assets.has(b.value.assetId), false);
});

test('portrait removal revalidates pair state after asynchronous reference release', async () => {
  const { api, refs } = createLibrary();
  const first = await api.add('role-a', 'data:image/jpeg;base64,PAIR_FIRST');
  const second = await api.add('role-a', 'data:image/jpeg;base64,PAIR_SECOND');
  assert.equal(api.setActive('role-a', first.value.id).ok, true);

  const removalPending = api.remove('role-a', second.value.id);
  const paired = api.linkPair('role-a', first.value.id, second.value.id);
  assert.equal(paired.ok, true);

  const removed = await removalPending;
  assert.equal(removed.ok, false);
  assert.equal(removed.error.code, 'PAIR_EXISTS');
  assert.equal(api.getPairs('role-a').length, 1);
  assert.equal(api.find('role-a', second.value.id).id, second.value.id);
  assert.equal(refs.has(second.value.assetId + '|role-avatar|role-a'), true);
});

test('portrait removal revalidates the active avatar after asynchronous reference release', async () => {
  const { api, refs } = createLibrary();
  const current = await api.add('role-a', 'data:image/jpeg;base64,CURRENT');
  const candidate = await api.add('role-a', 'data:image/jpeg;base64,CANDIDATE');

  const removalPending = api.remove('role-a', candidate.value.id);
  assert.equal(api.setActive('role-a', candidate.value.id).ok, true);

  const removed = await removalPending;
  assert.equal(removed.ok, false);
  assert.equal(removed.error.code, 'VALIDATION_FAILED');
  assert.equal(api.getActive('role-a').id, candidate.value.id);
  assert.equal(refs.has(candidate.value.assetId + '|role-avatar|role-a'), true);
});

test('shared assets remain available when another feature still references them', async () => {
  const { api, refs, assets } = createLibrary({}, { retainAssets: true });
  const a = await api.add('role-a', 'data:image/jpeg;base64,AAA');
  const b = await api.add('role-a', 'data:image/jpeg;base64,BBB');
  api.setActive('role-a', a.value.id);
  const removed = await api.remove('role-a', b.value.id);
  assert.equal(removed.ok, true);
  assert.equal(removed.meta.assetRetained, true);
  assert.equal(assets.has(b.value.assetId), true);
  assert.equal(api.list('role-a').length, 1);
});

test('invalid image inputs and unavailable media storage fail without changing the library', async () => {
  const { api } = createLibrary();
  assert.equal((await api.add('', 'data:image/jpeg;base64,AAA')).ok, false);
  assert.equal((await api.add('role-a', 'not-an-image')).ok, false);
  assert.equal(api.list('role-a').length, 0);
  const unavailable = createLibrary({}, { failMedia: true });
  assert.equal((await unavailable.api.add('role-a', 'data:image/jpeg;base64,AAA')).ok, false);
  assert.equal(unavailable.api.list('role-a').length, 0);
});

test('storage quota failure rolls back the new media reference', async () => {
  const { api, refs } = createLibrary({}, { failWrites: true });
  const result = await api.add('role-a', 'data:image/jpeg;base64,AAA');
  assert.equal(result.ok, false);
  assert.equal(refs.size, 0);
});

test('legacy state is normalized and object URLs/data URLs are resolved through MediaRepository', async () => {
  const valid = 'as_' + 'A'.repeat(32);
  const key = 'maomao_role_avatar_library_v1_role-a';
  const seed = { [key]: JSON.stringify({ activeId: 'avatar_' + 'A'.repeat(32), items: [
    { id: 'ignored', assetId: 'invalid', label: '<bad>' },
    { assetId: valid, label: '  我的头像  ', source: 'legacy', createdAt: 10 },
    { assetId: valid, label: 'duplicate', createdAt: 11 }
  ] }) };
  const { api, assets } = createLibrary(seed);
  assets.set(valid, new Blob(['legacy avatar'], { type: 'image/jpeg' }));
  assert.equal(api.list('role-a').length, 1);
  assert.equal(api.getActive('role-a').label, '我的头像');
  assert.equal((await api.toDataUrl(valid)).value, 'data:image/jpeg;base64,AVATAR');
  assert.equal((await api.toObjectUrl(valid)).value.url, 'blob:avatar/' + valid);
});

test('removing a role clears its private index and releases role-owned references', async () => {
  const { api, refs, values } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,AAA');
  const b = await api.add('role-a', 'data:image/jpeg;base64,BBB');
  const removed = await api.removeRole('role-a');
  assert.equal(removed.ok, true);
  assert.equal(removed.value.removed, 2);
  assert.equal(api.list('role-a').length, 0);
  assert.equal(refs.has(a.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(refs.has(b.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(values.has(api._storageKey('role-a')), false);
});

test('role deletion also cleans role-owned media references missing from the portrait index', async () => {
  const { api, values, refs, assets } = createLibrary();
  const orphan = await api.add('role-a', 'data:image/jpeg;base64,ORPHANED_INDEX_REFERENCE');
  assert.equal(orphan.ok, true);

  values.set(api._storageKey('role-a'), JSON.stringify({
    version: 2, activeId: '', items: [], pairs: []
  }));

  const removed = await api.removeRole('role-a');
  assert.equal(removed.ok, true);
  assert.equal(removed.value.removed, 1);
  assert.equal(refs.has(orphan.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(assets.has(orphan.value.assetId), false, 'orphaned unreferenced media is reclaimed after its owner is deleted');
});


const managerSource = fs.readFileSync(
  path.join(process.cwd(), 'worldbook/characters/js/characters-manager.js'), 'utf8'
);
const characterPage = fs.readFileSync(
  path.join(process.cwd(), 'worldbook/characters/characters.html'), 'utf8'
);
const serviceWorker = fs.readFileSync(path.join(process.cwd(), 'sw.js'), 'utf8');

test('character profile loads the shared media stack before the avatar library and manager', () => {
  const storage = characterPage.indexOf('phone_storage.js');
  const repository = characterPage.indexOf('storage/repository.js');
  const media = characterPage.indexOf('storage/media-repository.js');
  const avatars = characterPage.indexOf('role-avatar-library.js?v=20261121avatar1');
  const manager = characterPage.indexOf('js/characters-manager.js?v=');
  assert.ok(storage >= 0 && repository > storage && media > repository && avatars > media && manager > avatars);
  assert.ok(characterPage.includes('id="avatarLibraryFileInput"'));
  assert.ok(characterPage.includes('id="avatarLibraryGrid"') === false,
    'the gallery itself is rendered only inside the selected role profile');
});

test('role manager imports legacy avatar data only into that role library and keeps legacy consumers compatible', () => {
  assert.ok(managerSource.includes('ensureLegacyAvatarInLibrary(role)'));
  assert.ok(managerSource.includes('const synchronized = library.setActive(role.id, linked.id)'));
  assert.ok(managerSource.includes('if (token === avatarLibraryRenderToken && legacyReady)'));
  assert.ok(managerSource.includes('const previousActive = library.getActive(role.id)'));
  assert.ok(managerSource.includes("library.setActive(role.id, previousActive ? previousActive.id : '')"));
  assert.ok(managerSource.includes("source: 'legacy'"));
  assert.ok(managerSource.includes('latest.avatarAssetId = saved.value.assetId'));
  // Manual switches now call the atomic library API instead of duplicating
  // two unrelated role/index writes in the character profile page.
  assert.ok(managerSource.includes('library.applyToCharacter(roleId, item.id, {'));
  assert.ok(managerSource.includes("return String(currentProfileRoleId || '') === roleId;"));
  assert.ok(source.includes('character.avatar = resolved.value'));
  assert.ok(source.includes('character.avatarAssetId = item.assetId'));
  assert.ok(managerSource.includes('role.avatar'),
    'existing profile and list avatar rendering must continue to support the legacy field');
});

test('portrait studio can add a cropped Blob without automatically replacing the active avatar', () => {
  assert.ok(managerSource.includes("portraitPurpose === 'library'"));
  assert.ok(managerSource.includes("output.toBlob(function (blob)"));
  assert.ok(managerSource.includes('RoleAvatarLibrary.add(roleId, blob'));
  assert.ok(managerSource.includes('新头像已加入这个角色的收藏。选择缩略图即可设为当前头像。'));
  assert.ok(managerSource.includes("portraitPurpose = 'profile'"));
});

test('current avatar changes are persisted with a compatibility DataURL and roll back on save failure', async () => {
  const options = {};
  const { api, values } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'previous' }, { id: 'role-b', avatar: 'untouched' }])
  }, options);
  const a = await api.add('role-a', 'data:image/jpeg;base64,FIRST');
  const b = await api.add('role-a', 'data:image/jpeg;base64,SECOND');
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal((await api.applyToCharacter('role-a', a.value.id)).ok, true);
  const before = values.get('ai_custom_characters');
  const saved = JSON.parse(before);
  assert.match(saved[0].avatar, /^data:image\//);
  assert.equal(saved[0].avatarAssetId, a.value.assetId);
  assert.equal(saved[1].avatar, 'untouched');
  assert.equal(api.getActive('role-a').id, a.value.id);
  options.failCharacterWrite = true;
  const failed = await api.applyToCharacter('role-a', b.value.id);
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'STORAGE_FAILED');
  assert.equal(values.get('ai_custom_characters'), before);
  assert.equal(api.getActive('role-a').id, a.value.id);
  options.failCharacterWrite = false;
  assert.equal((await api.applyToCharacter('role-a', b.value.id)).ok, true);
  const updated = JSON.parse(values.get('ai_custom_characters'));
  assert.equal(updated[0].avatarAssetId, b.value.assetId);
  assert.match(updated[0].avatar, /^data:image\//);
  assert.equal(updated[1].avatar, 'untouched');
  assert.equal(api.getActive('role-a').id, b.value.id);
});

test('current avatar changes atomically persist the compatibility DataURL and roll back on save failure', () => {
  assert.ok(managerSource.includes('library.applyToCharacter(roleId, item.id, {'));
  assert.ok(source.includes('async function applyToCharacter(roleId, avatarId, options)'));
  assert.ok(source.includes('resolved = await toDataUrl(item.assetId)'));
  assert.ok(source.includes('character.avatar = resolved.value'));
  assert.ok(source.includes('character.avatarAssetId = item.assetId'));
  assert.ok(source.includes("global.localStorage.setItem('ai_custom_characters', JSON.stringify(characters))"));
  assert.ok(source.includes('global.localStorage.setItem(storageKey(roleId), indexBefore)'));
  assert.ok(source.includes("return failure('PARTIAL_ROLLBACK'"));
});

test('avatar gallery revokes object URLs and prevents removal of the active portrait', () => {
  assert.ok(managerSource.includes('releaseAvatarLibraryUrls()'));
  assert.ok(managerSource.includes('avatarLibraryObjectUrls.push(resolved.value)'));
  assert.ok(managerSource.includes('if (item.active)'));
  assert.ok(managerSource.includes('当前头像不能直接移除'));
  assert.ok(managerSource.includes('library.remove(roleId, avatarId)'));
});

test('deleting a character releases only its references and re-discovers interrupted cleanup on profile load', () => {
  assert.ok(managerSource.includes('if (!saveRoles(updatedRoles))'));
  assert.ok(managerSource.includes('await library.removeRole(String(id))'));
  assert.ok(managerSource.includes('listPendingRoleCleanups()'));
  assert.ok(managerSource.includes('const discovered = library.listPendingRoleCleanups()'));
  assert.ok(managerSource.includes('角色头像清理标记暂时无法扫描，将继续处理已有重试队列'));
  assert.ok(managerSource.includes('角色删除失败，原有资料和头像均已保留。'));
});

test('PWA shell caches the role portrait archive and its runtime', () => {
  const currentCacheVersion = Number(serviceWorker.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)'/m)?.[1] || 0);
  assert.ok(currentCacheVersion >= 286, 'profile text revisions must refresh pre-cached editor files (v286+)');
  assert.ok(serviceWorker.includes("'./worldbook/characters/characters.html'"));
  // Keep the PWA offline shell aligned to the exact runtime loaded by the profile.
  const managerTag = characterPage.match(/<script\s+src="(js\/characters-manager\.js\?v=[^"]+)"\s*><\/script>/);
  const signerTag = characterPage.match(/<script\s+src="(\.\.\/\.\.\/shared\/js\/phone\/character-card-client\.js\?v=[^"]+)"\s*><\/script>/);
  assert.ok(managerTag && signerTag, 'both profile runtime and signed card bridge must load');
  assert.ok(characterPage.indexOf(signerTag[0]) < characterPage.indexOf(managerTag[0]),
    'signed card verification must be available before the profile editor');
  assert.ok(serviceWorker.includes("'./worldbook/characters/" + managerTag[1] + "'"),
    'the offline PWA shell must use the same versioned editor script');
  const shellSignerUrl = signerTag[1].replace(/^\.\.\/\.\.\//, './');
  assert.ok(serviceWorker.includes("'" + shellSignerUrl + "'"),
    'signed import must work in the precached shell without reverting to the old editor');
  assert.ok(serviceWorker.includes("'./shared/js/phone/role-avatar-library.js?v=20261121avatar1'"));
});


test('role removal restores already released references when a later cleanup step fails', async () => {
  const laterCleanupAssetId = 'as_' + 'A'.repeat(31) + 'B';
  const failAtSecond = createLibrary({}, { failRemoveRefFor: laterCleanupAssetId });
  const a = await failAtSecond.api.add('role-a', 'data:image/jpeg;base64,AAA');
  const b = await failAtSecond.api.add('role-a', 'data:image/jpeg;base64,BBB');
  const result = await failAtSecond.api.removeRole('role-a');
  assert.equal(result.ok, false);
  assert.equal(failAtSecond.api.list('role-a').length, 2);
  assert.equal(failAtSecond.refs.has(a.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(failAtSecond.refs.has(b.value.assetId + '|role-avatar|role-a'), true);
});


test('chat image assets are linked into a role avatar library without copying image bytes', async () => {
  const { api, assets, refs } = createLibrary();
  const source = await api.add('chat-owner', 'data:image/jpeg;base64,PHOTO');
  const before = assets.size;
  const candidate = await api.addAsset('role-a', source.value.assetId, {
    label: '聊天候选头像',
    source: 'chat'
  });
  assert.equal(candidate.ok, true);
  assert.equal(api.list('role-a').length, 1);
  assert.equal(api.list('role-a')[0].source, 'chat');
  assert.equal(assets.size, before, 'the existing media asset is reused');
  assert.equal(refs.has(source.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(api.getActive('role-a'), null, 'a candidate never changes the active avatar');
});

test('chat avatar candidate linking is role-isolated and deduplicates the same source asset', async () => {
  const { api } = createLibrary();
  const source = await api.add('chat-owner', 'data:image/jpeg;base64,PHOTO');
  const a = await api.addAsset('role-a', source.value.assetId, { source: 'chat' });
  const duplicate = await api.addAsset('role-a', source.value.assetId, { source: 'chat' });
  const b = await api.addAsset('role-b', source.value.assetId, { source: 'chat' });
  assert.equal(a.ok, true);
  assert.equal(duplicate.ok, true);
  assert.equal(b.ok, true);
  assert.equal(api.list('role-a').length, 1);
  assert.equal(api.list('role-b').length, 1);
  assert.equal(a.value.id, duplicate.value.id);
  assert.equal(api.list('role-a')[0].active, false);
  assert.equal(api.list('role-b')[0].active, false);
});

test('chat avatar candidate linking rejects unavailable and non-image assets', async () => {
  const { api, assets } = createLibrary();
  const unavailable = await api.addAsset('role-a', 'as_' + 'Z'.repeat(32), { source: 'chat' });
  assert.equal(unavailable.ok, false);

  const nonImageId = 'as_' + 'B'.repeat(32);
  assets.set(nonImageId, new Blob(['not an image'], { type: 'application/octet-stream' }));
  const invalid = await api.addAsset('role-a', nonImageId, { source: 'chat' });
  assert.equal(invalid.ok, false);
  assert.equal(api.list('role-a').length, 0);
});

test('chat avatar candidate reference is released if role library metadata cannot be saved', async () => {
  const failing = createLibrary({}, { failWrites: true });
  const sourceAssetId = 'as_' + 'A'.repeat(31) + 'B';
  failing.assets.set(sourceAssetId, new Blob(['photo'], { type: 'image/jpeg' }));
  const result = await failing.api.addAsset('role-a', sourceAssetId, { source: 'chat' });
  assert.equal(result.ok, false);
  assert.equal(failing.refs.has(sourceAssetId + '|role-avatar|role-a'), false);
  assert.equal(failing.assets.has(sourceAssetId), true, 'the chat-owned source asset is retained');
});

test('chat avatar candidate linking failure does not write a role library entry', async () => {
  const failing = createLibrary({ failAddRefFor: 'as_' + 'A'.repeat(31) + 'B' });
  const sourceAssetId = 'as_' + 'A'.repeat(31) + 'B';
  failing.assets.set(sourceAssetId, new Blob(['photo'], { type: 'image/jpeg' }));
  const result = await failing.api.addAsset('role-a', sourceAssetId, { source: 'chat' });
  assert.equal(result.ok, false);
  assert.equal(failing.api.list('role-a').length, 0);
});

test('paired portraits are saved as a role-scoped relationship without copying image assets', async () => {
  const { api, assets, refs } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,PAIR_A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,PAIR_B');
  const before = assets.size;
  const linked = api.linkPair('role-a', a.value.id, b.value.id, { source: 'chat', label: '情头' });
  assert.equal(linked.ok, true);
  assert.equal(linked.value.avatars.length, 2);
  assert.equal(linked.value.label, '情头');
  assert.equal(api.getPairs('role-a').length, 1);
  assert.equal(api.getPairs('role-b').length, 0);
  assert.equal(assets.size, before, 'pair metadata references existing assets');
  assert.equal(refs.has(a.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(refs.has(b.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(api.getActive('role-a'), null, 'pairing never changes the active avatar');
});

test('a portrait can belong to only one pair and paired images cannot be removed until unlinked', async () => {
  const { api, assets } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,B');
  const c = await api.add('role-a', 'data:image/jpeg;base64,C');
  const linked = api.linkPair('role-a', a.value.id, b.value.id);
  assert.equal(linked.ok, true);
  assert.equal(api.linkPair('role-a', a.value.id, c.value.id).error.code, 'PAIR_CONFLICT');
  const blocked = await api.remove('role-a', b.value.id);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'PAIR_EXISTS');
  const unlinked = api.unlinkPair('role-a', linked.value.id);
  assert.equal(unlinked.ok, true);
  assert.equal(unlinked.meta.portraitsRetained, true);
  assert.equal(api.getPairs('role-a').length, 0);
  assert.equal(api.list('role-a').length, 3);
  const removed = await api.remove('role-a', b.value.id);
  assert.equal(removed.ok, true);
  assert.equal(assets.has(b.value.assetId), false);
});

test('pair creation rejects same, missing, and cross-character portraits and deduplicates reversed pairs', async () => {
  const { api } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,B');
  const other = await api.add('role-b', 'data:image/jpeg;base64,C');
  assert.equal(api.linkPair('role-a', a.value.id, a.value.id).error.code, 'VALIDATION_FAILED');
  assert.equal(api.linkPair('role-a', a.value.id, other.value.id).error.code, 'NOT_FOUND');
  const first = api.linkPair('role-a', a.value.id, b.value.id);
  const reverse = api.linkPair('role-a', b.value.id, a.value.id);
  assert.equal(first.ok, true);
  assert.equal(reverse.ok, true);
  assert.equal(reverse.meta.reused, true);
  assert.equal(api.getPairs('role-a').length, 1);
});

test('adding or selecting another portrait preserves existing pair relationships', async () => {
  const { api } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,B');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  assert.equal(pair.ok, true);

  const c = await api.add('role-a', 'data:image/jpeg;base64,C');
  assert.equal(c.ok, true);
  assert.equal(api.getPairs('role-a').length, 1);
  assert.equal(api.setActive('role-a', c.value.id).ok, true);
  assert.equal(api.getPairs('role-a').length, 1);
  assert.deepEqual(Array.from(api.getPairs('role-a')[0].avatarIds), [a.value.id, b.value.id]);
});

test('deleting a character clears its pair metadata and references without affecting another character pair', async () => {
  const { api, refs } = createLibrary();
  const a1 = await api.add('role-a', 'data:image/jpeg;base64,A1');
  const a2 = await api.add('role-a', 'data:image/jpeg;base64,A2');
  const b1 = await api.add('role-b', 'data:image/jpeg;base64,B1');
  const b2 = await api.add('role-b', 'data:image/jpeg;base64,B2');
  assert.equal(api.linkPair('role-a', a1.value.id, a2.value.id).ok, true);
  assert.equal(api.linkPair('role-b', b1.value.id, b2.value.id).ok, true);

  const removed = await api.removeRole('role-a');
  assert.equal(removed.ok, true);
  assert.equal(api.list('role-a').length, 0);
  assert.equal(api.getPairs('role-a').length, 0);
  assert.equal(refs.has(a1.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(refs.has(a2.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(api.getPairs('role-b').length, 1);
  assert.equal(refs.has(b1.value.assetId + '|role-avatar|role-b'), true);
  assert.equal(refs.has(b2.value.assetId + '|role-avatar|role-b'), true);
});

test('role avatar library exposes a dedicated transactional pair saver', () => {
  assert.equal(typeof createLibrary().api.addAssetPair, 'function');
});

test('pair state normalization rejects dangling, repeated, duplicate and overlapping relationships', () => {
  const { api } = createLibrary();
  const assetA = 'as_' + 'A'.repeat(32);
  const assetB = 'as_' + 'B'.repeat(32);
  const assetC = 'as_' + 'C'.repeat(32);
  const idA = 'avatar_' + assetA.slice(3);
  const idB = 'avatar_' + assetB.slice(3);
  const idC = 'avatar_' + assetC.slice(3);
  const normalized = api._normalizeState({
    activeId: idA,
    items: [
      { assetId: assetA, label: 'A' },
      { assetId: assetB, label: 'B' },
      { assetId: assetC, label: 'C' }
    ],
    pairs: [
      { avatarIds: [idA, idB], label: 'valid', source: 'chat', createdAt: 10 },
      { avatarIds: [idB, idA], label: 'duplicate reversed', createdAt: 11 },
      { avatarIds: [idB, idC], label: 'overlap', createdAt: 12 },
      { avatarIds: [idA, idA], label: 'same image', createdAt: 13 },
      { avatarIds: [idA, 'avatar_missing'], label: 'dangling', createdAt: 14 }
    ]
  });
  assert.equal(normalized.pairs.length, 1);
  assert.equal(normalized.pairs[0].label, 'valid');
  assert.equal(normalized.pairs[0].source, 'chat');
  assert.deepEqual(Array.from(normalized.pairs[0].avatarIds), [idA, idB]);
});

test('transactional chat pair saver stores two existing assets once and creates the role-scoped pair', async () => {
  const { api, assets, refs } = createLibrary();
  const first = await api.add('chat-owner', 'data:image/jpeg;base64,FIRST');
  const second = await api.add('chat-owner', 'data:image/jpeg;base64,SECOND');
  const before = assets.size;

  const result = await api.addAssetPair('role-a', first.value.assetId, second.value.assetId, { label: '聊天情头' });
  assert.equal(result.ok, true);
  assert.equal(result.value.label, '聊天情头');
  assert.equal(result.value.avatars.length, 2);
  assert.equal(api.list('role-a').length, 2);
  assert.equal(api.getPairs('role-a').length, 1);
  assert.equal(api.getPairs('role-b').length, 0);
  assert.equal(assets.size, before, 'the pair reuses the two existing media blobs');
  assert.equal(refs.has(first.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(refs.has(second.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(api.getActive('role-a'), null, 'pair saving does not change the active avatar');
});

test('saving the same chat pair twice is idempotent and preserves the original pair record', async () => {
  const { api, assets, refs } = createLibrary();
  const first = await api.add('chat-owner', 'data:image/jpeg;base64,FIRST');
  const second = await api.add('chat-owner', 'data:image/jpeg;base64,SECOND');
  const initial = await api.addAssetPair('role-a', first.value.assetId, second.value.assetId, {
    label: '第一次收藏'
  });
  assert.equal(initial.ok, true);
  const assetCount = assets.size;
  const referenceCount = refs.size;

  const repeated = await api.addAssetPair('role-a', first.value.assetId, second.value.assetId, {
    label: '重复请求不应覆盖名称'
  });
  assert.equal(repeated.ok, true);
  assert.equal(repeated.meta.reused, true);
  assert.equal(api.list('role-a').length, 2);
  assert.equal(api.getPairs('role-a').length, 1);
  assert.equal(api.getPairs('role-a')[0].label, '第一次收藏');
  assert.equal(assets.size, assetCount);
  assert.equal(refs.size, referenceCount);
});

test('transactional pair saver rolls back its first new reference when the second asset cannot be linked', async () => {
  const secondAssetId = 'as_' + 'B'.repeat(32);
  const failing = createLibrary({}, { failAddRefFor: secondAssetId });
  const first = await failing.api.add('chat-owner', 'data:image/jpeg;base64,FIRST');
  failing.assets.set(secondAssetId, new Blob(['second image'], { type: 'image/jpeg' }));
  failing.refs.add(secondAssetId + '|chat-message|message-b');

  const result = await failing.api.addAssetPair('role-a', first.value.assetId, secondAssetId);
  assert.equal(result.ok, false);
  assert.equal(failing.api.list('role-a').length, 0);
  assert.equal(failing.api.getPairs('role-a').length, 0);
  assert.equal(failing.refs.has(first.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(failing.refs.has(first.value.assetId + '|role-avatar|chat-owner'), true);
  assert.equal(failing.refs.has(secondAssetId + '|chat-message|message-b'), true);
});

test('transactional pair saver preserves an existing pair when a new overlapping pair conflicts', async () => {
  const { api } = createLibrary();
  const first = await api.add('chat-owner', 'data:image/jpeg;base64,FIRST');
  const second = await api.add('chat-owner', 'data:image/jpeg;base64,SECOND');
  const third = await api.add('chat-owner', 'data:image/jpeg;base64,THIRD');
  const original = await api.addAssetPair('role-a', second.value.assetId, third.value.assetId);
  assert.equal(original.ok, true);

  const conflict = await api.addAssetPair('role-a', first.value.assetId, second.value.assetId);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.error.code, 'PAIR_CONFLICT');
  assert.equal(api.list('role-a').length, 2);
  assert.equal(api.list('role-a').some(item => item.assetId === first.value.assetId), false);
  assert.equal(api.getPairs('role-a').length, 1);
  assert.deepEqual(
    Array.from(api.getPairs('role-a')[0].avatarIds),
    [api.list('role-a').find(item => item.assetId === second.value.assetId).id,
     api.list('role-a').find(item => item.assetId === third.value.assetId).id]
  );
});

test('transactional pair saver never removes an existing single avatar when its other image fails', async () => {
  const secondAssetId = 'as_' + 'C'.repeat(32);
  const failing = createLibrary({}, { failAddRefFor: secondAssetId });
  const first = await failing.api.add('chat-owner', 'data:image/jpeg;base64,FIRST');
  const existing = await failing.api.addAsset('role-a', first.value.assetId, { source: 'chat' });
  failing.assets.set(secondAssetId, new Blob(['second image'], { type: 'image/jpeg' }));

  const result = await failing.api.addAssetPair('role-a', first.value.assetId, secondAssetId);
  assert.equal(result.ok, false);
  assert.equal(failing.api.list('role-a').length, 1);
  assert.equal(failing.api.list('role-a')[0].id, existing.value.id);
  assert.equal(failing.refs.has(first.value.assetId + '|role-avatar|role-a'), true);
});

test('transactional pair saver rejects duplicate or malformed source assets without writing pair records', async () => {
  const { api } = createLibrary();
  const source = await api.add('role-a', 'data:image/jpeg;base64,SAME');
  const same = await api.addAssetPair('role-a', source.value.assetId, source.value.assetId);
  const invalid = await api.addAssetPair('role-a', 'not-an-asset', source.value.assetId);
  assert.equal(same.ok, false);
  assert.equal(same.error.code, 'VALIDATION_FAILED');
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error.code, 'VALIDATION_FAILED');
  assert.equal(api.list('role-a').length, 1);
  assert.equal(api.getPairs('role-a').length, 0);
});

test('transactional pair saver reports partial rollback instead of hiding a stranded new portrait', async () => {
  const firstAssetId = 'as_' + 'A'.repeat(31) + 'B';
  const secondAssetId = 'as_' + 'D'.repeat(32);
  const failing = createLibrary({}, {
    failAddRefFor: secondAssetId,
    failRemoveRefFor: firstAssetId
  });
  const first = await failing.api.add('chat-owner', 'data:image/jpeg;base64,FIRST');
  assert.equal(first.value.assetId, firstAssetId);
  failing.assets.set(secondAssetId, new Blob(['second image'], { type: 'image/jpeg' }));
  const result = await failing.api.addAssetPair('role-a', firstAssetId, secondAssetId);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'PARTIAL_ROLLBACK');
  assert.equal(result.meta.cleanupRequired, true);
  assert.equal(failing.api.getPairs('role-a').length, 0);
  assert.equal(failing.api.list('role-a').length, 1);
});

test('swapping a pair reverses only its A/B order and preserves active portrait references', async () => {
  const { api, assets, refs } = createLibrary();
  const first = await api.add('role-a', 'data:image/jpeg;base64,FIRST');
  const second = await api.add('role-a', 'data:image/jpeg;base64,SECOND');
  const third = await api.add('role-a', 'data:image/jpeg;base64,THIRD');
  api.setActive('role-a', third.value.id);
  const pair = api.linkPair('role-a', first.value.id, second.value.id, { label: '情头' });
  const assetCount = assets.size;
  const firstRef = refs.has(first.value.assetId + '|role-avatar|role-a');
  const secondRef = refs.has(second.value.assetId + '|role-avatar|role-a');

  const swapped = api.swapPair('role-a', pair.value.id);
  assert.equal(swapped.ok, true);
  assert.deepEqual(Array.from(swapped.value.avatarIds), [second.value.id, first.value.id]);
  assert.equal(swapped.value.label, '情头');
  assert.equal(swapped.value.avatars[0].assetId, second.value.assetId);
  assert.equal(api.getActive('role-a').id, third.value.id);
  assert.equal(api.getPairs('role-a').length, 1);
  assert.equal(assets.size, assetCount);
  assert.equal(refs.has(first.value.assetId + '|role-avatar|role-a'), firstRef);
  assert.equal(refs.has(second.value.assetId + '|role-avatar|role-a'), secondRef);
});

test('swapping a missing pair fails without changing the portrait library', async () => {
  const { api } = createLibrary();
  const first = await api.add('role-a', 'data:image/jpeg;base64,FIRST');
  const before = api.list('role-a');
  const result = api.swapPair('role-a', 'pair_missing');
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'NOT_FOUND');
  assert.deepEqual(Array.from(api.list('role-a').map(item => item.id)), Array.from(before.map(item => item.id)));
  assert.equal(api.getPairs('role-a').length, 0);
});

test('direct pair lookup returns the matching role-scoped relationship for either portrait', async () => {
  const { api } = createLibrary();
  const a = await api.add('role-a', 'data:image/jpeg;base64,A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,B');
  const other = await api.add('role-b', 'data:image/jpeg;base64,C');
  const pair = api.linkPair('role-a', a.value.id, b.value.id, { label: '情头' });
  assert.equal(api.getPairForAvatar('role-a', a.value.id).id, pair.value.id);
  assert.equal(api.getPairForAvatar('role-a', b.value.id).id, pair.value.id);
  assert.equal(api.getPairForAvatar('role-b', a.value.id), null);
  assert.equal(api.getPairForAvatar('role-a', other.value.id), null);
});

test('renaming a pair sanitizes and saves only its label while preserving images, order and active avatar', async () => {
  const { api, assets, refs } = createLibrary();
  const first = await api.add('role-a', 'data:image/jpeg;base64,FIRST');
  const second = await api.add('role-a', 'data:image/jpeg;base64,SECOND');
  const active = await api.add('role-a', 'data:image/jpeg;base64,ACTIVE');
  api.setActive('role-a', active.value.id);
  const pair = api.linkPair('role-a', first.value.id, second.value.id, {
    label: '初始名称', source: 'chat', createdAt: 123
  });
  const assetCount = assets.size;
  const firstRef = refs.has(first.value.assetId + '|role-avatar|role-a');
  const secondRef = refs.has(second.value.assetId + '|role-avatar|role-a');

  const renamed = api.renamePair('role-a', pair.value.id, '  <新情头>  ');
  assert.equal(renamed.ok, true);
  assert.equal(renamed.value.label, '新情头');
  assert.deepEqual(Array.from(renamed.value.avatarIds), [first.value.id, second.value.id]);
  assert.equal(renamed.value.source, 'chat');
  assert.equal(renamed.value.createdAt, 123);
  assert.equal(api.getPairForAvatar('role-a', first.value.id).label, '新情头');
  assert.equal(api.getActive('role-a').id, active.value.id);
  assert.equal(assets.size, assetCount);
  assert.equal(refs.has(first.value.assetId + '|role-avatar|role-a'), firstRef);
  assert.equal(refs.has(second.value.assetId + '|role-avatar|role-a'), secondRef);

  const blank = api.renamePair('role-a', pair.value.id, '  ');
  assert.equal(blank.ok, false);
  assert.equal(blank.error.code, 'VALIDATION_FAILED');
  assert.equal(api.getPairs('role-a')[0].label, '新情头');
  assert.equal(api.renamePair('role-a', 'pair_missing', '新名字').error.code, 'NOT_FOUND');
});

test('renaming truncates pair names to the library display limit', async () => {
  const { api } = createLibrary();
  const first = await api.add('role-a', 'data:image/jpeg;base64,FIRST');
  const second = await api.add('role-a', 'data:image/jpeg;base64,SECOND');
  const pair = api.linkPair('role-a', first.value.id, second.value.id);
  const renamed = api.renamePair('role-a', pair.value.id, '名'.repeat(50));
  assert.equal(renamed.ok, true);
  assert.equal(renamed.value.label.length, 36);
});


test('role deletion stops before releasing refs when the owner index cannot be listed, then retries cleanly', async () => {
  const options = {};
  const { api, values, refs, assets } = createLibrary({}, options);
  const avatar = await api.add('role-a', 'data:image/jpeg;base64,OWNER_INDEX_FAILURE');
  assert.equal(avatar.ok, true);
  options.failListByOwner = true;

  const firstAttempt = await api.removeRole('role-a');
  assert.equal(firstAttempt.ok, false);
  assert.equal(firstAttempt.error.code, 'DB_UNAVAILABLE');
  assert.equal(refs.has(avatar.value.assetId + '|role-avatar|role-a'), true);
  assert.equal(values.has(api._storageKey('role-a')), true);
  assert.equal(assets.has(avatar.value.assetId), true);

  options.failListByOwner = false;
  const retry = await api.removeRole('role-a');
  assert.equal(retry.ok, true);
  assert.equal(refs.has(avatar.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(values.has(api._storageKey('role-a')), false);
  assert.equal(assets.has(avatar.value.assetId), false);
});

test('role deletion reports incomplete rollback and still restores every other released reference', async () => {
  const options = {};
  const { api, values, refs } = createLibrary({}, options);
  const first = await api.add('role-a', 'data:image/jpeg;base64,ROLLBACK_FIRST');
  const second = await api.add('role-a', 'data:image/jpeg;base64,ROLLBACK_SECOND');
  const third = await api.add('role-a', 'data:image/jpeg;base64,ROLLBACK_THIRD');
  const orderedAssetIds = api.list('role-a').map(item => item.assetId);
  assert.equal(orderedAssetIds.length, 3);

  // Release two references, fail the third release, and fail restoration of the
  // first one. The second released reference must still be restored afterwards.
  options.failRemoveRefFor = orderedAssetIds[2];
  options.failAddRefFor = orderedAssetIds[0];

  const failed = await api.removeRole('role-a');
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'PARTIAL_ROLLBACK');
  assert.equal(values.has(api._storageKey('role-a')), true, 'the role index stays available for cleanup retry');
  assert.equal(refs.has(orderedAssetIds[0] + '|role-avatar|role-a'), false, 'failed restoration is reported');
  assert.equal(refs.has(orderedAssetIds[1] + '|role-avatar|role-a'), true, 'later references are still restored');
  assert.equal(refs.has(orderedAssetIds[2] + '|role-avatar|role-a'), true, 'the reference whose release failed remains intact');

  options.failAddRefFor = null;
  options.failRemoveRefFor = null;
  const retry = await api.removeRole('role-a');
  assert.equal(retry.ok, true);
  assert.equal(refs.has(first.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(refs.has(second.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(refs.has(third.value.assetId + '|role-avatar|role-a'), false);
  assert.equal(values.has(api._storageKey('role-a')), false);
});


test('chat avatar application persists only the selected role and active portrait', async () => {
  const original = [{ id: 'role-a', avatar: 'old', persona: 'keep' }, { id: 'role-b', avatar: 'other' }];
  const { api, values } = createLibrary({ ai_custom_characters: JSON.stringify(original) });
  const added = await api.add('role-a', 'data:image/jpeg;base64,NEW');
  const applied = await api.applyToCharacter('role-a', added.value.id);
  assert.equal(applied.ok, true);
  const roles = JSON.parse(values.get('ai_custom_characters'));
  assert.equal(roles[0].avatarAssetId, added.value.assetId);
  assert.equal(roles[0].persona, 'keep');
  assert.deepEqual(roles[1], original[1]);
  assert.equal(api.getActive('role-a').id, added.value.id);
  assert.equal((await api.applyToCharacter('role-b', added.value.id)).ok, false);
});

test('late avatar reads cannot overwrite newer role edits or an invalidated chat', async () => {
  const { api, values } = createLibrary({ ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'old' }]) });
  const added = await api.add('role-a', 'data:image/jpeg;base64,NEW');
  const pending = api.applyToCharacter('role-a', added.value.id);
  const newer = JSON.stringify([{ id: 'role-a', avatar: 'newer' }]);
  values.set('ai_custom_characters', newer);
  assert.equal((await pending).error.code, 'STALE_SELECTION');
  assert.equal(values.get('ai_custom_characters'), newer);
  assert.equal(api.getActive('role-a'), null);
  assert.equal((await api.applyToCharacter('role-a', added.value.id, { isCurrent: () => false })).ok, false);
});

test('failed character persistence restores the previous active portrait', async () => {
  const options = {};
  const original = JSON.stringify([{ id: 'role-a', avatar: 'old' }]);
  const { api, values } = createLibrary({ ai_custom_characters: original }, options);
  const added = await api.add('role-a', 'data:image/jpeg;base64,NEW');
  options.failCharacterWrite = true;
  const result = await api.applyToCharacter('role-a', added.value.id);
  assert.equal(result.error.code, 'STORAGE_FAILED');
  assert.equal(values.get('ai_custom_characters'), original);
  assert.equal(api.getActive('role-a'), null);
});


test('applying a matching pair gives A to the role and B only to that chat', async () => {
  const original = [{ id: 'role-a', avatar: 'role-old', persona: 'keep' }, { id: 'role-b', avatar: 'other' }];
  const globalProfile = JSON.stringify({ avatar: 'global-personal-avatar' });
  const { api, values, assets } = createLibrary({
    ai_custom_characters: JSON.stringify(original), myProfile: globalProfile
  });
  const a = await api.add('role-a', 'data:image/jpeg;base64,PAIR_ROLE');
  const b = await api.add('role-a', 'data:image/jpeg;base64,PAIR_USER');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  const originalAssetCount = assets.size;
  const applied = await api.applyPairToChat('role-a', pair.value.id);
  assert.equal(applied.ok, true);
  const roles = JSON.parse(values.get('ai_custom_characters'));
  assert.equal(roles[0].avatarAssetId, a.value.assetId);
  assert.equal(roles[0].persona, 'keep');
  assert.deepEqual(roles[1], original[1], 'other roles must not change');
  assert.equal(api.getActive('role-a').id, a.value.id);
  const scoped = api.getChatPairUserSelection('role-a');
  assert.equal(scoped.assetId, b.value.assetId);
  assert.equal(scoped.pairId, pair.value.id);
  assert.equal(api.getChatPairUserSelection('role-b'), null);
  assert.equal(values.get('myProfile'), globalProfile, 'global profile must remain untouched');
  assert.equal(assets.size, originalAssetCount, 'assignment never duplicates a portrait blob');
});

test('pair assignment rolls back both sides when character storage fails', async () => {
  const options = {};
  const original = JSON.stringify([{ id: 'role-a', avatar: 'unchanged' }]);
  const { api, values } = createLibrary({ ai_custom_characters: original }, options);
  const a = await api.add('role-a', 'data:image/jpeg;base64,ROLE');
  const b = await api.add('role-a', 'data:image/jpeg;base64,USER');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  options.failCharacterWrite = true;
  const failed = await api.applyPairToChat('role-a', pair.value.id);
  assert.equal(failed.error.code, 'STORAGE_FAILED');
  assert.equal(values.get('ai_custom_characters'), original);
  assert.equal(api.getActive('role-a'), null);
  assert.equal(api.getChatPairUserSelection('role-a'), null);
});

test('pair assignment restores role and previous user selection on chat-scoped quota failure', async () => {
  const options = {};
  const { api, values } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'previous' }])
  }, options);
  const a = await api.add('role-a', 'data:image/jpeg;base64,A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,B');
  const c = await api.add('role-a', 'data:image/jpeg;base64,C');
  const d = await api.add('role-a', 'data:image/jpeg;base64,D');
  const firstPair = api.linkPair('role-a', a.value.id, b.value.id);
  const secondPair = api.linkPair('role-a', c.value.id, d.value.id);
  assert.equal((await api.applyPairToChat('role-a', firstPair.value.id)).ok, true);
  const previousRoles = values.get('ai_custom_characters');
  const previousActive = api.getActive('role-a').id;
  const previousUser = api.getChatPairUserSelection('role-a');
  options.failChatPairWrite = true;
  const failed = await api.applyPairToChat('role-a', secondPair.value.id);
  assert.equal(failed.error.code, 'STORAGE_FAILED');
  assert.equal(values.get('ai_custom_characters'), previousRoles);
  assert.equal(api.getActive('role-a').id, previousActive);
  assert.equal(api.getChatPairUserSelection('role-a').assetId, previousUser.assetId);
});

test('pair assignment rejects stale or missing role and does not cross role boundaries', async () => {
  const { api, values } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'old' }, { id: 'role-b', avatar: 'other' }])
  });
  const a = await api.add('role-a', 'data:image/jpeg;base64,PAIR_A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,PAIR_B');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  assert.equal((await api.applyPairToChat('role-b', pair.value.id)).error.code, 'NOT_FOUND');
  assert.equal((await api.applyPairToChat('role-a', pair.value.id, { isCurrent: () => false })).error.code, 'STALE_SELECTION');
  const pending = api.applyPairToChat('role-a', pair.value.id);
  const newCharacters = JSON.stringify([{ id: 'role-a', avatar: 'edited' }, { id: 'role-b', avatar: 'other' }]);
  values.set('ai_custom_characters', newCharacters);
  assert.equal((await pending).error.code, 'STALE_SELECTION');
  assert.equal(values.get('ai_custom_characters'), newCharacters);
  assert.equal(api.getChatPairUserSelection('role-a'), null);
});

test('swapping a pair keeps the applied chat user avatar until re-application, unlink does not resurrect it', async () => {
  const { api, values } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'old' }])
  });
  const a = await api.add('role-a', 'data:image/jpeg;base64,PAIR_A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,PAIR_B');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  assert.equal((await api.applyPairToChat('role-a', pair.value.id)).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a').assetId, b.value.assetId);
  const savedSelectionKey = 'maomao_chat_pair_user_avatar_v1_role-a';
  const previousAssignment = values.get(savedSelectionKey);

  assert.equal(api.swapPair('role-a', pair.value.id).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a'), null,
    'the old assignment is invalid after changing the A/B order');
  assert.equal(api.getChatPairDisplayedUserSelection('role-a').assetId, b.value.assetId,
    'changing A/B order cannot silently replace a chat user avatar');
  assert.deepEqual(JSON.parse(values.get(savedSelectionKey)), {
    ...JSON.parse(previousAssignment), needsReapply: true
  });
  assert.equal(api.swapPair('role-a', pair.value.id).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a'), null,
    'swapping twice must not resurrect an old assignment');
  assert.equal(api.getChatPairDisplayedUserSelection('role-a').assetId, b.value.assetId);
  assert.equal(api.swapPair('role-a', pair.value.id).ok, true);
  assert.equal((await api.applyPairToChat('role-a', pair.value.id)).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a').assetId, a.value.assetId,
    'reapplying the swapped pair intentionally selects the new B portrait');

  const unlinked = api.unlinkPair('role-a', pair.value.id);
  assert.equal(unlinked.ok, true);
  assert.equal(unlinked.meta.chatSelectionCleared, true);
  assert.equal(api.getChatPairUserSelection('role-a'), null);
  assert.equal(values.has(savedSelectionKey), false, 'unlink removes old chat-scoped selection metadata');
  assert.equal(api.linkPair('role-a', a.value.id, b.value.id).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a'), null,
    're-linking the same deterministic pair ID must not revive previous selection');
});

test('unlinking or swapping a pair invalidates its old chat user assignment', async () => {
  const { api } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'old' }])
  });
  const a = await api.add('role-a', 'data:image/jpeg;base64,PAIR_A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,PAIR_B');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  assert.equal((await api.applyPairToChat('role-a', pair.value.id)).ok, true);
  assert.ok(api.getChatPairUserSelection('role-a'));
  assert.equal(api.swapPair('role-a', pair.value.id).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a'), null);
  assert.equal(api.getChatPairDisplayedUserSelection('role-a').assetId, b.value.assetId);
  assert.equal(api.getChatPairDisplayedUserSelection('role-b'), null);
  assert.equal((await api.applyPairToChat('role-a', pair.value.id)).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a').assetId, a.value.assetId);
  assert.equal(api.getChatPairDisplayedUserSelection('role-a').assetId, a.value.assetId);
  assert.equal(api.unlinkPair('role-a', pair.value.id).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a'), null);
  assert.equal(api.getChatPairDisplayedUserSelection('role-a'), null);
});

test('failed swap restores pair order and preserves the prior displayed and effective assignment', async () => {
  const options = {};
  const { api, values } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'old' }])
  }, options);
  const a = await api.add('role-a', 'data:image/jpeg;base64,PAIR_A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,PAIR_B');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  assert.equal((await api.applyPairToChat('role-a', pair.value.id)).ok, true);
  const beforeIndex = values.get(api._storageKey('role-a'));
  const beforeSelection = values.get('maomao_chat_pair_user_avatar_v1_role-a');
  const beforeRole = values.get('ai_custom_characters');
  options.failChatPairWrite = true;
  assert.equal(api.swapPair('role-a', pair.value.id).error.code, 'STORAGE_FAILED');
  assert.equal(values.get(api._storageKey('role-a')), beforeIndex);
  assert.equal(values.get('maomao_chat_pair_user_avatar_v1_role-a'), beforeSelection);
  assert.equal(values.get('ai_custom_characters'), beforeRole);
  assert.equal(api.getChatPairUserSelection('role-a').assetId, b.value.assetId);
  assert.equal(api.getChatPairDisplayedUserSelection('role-a').assetId, b.value.assetId);
  options.failChatPairWrite = false;
  assert.equal(api.swapPair('role-a', pair.value.id).ok, true);
  assert.equal(api.getChatPairUserSelection('role-a'), null);
});

test('unlink never removes another role or another pair chat assignment', async () => {
  const { api, values } = createLibrary({
    ai_custom_characters: JSON.stringify([
      { id: 'role-a', avatar: 'old-a' }, { id: 'role-b', avatar: 'old-b' }
    ])
  });
  const a = await api.add('role-a', 'data:image/jpeg;base64,AVATAR_A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,AVATAR_B');
  const c = await api.add('role-a', 'data:image/jpeg;base64,AVATAR_C');
  const d = await api.add('role-a', 'data:image/jpeg;base64,AVATAR_D');
  const e = await api.add('role-b', 'data:image/jpeg;base64,AVATAR_E');
  const f = await api.add('role-b', 'data:image/jpeg;base64,AVATAR_F');
  const first = api.linkPair('role-a', a.value.id, b.value.id);
  const second = api.linkPair('role-a', c.value.id, d.value.id);
  const otherRole = api.linkPair('role-b', e.value.id, f.value.id);
  assert.equal((await api.applyPairToChat('role-a', first.value.id)).ok, true);
  assert.equal((await api.applyPairToChat('role-b', otherRole.value.id)).ok, true);
  const beforeOther = values.get('maomao_chat_pair_user_avatar_v1_role-b');
  const beforeActive = api.getActive('role-a').id;
  const unlinked = api.unlinkPair('role-a', second.value.id);
  assert.equal(unlinked.ok, true);
  assert.equal(unlinked.meta.chatSelectionCleared, false);
  assert.equal(api.getChatPairUserSelection('role-a').assetId, b.value.assetId);
  assert.equal(api.getActive('role-a').id, beforeActive);
  assert.equal(values.get('maomao_chat_pair_user_avatar_v1_role-b'), beforeOther);
  assert.equal(api.getChatPairUserSelection('role-b').assetId, f.value.assetId);
});

test('failed chat-scoped deletion rolls back pair unlink without losing images or selection', async () => {
  const options = {};
  const { api, values, assets } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'old' }])
  }, options);
  const a = await api.add('role-a', 'data:image/jpeg;base64,AVATAR_A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,AVATAR_B');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  assert.equal((await api.applyPairToChat('role-a', pair.value.id)).ok, true);
  const beforeIndex = values.get(api._storageKey('role-a'));
  const beforeSelection = values.get('maomao_chat_pair_user_avatar_v1_role-a');
  const count = assets.size;
  options.failChatPairRemove = true;
  const failed = api.unlinkPair('role-a', pair.value.id);
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'STORAGE_FAILED');
  assert.equal(values.get(api._storageKey('role-a')), beforeIndex);
  assert.equal(values.get('maomao_chat_pair_user_avatar_v1_role-a'), beforeSelection);
  assert.equal(api.getPairs('role-a').length, 1);
  assert.equal(api.getChatPairUserSelection('role-a').assetId, b.value.assetId);
  assert.equal(assets.size, count);
});

test('paired gallery and chat use role-scoped user avatar, never rewrite global myProfile', () => {
  const chatDetail = fs.readFileSync(path.join(process.cwd(), 'chat/chat/chat-detail.html'), 'utf8');
  assert.ok(managerSource.includes('data-avatar-pair-action="apply-both"'));
  assert.ok(managerSource.includes('applyRoleAvatarPairToChat(pairId)'));
  assert.ok(managerSource.includes('library.applyPairToChat(roleId, pairId'));
  assert.ok(chatDetail.includes('refreshChatPairUserAvatar()'));
  assert.ok(chatDetail.includes('library.getChatPairUserSelection(roleId)'));
  assert.ok(chatDetail.includes('if (!isGroupChat && _chatPairAvatarUrl) return _chatPairAvatarUrl'));
  assert.ok(source.includes("CHAT_PAIR_KEY_PREFIX = 'maomao_chat_pair_user_avatar_v1_'"));
});


test('deleting a role removes only that role chat-pair assignment, not another role or global profile', async () => {
  const globalProfile = JSON.stringify({ avatar: 'my-private-profile' });
  const { api, values } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a' }, { id: 'role-b' }]),
    myProfile: globalProfile
  });
  const a = await api.add('role-a', 'data:image/jpeg;base64,A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,B');
  const c = await api.add('role-b', 'data:image/jpeg;base64,C');
  const d = await api.add('role-b', 'data:image/jpeg;base64,D');
  const pairA = api.linkPair('role-a', a.value.id, b.value.id);
  const pairB = api.linkPair('role-b', c.value.id, d.value.id);
  assert.equal((await api.applyPairToChat('role-a', pairA.value.id)).ok, true);
  assert.equal((await api.applyPairToChat('role-b', pairB.value.id)).ok, true);
  const beforeOther = values.get('maomao_chat_pair_user_avatar_v1_role-b');
  assert.equal((await api.removeRole('role-a')).ok, true);
  assert.equal(values.has('maomao_chat_pair_user_avatar_v1_role-a'), false);
  assert.equal(api.getChatPairUserSelection('role-a'), null);
  assert.equal(values.get('maomao_chat_pair_user_avatar_v1_role-b'), beforeOther);
  assert.equal(api.getChatPairUserSelection('role-b').assetId, d.value.assetId);
  assert.equal(values.get('myProfile'), globalProfile);
});

test('blocked role chat-assignment cleanup remains retryable after partial role removal', async () => {
  const options = {};
  const { api, values } = createLibrary({
    ai_custom_characters: JSON.stringify([{ id: 'role-a', avatar: 'old' }])
  }, options);
  const a = await api.add('role-a', 'data:image/jpeg;base64,A');
  const b = await api.add('role-a', 'data:image/jpeg;base64,B');
  const pair = api.linkPair('role-a', a.value.id, b.value.id);
  assert.equal((await api.applyPairToChat('role-a', pair.value.id)).ok, true);
  const oldChat = values.get('maomao_chat_pair_user_avatar_v1_role-a');
  options.failChatPairRemove = true;
  const fail = await api.removeRole('role-a');
  assert.equal(fail.ok, false);
  assert.equal(fail.error.code, 'STORAGE_FAILED');
  assert.equal(values.get('maomao_chat_pair_user_avatar_v1_role-a'), oldChat);
  assert.ok(api.listPendingRoleCleanups().value.includes('role-a'));
  options.failChatPairRemove = false;
  assert.equal((await api.removeRole('role-a')).ok, true);
  assert.equal(values.has('maomao_chat_pair_user_avatar_v1_role-a'), false);
  assert.equal(api.listPendingRoleCleanups().value.includes('role-a'), false);
});
