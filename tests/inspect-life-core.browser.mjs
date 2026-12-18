import {installLifeFixture} from './life-browser-scope.mjs';
/**
 * 第四轮 Character Life Core 浏览器验收。
 * 覆盖：真实 phone.html 模块加载、角色隔离、刷新恢复、生成失败不覆盖、390/768 无横向溢出。
 * 不调用真实模型；AI 失败通过页面内假 requester 注入，真实 API 联调需另行记录。
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const port = Number(process.env.INSPECT_LIFE_QA_PORT || 4188);
const origin = `http://127.0.0.1:${port}`;
const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
const server = spawn(process.execPath, [
  viteBin, 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'
], { stdio: 'ignore' });

let browser;
const errors = [];

async function waitServer() {
  for (let i = 0; i < 80; i++) {
    if (server.exitCode !== null) throw new Error(`Vite preview 提前退出：${server.exitCode}`);
    try {
      const response = await fetch(`${origin}/inspect-phone/phone.html?id=role-a`, {
        signal: AbortSignal.timeout(500)
      });
      if (response.status === 200) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Vite preview 未就绪');
}

async function openRole(context, roleId) {
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(`${roleId}: ${error.message}`));
  await page.goto(`${origin}/inspect-phone/phone.html?id=${encodeURIComponent(roleId)}`, {
    waitUntil: 'domcontentloaded'
  });
  await page.waitForFunction(() => {
    const api = window.MaoInspectLife;
    return !!(api && (api.getDefault() || api.getBootstrapError()));
  }, null, { timeout: 10000 });

  const bootstrapError = await page.evaluate(() => {
    const error = window.MaoInspectLife.getBootstrapError();
    return error ? (error.code || error.message || String(error)) : null;
  });
  assert.equal(bootstrapError, null, `生活核心初始化失败：${bootstrapError}`);
  return page;
}

try {
  await waitServer();
  browser = await chromium.launch(process.env.EDGE_TEST ? {channel:'msedge'} : {});

  for (const width of [390, 768]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 768 ? 1024 : 844 },
      isMobile: width < 600,
      hasTouch: width < 600,
      serviceWorkers: 'block'
    });
    await installLifeFixture(context);
    await context.addInitScript(() => {
      localStorage.setItem('phone_worldbooks', JSON.stringify([
        {id:'book-a',name:'书店',content:'每周三闭店'},
        {id:'book-b',name:'未绑定',content:'别人的世界书'}
      ]));
      localStorage.setItem('chat_memories_role-a',JSON.stringify([{status:'fixed',content:'记住窗边座位'},{status:'confirmed',content:'常借历史小说'}]));
      localStorage.setItem('ai_custom_characters', JSON.stringify([
        { id: 'role-a', worldBookIds:['book-a'], persona:'安静的古籍修复学徒', name: '小林', description: '喜欢书店的大学生' },
        { id: 'role-b', name: '阿澈', description: '独立设计师' }
      ]));
    });

    const pageA = await openRole(context, 'role-a');
    const first = await pageA.evaluate(async () => {
      const core = window.MaoInspectLife.getDefault();
      await core.events.record({
        type: 'note.created',
        sourceApp: 'notes',
        sourceEventId: 'browser-note-1',
        title: '浏览器测试笔记',
        description: '刷新后仍应存在。',
        data: { content: '明天还书。' }
      });
      return {
        key: core.storageKey,
        count: core.repository.read().events.length,
        roleId: core.roleId
      };
    });
    assert.equal(first.roleId, 'role-a');
    assert.equal(first.count, 1);
    assert.match(first.key, /role\.role-a/);

    await pageA.reload({ waitUntil: 'domcontentloaded' });
    await pageA.waitForFunction(() => window.MaoInspectLife?.getDefault());
    const restored = await pageA.evaluate(() => {
      const core = window.MaoInspectLife.getDefault();
      const events = core.events.list();
      return {
        count: events.length,
        title: events[0]?.data?.title || events[0]?.data?.description || '',
        sourceEventId: events[0]?.sourceEventId || null
      };
    });
    assert.equal(restored.count, 1);
    assert.equal(restored.sourceEventId, 'browser-note-1');
    assert.match(restored.title, /浏览器测试笔记|刷新后仍应存在/);

    const failureProtection = await pageA.evaluate(async () => {
      const core = window.MaoInspectLife.getDefault();
      const before = core.repository.exportRaw();
      let threw = false;
      core.generation.requester = async () => {
        throw new Error('simulated-timeout');
      };
      try {
        await core.generation.generateAndCommit({ trigger: 'browser-failure-test' });
      } catch (error) {
        threw = true;
      }
      const after = core.repository.exportRaw();
      return { threw, unchanged: before === after, count: core.repository.read().events.length };
    });
    assert.equal(failureProtection.threw, true);
    assert.equal(failureProtection.unchanged, true);
    assert.equal(failureProtection.count, 1);

    const incremental = await pageA.evaluate(async()=>{
      const core=window.MaoInspectLife.getDefault();
      await core.events.record({type:'shopping.order_paid',sourceApp:'shopping',title:'书店付款',data:{orderId:'qa-one'}});
      let prompt='';
      core.generation.requester=async ({user})=>{
        prompt=user;
        return {summary:'在书店阅读',events:[{type:'life.activity',title:'开始阅读'}],
          statePatch:{current:{activity:'阅读'},social:{recent:'读书会'}}};
      };
      await core.generation.generateIncrementIfDue();
      return prompt;
    });
    for(const expected of ['喜欢书店的大学生','每周三闭店','记住窗边座位','书店付款'])
      assert.ok(incremental.includes(expected),expected);
    assert.doesNotMatch(incremental,/别人的世界书/);
    await pageA.reload({waitUntil:'domcontentloaded'});
    await pageA.waitForFunction(()=>window.MaoInspectLife?.getDefault());
    const restoredLife=await pageA.evaluate(async()=>{
      const core=window.MaoInspectLife.getDefault();
      const root=core.repository.read();
      return [root.state.current.activity,root.state.social.recent,
        (await core.context.build()).data.lifeMemories,
        (await core.generation.generateIncrementIfDue()).reason];
    });
    assert.deepEqual(restoredLife,['阅读','读书会',['在书店阅读'],'cooldown']);

    const chat=await context.newPage();
    await chat.route('**/*',route=>route.request().url().startsWith(origin+'/') ? route.fallback() : route.abort());
    await chat.goto(origin+'/chat/chat/chat-detail.html?id=role-a');
    await chat.waitForFunction(()=>window.MaoV21Chat && window.MaoLifeMemory);
    const probe=await chat.evaluate(async()=>{
      localStorage.setItem('api_settings',JSON.stringify({apiKey:'fixture-only'}));
      const result=[];
      const intercept=async({apiMessages})=>{
        const text=apiMessages[0].content;
        result.push(['安静的古籍修复学徒','每周三闭店','记住窗边座位','常借历史小说','在书店阅读','书店付款','别人的世界书']
          .filter(token=>text.includes(token)));
        return {ok:false,code:'PROBE_STOP'};
      };
      window.MAOMAOChatService={sendTurn:intercept,sendTurnStream:intercept};
      for(const id of ['role-a','role-b','role-a']){
        if(result.length===2)localStorage.setItem('system-terminal-role-depth-preview',
          JSON.stringify({version:1,depth:4,sources:['role']}));
        window.MaoV21Chat.open({id,type:'role'});
        const turn=await window.MaoV21Chat.generate();
        if(turn.code!=='PROBE_STOP')return turn.code;
      }
      localStorage.removeItem('api_settings');
      return result;
    });
    assert.deepEqual(probe,[['安静的古籍修复学徒','每周三闭店','记住窗边座位','常借历史小说','在书店阅读','书店付款'],[],[]]);
    await chat.close();

    const pageB = await openRole(context, 'role-b');
    const isolated = await pageB.evaluate(() => {
      const core = window.MaoInspectLife.getDefault();
      return {
        key: core.storageKey,
        count: core.repository.read().events.length
      };
    });
    assert.notEqual(isolated.key, first.key);
    assert.equal(isolated.count, 0);

    const overflow = await pageA.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    assert.ok(overflow.scrollWidth <= overflow.innerWidth + 1,
      `${width}px 查手机壳出现横向溢出：${JSON.stringify(overflow)}`);

    await pageA.close();
    await pageB.close();
    await context.close();
  }

  assert.deepEqual(errors, [], `浏览器出现未捕获异常：${errors.join('\n')}`);
  console.log('INSPECT_LIFE_CORE_BROWSER_OK 390/768 refresh/isolation/failure-protection');
} finally {
  if (browser) await browser.close().catch(() => {});
  server.kill('SIGTERM');
}
