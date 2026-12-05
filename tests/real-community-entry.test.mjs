import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const page = readFileSync(new URL('../forum/forum-settings.html', import.meta.url), 'utf8');
const script = page.match(/<script id="community-entry-script">([\s\S]*?)<\/script>/)[1];

function setup(replies) {
  const calls = [];
  const visits = [];
  const elements = new Map();
  for (const id of ['communityEntry', 'communityInviteForm', 'communityInvite', 'communityInviteStatus', 'communityJoin']) {
    assert.match(page, new RegExp('id="' + id + '"'));
    elements.set(id, {
      handlers: {},
      value: '',
      textContent: '',
      hidden: true,
      disabled: false,
      addEventListener(name, handler) { this.handlers[name] = handler; },
      setAttribute() {},
      focus() {}
    });
  }
  runInNewContext(script, {
    document: { getElementById: id => elements.get(id) },
    location: { assign: path => visits.push(path) },
    fetch: async (path, options) => {
      calls.push({ path, options });
      const next = replies.shift();
      assert.ok(next, 'Unexpected request to ' + path);
      return { ok: next.ok, json: async () => next.data };
    }
  });
  return {
    click: () => elements.get('communityEntry').handlers.click(),
    submit: code => {
      elements.get('communityInvite').value = code;
      return elements.get('communityInviteForm').handlers.submit({ preventDefault() {} });
    },
    calls, visits, elements
  };
}

test('forum theme settings send an invitation only after the member check and navigate only on acceptance', async () => {
  const entry = setup([
    { ok: true, data: { member: null } },
    { ok: false, data: { message: '邀请码无效' } },
    { ok: true, data: {} },
    { ok: true, data: { joined: true } }
  ]);
  await entry.click();
  assert.equal(entry.elements.get('communityInviteForm').hidden, false);
  await entry.submit('invalid-invite');
  assert.equal(entry.elements.get('communityInviteStatus').textContent, '邀请码无效');
  await entry.submit('unconfirmed-invite');
  assert.deepEqual(entry.visits, []);
  await entry.submit(' confirmed-invite ');
  const redeemed = entry.calls.at(-1);
  assert.equal(redeemed.path, '/api/community/invites/redeem');
  assert.equal(redeemed.options.method, 'POST');
  assert.equal(redeemed.options.credentials, 'same-origin');
  assert.deepEqual(JSON.parse(redeemed.options.body), { code: 'confirmed-invite' });
  assert.equal(entry.elements.get('communityInvite').value, '');
  assert.deepEqual(entry.visits, ['/real-community/index.html']);
});

test('forum theme settings open the community only for confirmed active members', async () => {
  for (const [status, allowed] of [['active', true], ['suspended', false]]) {
    const entry = setup([{ ok: true, data: { member: { status } } }]);
    await entry.click();
    assert.equal(entry.calls.length, 1);
    assert.equal(entry.calls[0].path, '/api/community/me');
    assert.equal(entry.visits.length, allowed ? 1 : 0);
    assert.equal(entry.elements.get('communityInviteForm').hidden, true);
  }
});
