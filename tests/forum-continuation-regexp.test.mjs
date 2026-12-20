import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

for (const legacy of [false, true]) {
  test('forum continuation works ' + (legacy ? 'without' : 'with') + ' Unicode property escapes', () => {
    let unsupported = 0;
    const LegacyRegExp = new Proxy(RegExp, {
      construct(target, args) {
        if (String(args[0]).includes('\\p{')) {
          unsupported++;
          throw new SyntaxError('Unicode property escapes are not supported');
        }
        return Reflect.construct(target, args);
      },
    });
    const globals = { RegExp: legacy ? LegacyRegExp : RegExp };
    globals.window = globals;
    for (const path of ['forum-gossip', 'forum-world-events']) {
      vm.runInNewContext(readFileSync(new URL('../forum/' + path + '.js', import.meta.url), 'utf8'), globals);
    }
    const {ForumGossip: gossip, ForumWorldEvents: world} = globals;
    assert.equal(unsupported, legacy ? 2 : 0);
    assert.equal(gossip.isGossipPost({gossipStory:{outlineId:'double_life'}}), true);
    assert.equal(world.isEvent({worldEvent:{schema:1,themeId:'academy',arcId:'a'}}), true);
    assert.equal(gossip.isGossipPost({topic:'八卦吃瓜'}), false);
    assert.equal(world.isEvent({themeId:'academy'}), false);
    const original = '清晨我和隔壁同学一起搬来一张旧桌子后面贴了一张纸条今晚在灯塔前集合该选谁一直没有决定现在我们得一起重新讨论';
    assert.equal(gossip.isRepeat(original, [original.replace('旧桌子','旧桌子！')]), true);
    assert.equal(world.duplicated(original, [original.replace('旧桌子','旧桌子，')]), true);
  });
}
