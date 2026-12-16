import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../shared/js/phone/group-chat-policy.js', import.meta.url), 'utf8');
const sandbox = { window: {} };
vm.runInNewContext(source, sandbox);
const policy = sandbox.window.GroupChatPolicy;

test('default new-group members can continue an enabled auto-chat turn', () => {
  const members = [
    { id: 'role-a', name: '林晚', talkativeness: 0.5, replyThreshold: 55, interests: [], expertiseTags: [], backgroundTags: [] },
    { id: 'role-b', name: '陈屿', talkativeness: 0.5, replyThreshold: 55, interests: [], expertiseTags: [], backgroundTags: [] }
  ];
  const decision = policy.selectSpeaker({
    members,
    availableMembers: members,
    text: '大家晚上好',
    isFollowup: true,
    previousSpeakerId: 'role-a',
    relationships: {},
    random: () => 0.5
  });
  assert.ok(decision, 'default auto-chat follow-up should pick a different member');
  assert.equal(decision.member.id, 'role-b');
  assert.equal(decision.fallback, false);
});

test('explicit quiet thresholds still end autonomous chatter naturally', () => {
  const members = [
    { id: 'role-a', name: '林晚', talkativeness: 0.2, replyThreshold: 85 },
    { id: 'role-b', name: '陈屿', talkativeness: 0.4, replyThreshold: 85 }
  ];
  assert.equal(policy.selectSpeaker({
    members,
    availableMembers: members,
    text: '好',
    isFollowup: true,
    previousSpeakerId: 'role-a',
    random: () => 0
  }), null);
});
