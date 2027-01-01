import test from 'node:test';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html = readFileSync(new URL('../worldbook/characters/characters.html', import.meta.url), 'utf8');
const manager = readFileSync(new URL('../worldbook/characters/js/characters-manager.js', import.meta.url), 'utf8');
const client = readFileSync(new URL('../shared/js/phone/character-card-client.js', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

test('character editor exposes no internal project name in buttons, studio or draft-recovery UI', () => {
  assert.match(html, /id="btnImportRole"[^>]*>导入角色档案（JSON）或人设正文（TXT \/ DOCX）<\/button>/);
  assert.match(html, /class="studio-topline"><span>头像编辑<\/span>/);
  assert.match(html, /class="recovery-kicker">草稿恢复<\/div>/);
  const visibleHtml = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(visibleHtml, /MAOMAO/i, 'private implementation name must never be rendered on the character editor');
});

test('signed imports still reject external cards, but all exposed errors use neutral text', () => {
  assert.match(manager, /data\.format !== 'maomao-character'/);
  assert.match(manager, /data\.version !== 2/);
  assert.match(manager, /data\.proof\.algorithm !== 'HMAC-SHA256'/);
  assert.match(manager, /await window\.MAOMAOCharacterCards\.verify\(data\)/);
  assert.match(manager, /window\.MAOMAOCharacterCards\.sign\(file\.character\)/);
  const messages = [
    ...manager.matchAll(/(?:throw new Error|setSaveStatus)\(\s*(['"])([^'"]*)\1/g)
  ].map(match => match[2]);
  assert.ok(messages.length > 12, 'regression guard must inspect actual visible status and errors');
  for (const message of messages) {
    assert.doesNotMatch(message, /MAOMAO/i, 'status and errors must not display the private name');
  }
  assert.doesNotMatch(client, /fail\('[^']*MAOMAO/i);
  assert.match(manager, /仅支持导入已验证签名的角色档案/);
});

test('PWA refreshes the edited resources and notification headings use neutral names', () => {
  const cacheVersion = Number(sw.match(/^const CACHE_NAME = 'phone-app-pwa-v(\d+)'/m)?.[1] || 0);
  assert.ok(cacheVersion >= 289, 'do not regress the previously validated PWA cache baseline');
  assert.ok(html.includes('character-card-client.js?v=20261122-neutral-v1'));
  assert.ok(sw.includes('character-card-client.js?v=20261122-neutral-v1'));
  const managerVersion=html.match(/characters-manager\.js\?v=(\d{8}-[A-Za-z0-9-]+)/)?.[1];
  assert.ok(managerVersion && Number(managerVersion.slice(0,8))>=20261203,'R72 role editor must not regress to its old resource version');
  assert.ok(sw.includes('characters-manager.js?v='+managerVersion),'page and PWA must reference the exact same manager version');
  // Use the validated role name and one persisted message; never render
  // arbitrary server URLs or raw payload directly in the OS notification.
  assert.match(sw, /showNotification\('推送测试'/);
  assert.match(sw, /showNotification\([^)]*visiblePushText\(payload\.title, 48\) \|\| '新消息'/);
  assert.match(sw, /body: cloudInbox \? [^\n]* : visiblePushText\(payload\.body, 120\) \|\| '发来一条新消息'/);
  assert.match(sw, /function visiblePushText\(/);
  assert.match(sw, /data: \{ kind: 'test' \}/);
  assert.match(sw, /data: \{ kind: 'chat_message', roleId: roleId, accountId: accountId/);
  assert.doesNotMatch(sw, /payload\.title \|\| '新消息'/);
  assert.doesNotMatch(sw, /pushTargetUrl\(payload\.url\)/);
  assert.doesNotMatch(sw, /showNotification\([^\n]*MAOMAO/i);
});

test('actual SW push handlers filter both body paths and recheck account before opening', async () => {
  const accountId = 'MAO-ABCDEFGHIJKL', other = 'MAO-MNOPQRSTUVWX', roleId = 'role&x=1';
  const scope = 'https://example.test/', listeners = new Map(), opened = [], notices = [];
  let session = accountId, preference;
  const self = {
    location: {origin: new URL(scope).origin},
    addEventListener: (event, listener) => listeners.set(event, listener),
    registration: {scope, showNotification: async (title, options) => notices.push({title, ...options})},
    clients: {matchAll: async () => [], openWindow: async url => opened.push(url)}
  };
  const indexedDB = {open(name) {
    if (name.endsWith('__mao_mask_routing_v1__')) {
      const request = {transaction:{abort(){queueMicrotask(()=>request.onerror());}}};
      queueMicrotask(()=>request.onupgradeneeded());
      return request; // authentic absent routing database, existing unpartitioned account
    }
    const store = {get() { queueMicrotask(() => tx.oncomplete()); return {result: preference}; }};
    const tx = {objectStore: () => store};
    const request = {result: {transaction: () => tx, close() {}}};
    queueMicrotask(() => request.onsuccess());
    return request;
  }};
  const fetch = async () => ({ok:true, json:async () => ({account:{id:session, status:'active', role:'user'}})});
  runInNewContext(sw, {self, indexedDB, fetch, URL, Response, caches:{}, console, setTimeout, clearTimeout});
  async function fire(type, event) {
    const tasks = [];
    listeners.get(type)({...event, waitUntil(task) { tasks.push(task); }});
    assert.ok(tasks.length);
    await Promise.all(tasks);
  }
  const click = data => fire('notificationclick', {notification:{data, close(){}}});
  const unsafe = 'https://example.test/secret javascript:bad www.example.org 127.0.0.1';
  const long = '🌙'.repeat(125);
  async function push(fields) {
    const start = notices.length;
    const payload = {type:'chat_message', roleId, accountId, title:unsafe, body:unsafe, url:unsafe, ...fields};
    await fire('push', {data:{json:() => payload}});
    assert.equal(notices.length, start + 1);
    assert.doesNotMatch(JSON.stringify(notices[start]), /secret|javascript:|example\.org|127\.0\.0\.1/);
    return notices[start];
  }
  const ordinary = await push({title:unsafe+' '+long, body:unsafe+' '+long});
  assert.equal(ordinary.title, '🌙'.repeat(48));
  assert.equal(ordinary.body, '🌙'.repeat(120));
  assert.equal((await push({})).body, '发来一条新消息');
  assert.equal((await push({body:{text:'secret'}})).body, '发来一条新消息');
  await click(ordinary.data);
  assert.equal(opened.pop(), scope+'chat/v21/r21.html?chat='+encodeURIComponent(roleId)+'&type=role&account='+accountId+'&maskRoute=unpartitioned-v1');
  const enabled = {version:1, accountId, enabled:true, roles:[[roleId,'本机角色']]};
  for (preference of [undefined, {...enabled, enabled:false}, {...enabled, accountId:other}, {...enabled, roles:[['another','其他角色']]}]) {
    const hidden = await push({cloudInbox:true, title:'secret', body:'secret'});
    assert.equal(hidden.title, '角色消息');
    assert.equal(hidden.body, '打开查看新消息');
  }
  preference = enabled;
  const cloud = await push({cloudInbox:true, title:'secret', body:unsafe+' '+long});
  assert.equal(cloud.title, '本机角色');
  assert.equal(cloud.body, '🌙'.repeat(120));
  assert.equal((await push({cloudInbox:true})).body, '发来一条新消息');
  await click(cloud.data);
  assert.equal(opened.pop(), scope+'chat/v21/r21.html?chat='+encodeURIComponent(roleId)+'&type=role&account='+accountId+'&maskRoute=unpartitioned-v1');
  session = other;
  await click(ordinary.data);
  await click(cloud.data);
  assert.deepEqual(opened, []);
  const diagnostic = await push({type:'test', body:'secret'});
  assert.equal(diagnostic.title, '推送测试');
  assert.equal(diagnostic.body, '测试通知已送达，打开小手机查看。');
  await click(diagnostic.data);
  assert.equal(opened.pop(), scope+'settings/settings.html?page=04', '远程自检通知也必须返回正式外观设置页');
});
