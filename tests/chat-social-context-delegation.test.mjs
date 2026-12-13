import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';

/* P0 聊天控制器职责分离第二步：主角色社会上下文归位契约（2026-12-12 架构整改）。
 *
 * 算法权威 = MAOMAOChatRoleContext.buildCharacterSocialPrompt
 *（shared/js/phone/chat-role-context.js，聊天域角色上下文模块，纯函数无 IO）。
 * 归置边界（本增量纠正项）：聊天专属上下文不得进入通用 PhoneContext——
 * phone_context.js 继续只承担通用共享能力，聊天专属上下文归聊天域。
 * 聊天页 chat-detail 只允许委托：不得内联自建同域实现；域模块缺失时必须
 * 失败闭口（CHAT_ROLE_CONTEXT_SOCIAL_UNAVAILABLE → 本轮停止），禁止页面级回退。
 * 输出契约与迁出前逐字符一致（第四节 fixture golden-master 等价校验）：主角色
 * 前缀标题、逐字段 420/160/360 上限、lifeLine 1100、30 名 NPC、12 条生活事件、
 * 日期倒序、空标题剔除、输入数组不被变异。
 * 缓存契约：chat-role-context.js 内容变更 → 三个加载页（chat-detail/date/journey）
 * 与 sw.js 预缓存同步 bump ?v=（20261120identity2 → 20261212social1）。
 * 边界：不动 #646、不动 V19 视觉、不动 rp-default-protocol 版本契约。
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(resolve(root, p), 'utf8');

const chatDetail = read('chat/chat/chat-detail.html');
const chatRoleContext = read('shared/js/phone/chat-role-context.js');
const phoneContext = read('shared/js/phone/phone_context.js');
const serviceWorker = read('sw.js');

const SOCIAL_VERSION = '20261212social1';

function loadChatRoleContext() {
  const context = {
    window: {}, Date, JSON, Array, String, Number, Object, Boolean, Math, console
  };
  runInNewContext(chatRoleContext, context);
  return context.window.MAOMAOChatRoleContext;
}

test('主角色社会上下文算法归位聊天域模块，聊天页仅委托并失败闭口', () => {
  assert.match(chatRoleContext, /function buildCharacterSocialPrompt\(/,
    '算法权威必须在 chat-role-context.js（聊天域）');
  assert.match(chatRoleContext, /buildCharacterSocialPrompt: buildCharacterSocialPrompt/,
    '必须导出到 MAOMAOChatRoleContext（Object.freeze 契约）');
  const bodyStart = chatRoleContext.indexOf('function buildCharacterSocialPrompt(');
  const bodyEnd = chatRoleContext.indexOf('global.MAOMAOChatRoleContext = Object.freeze', bodyStart);
  assert.ok(bodyStart >= 0 && bodyEnd > bodyStart, '域模块函数定位失败');
  const body = chatRoleContext.slice(bodyStart, bodyEnd);
  assert.doesNotMatch(body, /localStorage|PhoneStorage|PhoneAPI|IndexedDB|fetch\(/,
    'buildCharacterSocialPrompt 必须保持纯函数无 IO');

  // 归置边界（本增量纠正）：通用 PhoneContext 不得接管聊天专属上下文。
  assert.doesNotMatch(phoneContext, /buildCharacterSocialPrompt/,
    'phone_context.js 不得包含聊天专属社会上下文算法（归 MAOMAOChatRoleContext）');

  assert.match(chatDetail, /assemblerSections\.relationships/,
    '页面必须经 ContextAssembler relationships 段委托聊天域模块');
  assert.match(chatDetail, /assemblerSections\.roleState/,
    '页面必须经 ContextAssembler roleState 段委托聊天域模块');
  assert.doesNotMatch(chatDetail, /主角色的人物关系网络/,
    '页面不得保留内联算法实现');
  assert.doesNotMatch(chatDetail, /主角色近期生活事件/,
    '页面不得保留内联算法实现');
  assert.doesNotMatch(chatDetail, /function buildCharacterSocialPrompt\(role\)/,
    '页面不得保留页面级委托包装（单聊与群聊统一经 ContextAssembler）');
  assert.match(chatDetail, /上下文协调模块不可用/,
    '协调模块缺失时必须失败闭口');
  assert.match(chatDetail, /角色生活资料读取失败，本轮已停止/,
    '闭口必须对用户可见并停止本轮，禁止静默降级');
  assert.match(chatDetail, new RegExp('chat-role-context\\.js\\?v=' + SOCIAL_VERSION),
    '聊天页必须以新版本参数真实加载聊天域模块');
  assert.match(serviceWorker, new RegExp('chat-role-context\\.js\\?v=' + SOCIAL_VERSION),
    'PWA 预缓存必须同步新版本参数覆盖聊天域模块');
});

test('输出契约逐字符保持：标题前缀、字段上限、条数上限与排序', () => {
  const NS = loadChatRoleContext();

  assert.equal(NS.buildCharacterSocialPrompt(null), '');
  assert.equal(NS.buildCharacterSocialPrompt(undefined), '');
  assert.equal(NS.buildCharacterSocialPrompt({}), '');
  // VM realm 抛出的 TypeError 与宿主构造器不同源，按消息匹配（跨 realm 安全）。
  assert.throws(
    () => NS.buildCharacterSocialPrompt({ lifeEvents: [null, { title: '合法条目', date: '2026-01-01' }] }),
    /Cannot read properties of null \(reading 'date'\)/,
    '排序比较器遇到非法条目按迁出前行为抛出，由页面调用处 try/catch 失败闭口');

  const long = '长'.repeat(600);
  const longLife = '长'.repeat(1200);
  const role = {
    tone: '温柔但嘴硬',
    npcCharacters: [
      null,
      { name: '   ', relation: 'x' },
      {
        name: '林晚', relation: '发小', category: 'friend', awareness: 'known',
        profession: long, personality: '安静', relationNotes: long,
        connections: '同小区长大', speechStyle: long, currentStatus: '在准备考试'
      },
      {
        name: '陈屿', category: 'family', awareness: 'unknown', relation: '',
        background: long
      }
    ],
    lifeLine: longLife,
    lifeEvents: [
      { title: '面试', date: '2026-12-01', status: 'planned', people: long, detail: long, createdAt: 2 },
      { title: '搬家', date: '2026-11-20', status: 'done', createdAt: 1 },
      { title: '', date: '2026-10-01' }
    ]
  };
  const originalEventOrder = role.lifeEvents.map(e => e.title);
  const text = NS.buildCharacterSocialPrompt(role);

  assert.match(text, /【主角色说话与表达习惯】\n温柔但嘴硬/);
  assert.match(text, /【主角色的人物关系网络】/);
  assert.match(text, /人物：林晚；关系：发小；分类：朋友；用户已认识此人。/);
  assert.match(text, /人物：陈屿；关系：家人；分类：家人；用户尚未认识此人。/,
    '关系回退链保持迁出前行为：npc.relation → 分类标签 → 其他关系');
  assert.ok(text.includes('身份 / 职业：' + '长'.repeat(420)), '关系字段保持 420 上限');
  assert.ok(!text.includes('身份 / 职业：' + '长'.repeat(421)), '关系字段不得超 420');
  assert.match(text, /人物关系规则：这些人是主角色生活中的独立个体/);

  assert.ok(text.includes('【主角色生活状态与长期安排】\n' + '长'.repeat(1100)),
    'lifeLine 保持 1100 上限');
  assert.ok(!text.includes('【主角色生活状态与长期安排】\n' + '长'.repeat(1101)),
    'lifeLine 不得超 1100');

  assert.match(text, /【主角色近期生活事件】/);
  assert.match(text, /事件：面试；日期：2026-12-01；状态：计划中/);
  assert.match(text, /事件：搬家；日期：2026-11-20；状态：已发生/);
  assert.ok(!text.includes('2026-10-01'), '空标题事件必须剔除');
  assert.ok(text.indexOf('面试') < text.indexOf('搬家'), '事件按日期倒序');
  assert.ok(text.includes('涉及人物：' + '长'.repeat(160)), '涉及人物保持 160 上限');
  assert.ok(!text.includes('涉及人物：' + '长'.repeat(161)), '涉及人物不得超 160');
  assert.ok(text.includes('事件细节：' + '长'.repeat(360)), '事件细节保持 360 上限');
  assert.ok(!text.includes('事件细节：' + '长'.repeat(361)), '事件细节不得超 360');
  assert.match(text, /生活连续性规则：把人物关系和生活线当作持续背景/);

  assert.deepEqual(role.lifeEvents.map(e => e && e.title), originalEventOrder,
    '输入 lifeEvents 数组不得被排序变异');
});

test('输出契约逐字符保持：NPC 30 名上限与生活事件 12 条上限', () => {
  const NS = loadChatRoleContext();

  const manyNpcs = Array.from({ length: 34 }, (_, i) => ({ name: '人物' + i }));
  const npcText = NS.buildCharacterSocialPrompt({ npcCharacters: manyNpcs });
  const npcLines = npcText.match(/人物：人物\d+；/g) || [];
  assert.equal(npcLines.length, 30, 'NPC 最多 30 名');

  const manyEvents = Array.from({ length: 14 }, (_, i) => ({
    title: '事项' + i,
    date: '2026-01-' + String(14 - i).padStart(2, '0')
  }));
  const eventText = NS.buildCharacterSocialPrompt({ lifeEvents: manyEvents });
  const eventLines = eventText.match(/事件：事项\d+/g) || [];
  assert.equal(eventLines.length, 12, '生活事件最多 12 条');
  assert.ok(!eventText.includes('事项12') && !eventText.includes('事项13'),
    '最旧的 2 条事件必须被上限截断');

  const fallback = NS.buildCharacterSocialPrompt({ speechStyle: '简洁直接' });
  assert.match(fallback, /【主角色说话与表达习惯】\n简洁直接/,
    'speechStyle 回退通道保持不变');
});

/* ── fixture golden-master 前后等价校验 ─────────────────────────────────
 * GOLDEN_SOCIAL_PROMPT_SOURCE 是从迁出前 chat-detail.html（基线 1b8f4edac，
 * git show HEAD:chat/chat/chat-detail.html）逐字符提取的原实现快照，仅作
 * 等价校验基准（golden master），不是权威实现；权威实现唯一存在于
 * chat-role-context.js。String.raw 保证源内 \n 转义不被外层解释。
 * ──────────────────────────────────────────────────────────────────── */
