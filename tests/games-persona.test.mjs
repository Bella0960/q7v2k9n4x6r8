import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import vm from 'node:vm';

/* 游戏大厅人设契约：角色库真实字段 persona + tone 必须注入所有游戏台词，
   只读当前角色不串人，无 API 兜底台词也按性格调味。 */

const root = fileURLToPath(new URL('../', import.meta.url));
const page = readFileSync(resolve(root, 'games/games.html'), 'utf8');
const cooking = readFileSync(resolve(root, 'games/js/cooking.js'), 'utf8');

function slice(src, from, to) {
  const start = src.indexOf(from);
  const end = src.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `cannot slice ${from}`);
  return src.slice(start, end);
}

const personaBlock = slice(page, 'function personaText(r){', 'function roleLine(context,fallback){');
const detectiveBlock = slice(page, 'function detectivePersona(r){', 'function startCase(){');

function makeCtx(activeRole) {
  const sandbox = {
    activeRole,
    defaultRole: { id: 'default-partner', name: '默认搭档', personality: '自然' },
    roleName: (r) => (r && (r.name || r.nickname)) || '游戏搭档',
  };
  vm.createContext(sandbox);
  vm.runInContext(personaBlock + detectiveBlock, sandbox);
  return sandbox;
}

const cold = { id: 'a', name: '阿冷', persona: '高冷寡言的外科医生，不轻易夸人', tone: '短句，冷淡，偶尔毒舌' };
const lively = { id: 'b', name: '小阳', persona: '活泼开朗的大学生，话痨', tone: '语气上扬，爱用感叹号' };

test('characterTraits 注入 persona 与 tone（角色库真实字段）', () => {
  const ctx = makeCtx(cold);
  const traits = ctx.characterTraits();
  assert.match(traits, /阿冷/);
  assert.match(traits, /高冷寡言的外科医生/);
  assert.match(traits, /短句，冷淡，偶尔毒舌/);
  assert.match(traits, /必须符合上面的人设与语气/);
});

test('不串角色：只含当前角色人设', () => {
  const ctx = makeCtx(cold);
  const traits = ctx.characterTraits();
  assert.doesNotMatch(traits, /小阳|活泼开朗的大学生/);
  const traitsB = ctx.characterTraits(lively);
  assert.match(traitsB, /小阳/);
  assert.doesNotMatch(traitsB, /阿冷|外科医生/);
});

test('旧字段仍补充注入且去重', () => {
  const ctx = makeCtx({ id: 'c', name: '旧', personality: '沉稳', speechStyle: '慢条斯理', persona: '沉稳' });
  const traits = ctx.characterTraits();
  assert.match(traits, /慢条斯理/);
  assert.equal(traits.split('沉稳').length - 1 >= 1, true);
});

test('兜底台词按人设调味', () => {
  const ctx = makeCtx(cold);
  assert.equal(ctx.personaArchetype(), 'cold');
  assert.doesNotMatch(ctx.styledFallback('哈哈我赢啦！太棒了！'), /！|哈哈/);
  const ctx2 = makeCtx(lively);
  assert.equal(ctx2.personaArchetype(), 'lively');
  assert.match(ctx2.styledFallback('我赢啦！'), /！/);
});

test('侦探小队人设含 persona 与 tone', () => {
  const ctx = makeCtx(cold);
  const text = ctx.detectivePersona(cold);
  assert.match(text, /高冷寡言的外科医生/);
  assert.match(text, /短句，冷淡/);
});

test('厨房与小队讨论同步注入 persona/tone', () => {
  assert.match(cooking, /activeRole\.persona/);
  assert.match(cooking, /activeRole\.tone/);
  assert.match(page, /r\.persona\|\|r\.personality/);
  assert.match(page, /r\.tone\|\|r\.speechStyle/);
  assert.match(page, /styledFallback\(fallback\)/);
});