const GOLDEN_SOCIAL_PROMPT_SOURCE = String.raw`
            function buildCharacterSocialPrompt(role) {
                if (!role || typeof role !== 'object') return '';
                var lines = [];
                var speechStyle = String(role.tone || role.speechStyle || role.speech || '').trim();
                if (speechStyle) lines.push('【主角色说话与表达习惯】\n' + speechStyle);
                var npcs = Array.isArray(role.npcCharacters) ? role.npcCharacters : [];
                var awarenessLabels = {
                    known: '用户已认识此人',
                    heard: '用户听说过此人，但不代表熟悉或见过',
                    unknown: '用户尚未认识此人'
                };
                var categoryLabels = {
                    family: '家人',
                    friend: '朋友',
                    work: '工作 / 学习',
                    other: '其他关系'
                };

                if (npcs.length) {
                    lines.push('【主角色的人物关系网络】');
                    npcs.slice(0, 30).forEach(function (npc) {
                        if (!npc || !String(npc.name || '').trim()) return;
                        var relation = String(npc.relation || categoryLabels[npc.category] || '其他关系').trim();
                        var category = categoryLabels[npc.category] || '其他关系';
                        var awareness = awarenessLabels[npc.awareness] || awarenessLabels.known;
                        lines.push('人物：' + String(npc.name).trim() + '；关系：' + relation + '；分类：' + category + '；' + awareness + '。');
                        [
                            ['身份 / 职业', npc.profession],
                            ['性格', npc.personality],
                            ['背景', npc.background],
                            ['与主角色的相处方式', npc.relationNotes],
                            ['与其他人物的关系', npc.connections],
                            ['说话习惯', npc.speechStyle],
                            ['个人生活与近况', npc.currentStatus]
                        ].forEach(function (field) {
                            var value = String(field[1] || '').trim();
                            if (value) lines.push(field[0] + '：' + value.slice(0, 420));
                        });
                    });
                    lines.push('人物关系规则：这些人是主角色生活中的独立个体，也有自己的生活与关系。严格依据档案，不擅自编造既成事实或共同经历。用户已认识的人可以在合适语境自然提起；用户听说过的人不代表熟悉；用户尚未认识的人不能被说成用户的熟人，若要引入应先自然介绍。不要每轮强行提 NPC，也不要逐条背诵档案。');
                }

                var lifeLine = String(role.lifeLine || '').trim();
                if (lifeLine) lines.push('【主角色生活状态与长期安排】\n' + lifeLine.slice(0, 1100));

                var events = Array.isArray(role.lifeEvents) ? role.lifeEvents.slice() : [];
                var statusLabels = { planned: '计划中', ongoing: '进行中', done: '已发生' };
                events.sort(function (a, b) {
                    return String(b.date || '').localeCompare(String(a.date || ''))
                        || Number(b.createdAt || 0) - Number(a.createdAt || 0);
                });
                if (events.length) {
                    lines.push('【主角色近期生活事件】');
                    events.slice(0, 12).forEach(function (item) {
                        if (!item || !String(item.title || '').trim()) return;
                        lines.push('事件：' + String(item.title).trim()
                            + (item.date ? '；日期：' + String(item.date) : '')
                            + (statusLabels[item.status] ? '；状态：' + statusLabels[item.status] : ''));
                        if (item.people) lines.push('涉及人物：' + String(item.people).slice(0, 160));
                        if (item.detail) lines.push('事件细节：' + String(item.detail).slice(0, 360));
                    });
                }

                if (!lines.length) return '';
                lines.push('生活连续性规则：把人物关系和生活线当作持续背景，而不是固定播报任务。计划中的事件不能说成已完成，过去事件不能随意改写；仅在话题相关、角色确实想到或适合分享时自然提起。');
                return lines.join('\n');
            }
`;