test('沉浸式侦探保留人设且不提前泄底', () => {
  const imm = readFileSync(resolve(root, 'games/js/immersive-v21.js'), 'utf8');
  assert.match(imm, /persona: p\.persona/);
  assert.match(imm, /tone: p\.tone/);
  assert.match(imm, /immArchetype/);
  assert.doesNotMatch(imm, /指向的只有|唯独.*说法对不上|我同意——是/);
  assert.match(imm, /var highlight = false/);
});

test('无 API 发言用实际队员，不硬编码内置 NPC', () => {
  assert.doesNotMatch(page, /档案顾问沈砚：先把问题|沈砚把记录重新排|林见秋凑近看了看|周予安提醒/);
  assert.match(page, /detectiveParty\(team\)/);
  assert.match(page, /String\(x\.id\)===String\(r\.id\)/);
});

test('characterTraits 不重复注入 persona/tone', () => {
  const ctx = makeCtx({ id: 'd', name: '丁', persona: '独特人设标记甲', tone: '独特语气标记乙', personality: '补充性格丙' });
  const traits = ctx.characterTraits();
  assert.equal(traits.split('独特人设标记甲').length - 1, 1);
  assert.equal(traits.split('独特语气标记乙').length - 1, 1);
  assert.match(traits, /补充性格丙/);
});

test('性格分类不被否定词误判', () => {
  const ctx = makeCtx({ id: 'e', name: '戊', persona: '不冷淡，活泼开朗，对你很温柔', tone: '外冷内热' });
  assert.notEqual(ctx.personaArchetype(), 'cold');
});

test('证词反应不硬编码内置 NPC', () => {
  assert.doesNotMatch(page, /沈砚低声补充|林见秋记下了|周予安没有急着/);
});

test('多行人设不重复注入', () => {
  const ctx = makeCtx({ id: 'f', name: '己', persona: '第一行人设\n第二行人设', tone: '语气一行\n语气二行', personality: '补充性格' });
  const traits = ctx.characterTraits();
  assert.equal(traits.split('第一行人设').length - 1, 1);
  assert.equal(traits.split('语气二行').length - 1, 1);
  assert.match(traits, /补充性格/);
});

test('否定词变体不误判', () => {
  const a = makeCtx({ id: 'g', name: '庚', persona: '不活泼，冷淡寡言' });
  assert.equal(a.personaArchetype(), 'cold');
  const b = makeCtx({ id: 'h', name: '辛', persona: '绝不温柔，强势好胜' });
  assert.notEqual(b.personaArchetype(), 'gentle');
});

test('子集行不重复注入', () => {
  const ctx = makeCtx({ id: 'i', name: '壬', persona: '第一行\n第二行', description: '第一行', tone: '语气甲', bio: '语气甲' });
  const traits = ctx.characterTraits();
  assert.equal(traits.split('第一行').length - 1, 1);
  assert.equal(traits.split('语气甲').length - 1, 1);
});

test('否定词全词表', () => {
  assert.notEqual(makeCtx({id:'j',name:'癸',persona:'不毒舌不傲娇，沉稳理性'}).personaArchetype(),'cold');
  assert.notEqual(makeCtx({id:'k',name:'子',persona:'不话痨，温柔体贴'}).personaArchetype(),'lively');
  assert.notEqual(makeCtx({id:'l',name:'丑',persona:'没有冷淡，沉稳'}).personaArchetype(),'cold');
  assert.equal(makeCtx({id:'m',name:'寅',persona:'不太活泼，冷淡'}).personaArchetype(),'cold');
});

test('style 旧字段全线保留', () => {
  const ctx = makeCtx({ id: 'n', name: '卯', style: '冷淡寡言' });
  assert.equal(ctx.personaArchetype(), 'cold');
  assert.match(ctx.characterTraits(), /冷淡寡言/);
  assert.match(cooking, /activeRole\.style/);
  assert.match(page, /!x\.id&&x\.name===roleName/);
});

test('沉浸式保留 style 旧字段', () => {
  const imm = readFileSync(resolve(root, 'games/js/immersive-v21.js'), 'utf8');
  assert.match(imm, /p\.speech\|\|p\.style/);
});