function loadGolden() {
  const sandbox = {};
  // 只剥离模板字面量首尾各一个换行；正文与 HEAD 提取快照逐字符一致。
  runInNewContext(GOLDEN_SOCIAL_PROMPT_SOURCE.replace(/^\n/, '').replace(/\n$/, ''), sandbox);
  return sandbox.buildCharacterSocialPrompt;
}

test('fixture 前后等价：迁出前 golden master 与聊天域模块输出逐字符一致', () => {
  const NS = loadChatRoleContext();
  const golden = loadGolden();
  assert.equal(typeof golden, 'function', 'golden master 加载失败');

  const long = '长'.repeat(600);
  const longLife = '长'.repeat(1200);
  const buildComprehensiveRole = () => ({
    tone: '温柔但嘴硬',
    npcCharacters: [
      null,
      { name: '   ', relation: 'x' },
      {
        name: '林晚', relation: '发小', category: 'friend', awareness: 'known',
        profession: long, personality: '安静', relationNotes: long,
        connections: '同小区长大', speechStyle: long, currentStatus: '在准备考试'
      },
      {
        name: '陈屿', category: 'family', awareness: 'unknown', relation: '',
        background: long
      },
      { name: '周叙', awareness: 'heard', category: 'work', profession: '楼下咖啡店新来的店员' }
    ],
    lifeLine: longLife,
    lifeEvents: [
      { title: '投稿截稿', date: '2026-12-28', status: 'planned', people: long, detail: long, createdAt: 5 },
      { title: '旧书店周年活动', date: '2026-12-28', status: 'ongoing', people: '书店老板和常客们', detail: '帮忙布置场地和签到台。', createdAt: 7 },
      { title: '搬家', date: '2026-11-20', status: 'done', people: '陈屿', detail: '', createdAt: 2 },
      { title: '', date: '2026-10-01', status: 'planned', createdAt: 3 }
    ]
  });
  const buildCapsRole = () => ({
    npcCharacters: Array.from({ length: 34 }, (_, i) => ({
      name: '人物' + i,
      profession: '职业' + i,
      awareness: i % 2 ? 'heard' : 'known',
      category: ['family', 'friend', 'work', 'other'][i % 4]
    })),
    lifeEvents: Array.from({ length: 14 }, (_, i) => ({
      title: '事项' + i,
      date: '2026-01-' + String(14 - i).padStart(2, '0'),
      status: 'planned',
      createdAt: i
    }))
  });

  const fixtures = [
    ['comprehensive-full-fields', buildComprehensiveRole()],
    ['minimal-speech-style', { speechStyle: '简洁直接，不用语气词。' }],
    ['tone-third-fallback', { speech: '只用短句。' }],
    ['empty-arrays', { npcCharacters: [], lifeEvents: [] }],
    ['caps-30-npc-12-events', buildCapsRole()]
  ];
  for (const [name, input] of fixtures) {
    assert.equal(NS.buildCharacterSocialPrompt(input), golden(input),
      'fixture「' + name + '」输出与迁出前实现不一致');
  }

  // 异常路径同样等价：非法事件条目按迁出前行为抛出（页面调用处失败闭口）。
  const badInput = { lifeEvents: [null, { title: '合法条目', date: '2026-01-01' }] };
  assert.throws(() => NS.buildCharacterSocialPrompt(badInput),
    /Cannot read properties of null \(reading 'date'\)/);
  assert.throws(() => golden(badInput),
    /Cannot read properties of null \(reading 'date'\)/);
});
