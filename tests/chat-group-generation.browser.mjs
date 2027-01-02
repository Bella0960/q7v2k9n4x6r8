/**
 * P0-02a 群聊真实生成浏览器回归（mock 服务商，不依赖真实 API Key）。
 *
 * 覆盖：
 *   - 群聊读取当前激活 API 方案，请求带 Bearer/model/stream；
 *   - 每个发言成员只注入自身人设，回复落库带正确 name/memberId（署名/身份不串）；
 *   - 开启自动接话后，一次用户发言含首次回应最多 3 个角色回合，达到即停；
 *   - 手动“继续生成”只追加一段，不无限连锁；
 *   - 服务商错误时用户消息持久化失败标记，恢复后 RETRY 不新增用户消息；
 *   - 刷新后群消息、署名与顺序恢复。
 *
 * 只使用公开 UI、localStorage 与网络拦截。
 * 运行：CHROMIUM_PATH=/path/to/chrome node tests/chat-group-generation.browser.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit } from 'playwright';
const apple=process.env.ENGINE==='webkit';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = {
  '.html': 'text/html;charset=utf-8',
  '.js': 'text/javascript;charset=utf-8',
  '.mjs': 'text/javascript;charset=utf-8',
  '.css': 'text/css;charset=utf-8',
  '.json': 'application/json;charset=utf-8',
  '.svg': 'image/svg+xml'
};
const ACCOUNT = { id: 'MAO-FOUNDER000001', role: 'super_admin', status: 'active' };
const MOCK_BASE = 'https://mock-maomao.test/v1';
const MODEL = 'p0-group-model';
const GROUP_ID = 'g_p0_group';
const USER_TEXT_1 = '群里有人吗';
const USER_TEXT_FAIL = '第二条会失败';

function sseFor(text) {
  return String(text).match(/[\s\S]{1,6}/g)
    .map((piece) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
}

function startServer() {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
    if (urlPath === '/api/accounts/me') {
      res.writeHead(200, { 'Content-Type': MIME['.json'] });
      return res.end(JSON.stringify({ ok: true, account: ACCOUNT }));
    }
    const filePath = path.join(ROOT, urlPath);
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403);
      return res.end('forbidden');
    }
    fs.stat(filePath, (err, stat) => {
      if (err || !stat.isFile()) {
        res.writeHead(404);
        return res.end('not found');
      }
      if (MIME[path.extname(filePath).toLowerCase()]?.startsWith('text/html')) {
        const inject = `<meta name="mao-account-id" content="${ACCOUNT.id}">` +
          `<meta name="mao-account-role" content="${ACCOUNT.role}">` +
          '<script src="/shared/js/mao-account-scope.js"></script>';
        return res.end(fs.readFileSync(filePath, 'utf8').replace(/<head[^>]*>/i, (head) => head + inject));
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(filePath).pipe(res);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function sendText(page, text) {
  await page.fill('#messageInput', text);
  await page.evaluate(() => {
    const input = document.querySelector('#messageInput');
    const form = input && input.closest('form');
    if (form && typeof form.requestSubmit === 'function') form.requestSubmit();
  });
}

// 按 turnId 聚合助手回合（自然拆泡会让一次生成产生多条消息）。
async function assistantTurns(page) {
  return page.evaluate((gid) => {
    const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
    const turns = [];
    for (const message of history) {
      if (!message || message.role !== 'assistant') continue;
      const key = String(message.turnId || message.mid);
      let turn = turns.find((item) => item.key === key);
      if (!turn) {
        turn = { key, memberId: message.memberId != null ? String(message.memberId) : '', name: message.name || '', text: '', time: message.time || 0 };
        turns.push(turn);
      }
      turn.text += String(message.text || '');
    }
    return turns;
  }, GROUP_ID);
}

async function waitTurnCount(page, count, timeout = 25000) {
  await page.waitForFunction(({ gid, count }) => {
    const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
    const ids = new Set(history.filter((m) => m && m.role === 'assistant').map((m) => m.turnId || m.mid));
    return ids.size >= count;
  }, { gid: GROUP_ID, count }, { timeout });
  return assistantTurns(page);
}

async function main() {
  const server = await startServer();
  const origin = 'http://127.0.0.1:' + server.address().port;
  const requests = [];
  const pageErrors = [];
  let forceNaturalStop = false;
  let mockStatus = 200;
  let callIndex = 0;
  let releaseStale;
  const staleResponse = new Promise(resolve=>{releaseStale=resolve});

  let browser;
  try {
    browser = apple ? await webkit.launch() : await chromium.launch({
      headless: true,
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      args: ['--no-sandbox', '--no-proxy-server']
    });
  } catch (err) {
    console.error('NOT RUN: Playwright/Chromium 不可用 ->', err && err.message);
    await server.close();
    process.exit(1);
  }

  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block'
  });

  await context.route(MOCK_BASE + '/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': '*',
          'Access-Control-Allow-Methods': 'POST, OPTIONS'
        }
      });
    }
    let payload = {};
    try {
      payload = JSON.parse(req.postData() || '{}');
    } catch (_) {}
    callIndex += 1;
    const blob = JSON.stringify(payload.messages || []);
    const speakerMatch = blob.match(/本轮由你（([^）]+)）/);
    const depthMatch = blob.match(/\[自主接话回合\s*(\d+)\]/);
    const speaker = speakerMatch ? speakerMatch[1] : '';
    requests.push({
      index: callIndex,
      url: req.url(),
      authorization: req.headers()['authorization'] || '',
      model: payload.model,
      stream: payload.stream,
      speaker,
      depth: depthMatch ? Number(depthMatch[1]) : 0,
      hasAlpha: blob.includes('ALPHA_PERSONA_MARK'),
      hasBeta: blob.includes('BETA_PERSONA_MARK'),
      seesGroupSticker: blob.includes('[表情包]'),
      hasPrivateA: blob.includes('ALPHA_STICKER_LABEL'),
      lastUser: (payload.messages || []).filter((m) => m.role === 'user').pop()?.content || ''
    });

    if (mockStatus !== 200) {
      return route.fulfill({
        status: mockStatus,
        headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: { message: 'mock group provider failure' } })
      });
    }
    if (requests.at(-1)?.lastUser.includes('撤销试验')) await staleResponse;
    if(process.env.GROUP_CALL_ONLY==='1'&&requests.at(-1)?.lastUser==='群通话文字验收')await new Promise(resolve=>setTimeout(resolve,900));
    if(forceNaturalStop&&depthMatch)return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'},body:sseFor('[群聊结束]')});
    const tag = speaker.includes('甲') ? '甲' : speaker.includes('乙') ? '乙' : '群';
    const voice = speaker==='阿甲' || requests.at(-1).lastUser.includes('语音验收');
    const voiceLine = voice ? '\n'+JSON.stringify({type:'voice',duration:8,transcript:'我先说一句。'}) : '';
    return route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: sseFor(`${tag}第${callIndex}轮：我在。\n[[MAOMAO_STICKER:1]]${voiceLine}`)
    });
  });

  await context.addInitScript((seed) => {
    if (localStorage.getItem('__p0_group_seed_v1')) return;
    localStorage.setItem('__p0_group_seed_v1', '1');
    localStorage.setItem('ai_custom_characters', JSON.stringify(seed.roles));
    localStorage.setItem('phone_groups', JSON.stringify([seed.group]));
    localStorage.setItem('api_profiles_v1', JSON.stringify([seed.profile]));
    localStorage.setItem('api_active_profile', seed.profile.id);
    localStorage.setItem('api_settings', JSON.stringify(seed.profile));
    localStorage.setItem('chat_history_' + seed.group.id, '[]');
    localStorage.setItem('sticker_libraries', JSON.stringify([{id:'only-a',stickers:[{id:'first',desc:'ALPHA_STICKER_LABEL',img:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='}]}]));
    localStorage.setItem('chat_sticker_pack_roles_v1_only-a', JSON.stringify(['cA']));

  }, {
    roles: [
      { id: 'cA', name: '阿甲', avatar: '', persona: '你是阿甲，活泼直接。ALPHA_PERSONA_MARK', createdAt: 1 },
      { id: 'cB', name: '阿乙', avatar: '', persona: '你是阿乙，冷静简短。BETA_PERSONA_MARK', createdAt: 1 }
    ],
    group: {
      id: GROUP_ID,
      name: 'P0测试群',
      groupName: 'P0测试群',
      type: 'group',
      avatar: 'data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2220%22%20height=%2220%22%3E%3Ccircle%20cx=%2210%22%20cy=%2210%22%20r=%228%22%20fill=%22gray%22/%3E%3C/svg%3E',
      members: [
        { id: 'cA', name: '阿甲', type: 'character' },
        { id: 'cB', name: '阿乙', type: 'character' }
      ],
      settings: {
        autoTalkEnabled: true,
        // 旧字段：首次回应后追加 2 轮 -> 含首次共 3 个角色回合（硬上限）。
        autoTalkRounds: 2,
        autoTalkDelayMs: 0
      }
    },
    profile: {
      id: 'gp1',
      name: '群聊方案',
      provider: 'custom',
      baseUrl: MOCK_BASE,
      apiKey: 'synthetic-group-key',
      model: MODEL,
      temperature: 0.7,
      maxTokens: 2048
    }
  });

  const page = await context.newPage();
  page.on('pageerror', (err) => pageErrors.push(err && err.message));
  const consoleErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });

  let step = 'init';
  try {
    step = 'goto';
    await page.goto(
      origin + '/chat/v21/r21.html?id=' + GROUP_ID + '&type=group&name=' + encodeURIComponent('P0测试群'),
      { waitUntil: 'domcontentloaded' }
    );
    await page.waitForSelector('#messageInput', { timeout: 15000 });
    await page.waitForFunction(() => typeof window.sendMsg === 'function', null, { timeout: 15000 });

    if(process.env.GROUP_CALL_ONLY==='1'){
      step='actual-group-call';
      async function tap(selector){
        const h=await page.waitForFunction(s=>{
          const el=document.querySelector(s);
          if(!el||el.disabled)return null;
          const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
          const h=document.elementFromPoint(x,y);
          return r.width>0&&r.height>0&&(h===el||el.contains(h))?{x,y}:null;
        },selector,{timeout:15000});
        const p=await h.jsonValue();
        await page.touchscreen.tap(p.x,p.y);
      }
      await tap('#plusBtn');
      const groupButton=page.locator('#matrixExtra [data-extra="13"]');
      await groupButton.waitFor({state:'attached'});
      if(!await groupButton.isVisible())await tap('#matrixExtra .folder:nth-child(2) > .folder-head');
      await groupButton.scrollIntoViewIfNeeded();
      await tap('#matrixExtra [data-extra="13"]');
      await page.locator('.maomao-call-layer.is-group.is-connected').waitFor();
      const avatar=await page.locator('[data-group-header-avatar] img').getAttribute('src');
      assert.equal(avatar, await page.evaluate(()=>JSON.parse(localStorage.getItem('phone_groups'))[0].avatar));
      await page.locator('[data-call-input]').fill('群通话文字验收');
      await tap('[data-call-send]');
      await page.locator('.maomao-call-group-tile.is-speaking .maomao-call-group-role').filter({hasText:'发言中'}).waitFor();
      const speakingRole=await page.locator('.maomao-call-group-tile.is-speaking').getAttribute('data-participant-id');assert.ok(['cA','cB'].includes(speakingRole));
      await page.waitForFunction(()=>{
        const names=[...document.querySelectorAll('.maomao-call-message:not(.is-mine) .maomao-call-message-meta')].map(x=>x.textContent);
        return names.includes('阿甲')&&names.includes('阿乙');
      },null,{timeout:30000});
      assert.equal(await page.locator('.maomao-call-message.is-mine .maomao-call-message-meta').count(),0);
      assert.equal(await page.locator('.maomao-call-message.is-mine .maomao-call-message-bubble').textContent(),'群通话文字验收');
      await page.locator('.maomao-call-group-tile.is-speaking').waitFor({state:'detached'});
      assert.equal(await page.locator('.maomao-call-group-header-name').textContent(),'P0测试群');
      assert.equal(await page.locator('.maomao-call-message:not(.is-mine) .maomao-call-message-avatar').count(),3);
      await tap('.maomao-call-layer [data-call-action="switch-mode"]');
      await tap('.maomao-call-layer [data-call-action="minimize"]');
      const marker=await page.evaluate(()=>window.MaoGroupCallResume.read());
      assert.equal(marker.mode,'video');assert.equal(marker.cid,GROUP_ID);
      await page.goto(origin+'/chat/v21/home.html',{waitUntil:'domcontentloaded'});
      await page.waitForFunction(gid=>window.__MAO_V21_CONVERSATIONS__?.[0]?.[5]===gid&&window.__MAO_V21_CONVERSATIONS__[0][2]==='通话中 · 点开返回',GROUP_ID);
      await page.goto(origin+'/chat/v21/r21.html?id='+GROUP_ID+'&type=group',{waitUntil:'domcontentloaded'});
      await page.locator('.maomao-call-layer.is-group.is-video.is-connected').waitFor();
      assert.equal(await page.locator('.maomao-call-message.is-mine .maomao-call-message-bubble').textContent(),'群通话文字验收');
      await tap('.maomao-call-layer [data-call-action="end"]');
      await page.locator('.maomao-call-layer').waitFor({state:'detached'});
      await page.waitForFunction(gid=>JSON.parse(localStorage.getItem('chat_history_'+gid)||'[]').filter(m=>m.type==='call'&&m.call?.group).length===1,GROUP_ID);
      const record=await page.evaluate(gid=>JSON.parse(localStorage.getItem('chat_history_'+gid)||'[]').find(m=>m.type==='call'&&m.call?.group),GROUP_ID);
      assert.ok(record.callId===record.mid&&record.call.participantCount===3);
      assert.equal(record.callId,marker.mid);
      await tap('#plusBtn');
      await tap('#matrixGrid button[onclick="matrixAction(6)"]');
      await page.locator('.maomao-call-layer.is-group').waitFor();
      await page.evaluate(()=>window.MaoV21Chat.open({type:'role',id:'cA'}));
      await page.locator('.maomao-call-layer').waitFor({state:'detached'});
      assert.equal(await page.evaluate(gid=>JSON.parse(localStorage.getItem('chat_history_'+gid)||'[]').filter(m=>m.type==='call'&&m.call?.group).length,GROUP_ID),1);
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('chat_history_cA')||'[]').filter(m=>m.type==='call').length),0);

      for(const count of [4,5,6,7]){
        await page.evaluate(({count,gid})=>{const roles=JSON.parse(localStorage.getItem('ai_custom_characters'));const group=JSON.parse(localStorage.getItem('phone_groups'))[0];while(roles.length<count-1){const id='cgrid_'+roles.length;roles.push({id,name:id,avatar:group.avatar,persona:'布局测试'});}group.members=roles.slice(0,count-1).map(r=>({id:r.id,name:r.name,type:'character'}));localStorage.setItem('ai_custom_characters',JSON.stringify(roles));localStorage.setItem('phone_groups',JSON.stringify([group]));},{count,gid:GROUP_ID});
        await page.goto(origin+'/chat/v21/r21.html?id='+GROUP_ID+'&type=group',{waitUntil:'domcontentloaded'});
        await page.waitForFunction(gid=>window.MaoV21Chat?.current()?.id===gid,GROUP_ID);
        await tap('#plusBtn');await tap('#matrixGrid button[onclick="matrixAction(6)"]');
        await page.locator('.maomao-call-layer.is-group.is-connected').waitFor();
        await tap('.maomao-call-layer [data-call-action="switch-mode"]');
        const geometry=await page.locator('[data-group-grid]').evaluate(grid=>{const b=grid.getBoundingClientRect();const rects=[...grid.children].map(tile=>{const r=tile.getBoundingClientRect(),a=tile.querySelector('.maomao-call-group-avatar').getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height,cover:Math.abs(a.width-r.width)<3&&Math.abs(a.height-r.height)<3,status:tile.querySelector('.maomao-call-group-role').textContent};});const rows=Object.values(Object.groupBy?Object.groupBy(rects,r=>r.y):rects.reduce((o,r)=>((o[r.y]??=[]).push(r),o),{}));return {rects,rows:rows.map(row=>Math.abs(Math.max(...row.map(r=>r.x+r.w))-b.right)<2&&Math.abs(Math.min(...row.map(r=>r.x))-b.left)<2),scroll:grid.scrollHeight-grid.clientHeight};});
        assert.equal(geometry.rects.length,count);assert.ok(geometry.rows.every(Boolean)&&geometry.scroll<=2,JSON.stringify(geometry));assert.ok(geometry.rects.every(r=>r.cover&&['在线','已加入'].includes(r.status)));
        await tap('.maomao-call-layer [data-call-action="end"]');await page.locator('.maomao-call-layer').waitFor({state:'detached'});
      }
      await page.goto(origin+'/chat/v21/r21.html?id=cA&type=role&name='+encodeURIComponent('阿甲'),{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.MaoV21Chat?.current()?.id==='cA');
      await page.evaluate(()=>window.v21StartCall('voice'));
      await page.waitForURL('**/chat/call/voice-call.html?**');
      console.log('PASS formal group call real owner avatar, two role labels, unlabelled local message, one receipt; private call unchanged',apple?'WebKit':'Chromium');
      return;
    }

    // 1) 用户首发 -> 首次回应 + 2 次自动接话，共 3 个角色回合。
    step = 'auto-chain-three';
    await sendText(page, USER_TEXT_1);
    let turns = await waitTurnCount(page, 3, 25000);

    // 给可能的“第 4 轮”一点时间，确认硬上限真的停止。
    await page.waitForTimeout(900);
    const completionRequests = requests.filter((r) => r.url.includes('/chat/completions'));
    assert.equal(completionRequests.length, 3, '一次用户发言最多触发 3 次模型生成（含首次回应）');

    assert.equal(turns.length, 3, '应落库 3 个助手回合');
    const groupStickers=await page.evaluate(gid=>JSON.parse(localStorage.getItem('chat_history_'+gid)||'[]').filter(m=>m.role==='assistant'&&m.type==='sticker'), GROUP_ID);
    assert.equal(groupStickers.length, turns.filter(turn=>turn.memberId==='cA').length);
    assert.ok(groupStickers.every(st=>st.memberId==='cA'&&st.stickerLibraryId==='only-a'&&st.stickerId==='first'));
    const voices=await page.evaluate(gid=>JSON.parse(localStorage.getItem('chat_history_'+gid)||'[]').filter(m=>m.role==='assistant'&&m.type==='voice'), GROUP_ID);
    assert.equal(voices.length, turns.filter(turn=>turn.memberId==='cA').length);
    assert.ok(voices.every(st=>st.memberId==='cA'&&st.name==='阿甲'&&st.duration===8&&st.transcript==='我先说一句。'));
    for (const [i,req] of completionRequests.entries()) {
      if (req.speaker==='阿乙' && completionRequests.slice(0,i).some(r=>r.speaker==='阿甲')) {
        assert.ok(req.seesGroupSticker,'乙仍可见甲发送过表情的事件');
      }
    }
    assert.ok(completionRequests.every(req=>req.hasPrivateA === (req.speaker==='阿甲')));
    assert.ok(turns.every(turn=>!turn.text.includes('MAOMAO_STICKER')));

    for (const turn of turns) {
      assert.ok(['cA', 'cB'].includes(turn.memberId), '每个群回复必须带正确 memberId，实际: ' + turn.memberId);
      assert.ok(turn.name === '阿甲' || turn.name === '阿乙', '每个群回复必须带正确署名 name，实际: ' + turn.name);
      const expectedTag = turn.memberId === 'cA' ? '甲' : '乙';
      assert.ok(turn.text.includes(expectedTag), '回复文本身份应与署名一致，避免串角色: ' + turn.text);
    }
    // followup 选角应避开上一位，两成员轮流。
    assert.notEqual(turns[0].memberId, turns[1].memberId, '第 2 回合应换一位成员');
    assert.notEqual(turns[1].memberId, turns[2].memberId, '第 3 回合应换一位成员');
    // 落库顺序与时间单调。
    for (let i = 1; i < turns.length; i++) {
      assert.ok(turns[i].time >= turns[i - 1].time, '群消息应按生成顺序落库');
    }

    // 请求确实使用激活方案，且每个发言者只带自己的人设标记。
    for (const req of completionRequests) {
      assert.match(req.authorization, /^Bearer synthetic-group-key$/, '群请求应使用激活方案密钥');
      assert.equal(req.model, MODEL, '群请求应使用激活方案模型');
      assert.equal(req.stream, true, '群聊默认流式');
      assert.ok(req.speaker === '阿甲' || req.speaker === '阿乙', '请求 system 应标明当前发言者');
      if (req.speaker === '阿甲') {
        assert.equal(req.hasAlpha, true, '阿甲回合应注入阿甲人设');
        assert.equal(req.hasBeta, false, '阿甲回合不应注入阿乙专属人设，避免串用');
      } else {
        assert.equal(req.hasBeta, true, '阿乙回合应注入阿乙人设');
        assert.equal(req.hasAlpha, false, '阿乙回合不应注入阿甲专属人设，避免串用');
      }
    }
    assert.equal(completionRequests[1].depth, 1, '第 2 次生成为自动接话回合 1');
    assert.equal(completionRequests[2].depth, 2, '第 3 次生成为自动接话回合 2');

    // 2) 手动继续：只追加一个回合，不再次自动连锁。
    step = 'manual-continue';
    const hasContinue = await page.evaluate(() => typeof window.manualGroupContinue);
    assert.equal(hasContinue, 'function', '应暴露手动继续入口');
    await page.evaluate(() => window.manualGroupContinue());
    turns = await waitTurnCount(page, 4, 20000);
    await page.waitForTimeout(900);
    assert.equal(requests.filter((r) => r.url.includes('/chat/completions')).length, 4,
      '手动继续应只产生一次生成，不自动连锁');
    assert.ok(['cA', 'cB'].includes(turns[3].memberId), '手动继续回复也应有群署名');

    // 3) 服务商错误：用户消息失败持久化；恢复后 RETRY 不新增用户消息。
    step = 'group-failure-retry';
    mockStatus = 503;
    const failedResponse = page
      .waitForResponse((r) => r.url().includes('/chat/completions') && r.status() >= 400, { timeout: 20000 })
      .catch(() => null);
    await sendText(page, USER_TEXT_FAIL);
    const response = await failedResponse;
    assert.ok(response && response.status() >= 400, '应收到模拟错误响应');

    await page.waitForFunction(({ gid, text }) => {
      const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      const user = [...history].reverse().find((m) => m.role === 'user' && String(m.text || '').includes(text));
      return user && user.sendFailed === true && !!user.sendFailedReason;
    }, { gid: GROUP_ID, text: USER_TEXT_FAIL }, { timeout: 20000 });

    const failedMid = await page.evaluate(({ gid, text }) => {
      const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      const user = [...history].reverse().find((m) => m.role === 'user' && String(m.text || '').includes(text));
      return user ? String(user.mid) : null;
    }, { gid: GROUP_ID, text: USER_TEXT_FAIL });
    assert.ok(failedMid, '应定位群失败消息 mid');

    mockStatus = 200;
    const retryButton = page.locator('#overlay .actions button:has-text("RETRY")').first();
    await retryButton.waitFor({ state: 'visible', timeout: 8000 });
    await retryButton.click();

    await page.waitForFunction(({ gid, mid }) => {
      const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      const target = history.find((m) => String(m.mid) === String(mid));
      const turnIds = new Set(history.filter((m) => m.role === 'assistant').map((m) => m.turnId));
      const duplicateUsers = history.filter(
        (m) => m.role === 'user' && String(m.text || '').includes('第二条会失败')
      ).length;
      return target && target.sendFailed !== true && turnIds.size >= 5 && duplicateUsers === 1;
    }, { gid: GROUP_ID, mid: failedMid }, { timeout: 25000 });

    // 4) 刷新恢复：署名、回合数、顺序与失败重试结果都还在。
    step = 'reload-restore';
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#messageInput', { timeout: 15000 });
    await page.waitForFunction((gid) => {
      const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      return new Set(history.filter((m) => m.role === 'assistant').map((m) => m.turnId)).size >= 5;
    }, GROUP_ID, { timeout: 15000 });
    const restored = await assistantTurns(page);
    assert.equal(restored.length, 5, '刷新后应恢复 5 个助手回合');
    for (const turn of restored) {
      assert.ok(['cA', 'cB'].includes(turn.memberId), '刷新后署名 memberId 不应丢失');
    }


    // 5) The R21 real entry honors the explicit OFF setting for ordinary text;
    // multiple explicit @ targets still each get their requested response.
    step = 'auto-off-and-explicit-names';
    await page.evaluate(gid=>{const groups=JSON.parse(localStorage.getItem('phone_groups'));const group=groups.find(g=>g.id===gid);group.settings.autoTalkEnabled=false;group.settings.autoTalkTotalRounds=3;localStorage.setItem('phone_groups',JSON.stringify(groups));},GROUP_ID);
    let before = requests.length;
    await sendText(page,'只是普通问候');await waitTurnCount(page,6,20000);await page.waitForTimeout(900);
    assert.equal(requests.length-before,1,'auto-talk off must not spend another autonomous request');
    before = requests.length;
    await sendText(page,'@阿甲 @阿乙 都说说你们自己的看法');await waitTurnCount(page,8,20000);await page.waitForTimeout(900);
    assert.equal(requests.length-before,2,'explicit two-name question gets two intentional replies only');
    assert.deepEqual(requests.slice(before).map(r=>r.speaker),['阿甲','阿乙']);
    assert.deepEqual((await assistantTurns(page)).slice(-2).map(m=>m.memberId),['cA','cB']);
    step='natural-stop';
    await page.evaluate(gid=>{const groups=JSON.parse(localStorage.getItem('phone_groups'));groups.find(g=>g.id===gid).settings.autoTalkEnabled=true;localStorage.setItem('phone_groups',JSON.stringify(groups));},GROUP_ID);
    forceNaturalStop=true;before=requests.length;await sendText(page,'话题已经自然结束');await waitTurnCount(page,9,20000);await page.waitForTimeout(900);
    assert.equal(requests.length-before,2,'natural stop makes no further request');assert.equal((await assistantTurns(page)).length,9,'hidden stop marker is not a bubble');forceNaturalStop=false;

    step = 'single-role-sticker';
    const openRole = async id=>{
      const name=id==='cA'?'阿甲':'阿乙';
      await page.goto(origin+'/chat/v21/r21.html?type=role&chat='+id+'&name='+encodeURIComponent(name));
      await page.locator('#p-chat.active #messageInput').waitFor();
    };
    const readChat=(id)=>page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)||'[]'),id);
    const waitAfter=(id,count)=>page.waitForFunction(({id,count})=>
      JSON.parse(localStorage.getItem('chat_history_'+id)||'[]').filter(m=>m.role==='assistant'&&(!m.type||m.type==='text')).length>=count,{id,count});
    await openRole('cA');
    await sendText(page,'给我一个笑脸，语音验收');
    await waitAfter('cA',1);
    let single=await readChat('cA');
    assert.equal(single.filter(m=>m.role==='assistant'&&m.type==='voice'&&m.duration===8&&m.transcript==='我先说一句。').length,1);
    const transcript=page.locator('#chatStream .r11-voice-transcript').last();
    assert.equal(await transcript.isVisible(),false);
    await page.locator('#chatStream button:has(+ .r11-voice-transcript)').last().tap();
    await transcript.waitFor({state:'visible'});
    assert.match(await transcript.innerText(),/我先说一句。/);
    assert.equal(single.filter(m=>m.role==='assistant'&&m.type==='sticker'&&m.stickerLibraryId==='only-a').length,1);
    assert.equal(requests.at(-1).hasPrivateA,true);
    await page.reload();
    await page.locator('#p-chat.active #messageInput').waitFor();
    assert.equal((await readChat('cA')).filter(m=>m.type==='sticker').length,1);

    step = 'single-stale-roles';
    await sendText(page,'撤销试验');
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('chat_history_cA')||'[]').some(m=>m.text==='撤销试验'));
    for(let i=0;i<80&&!requests.at(-1)?.lastUser.includes('撤销试验');i++)await new Promise(r=>setTimeout(r,50));
    assert.equal(requests.at(-1).hasPrivateA,true);
    assert.match(requests.at(-1).lastUser,/撤销试验/);
    await page.evaluate(()=>window.RoleStickerLibrary.assignPack('only-a',[]));
    releaseStale();
    await waitAfter('cA',2);
    assert.equal((await readChat('cA')).filter(m=>m.type==='sticker').length,1,'withdrawn in-flight sticker must not send');

    await openRole('cB');
    await sendText(page,'不要串用');
    await waitAfter('cB',1);
    assert.equal(requests.at(-1).hasPrivateA,false);
    assert.ok(!(await readChat('cB')).some(m=>m.type==='sticker'||String(m.text).includes('MAOMAO_STICKER')));
    assert.deepEqual(pageErrors, [], '群聊链路不应产生未捕获页面错误');

    console.log('P0_GROUP_GENERATION_BROWSER_PASS', JSON.stringify({
      model: MODEL,
      autoTurns: 3,
      manualTurn: true,
      failureRetryRecovered: true,
      restoredAfterReload: true,
      roleScopedSticker:true,
      staleAssignmentRejected:true,
      engine:apple?'WebKit':'Chromium',
      speakers: turns.map((t) => t.memberId)
    }));
  } catch (err) {
    const shot = path.join(os.tmpdir(), 'p0-group-generation-failure.png');
    await page.screenshot({ path: shot }).catch(() => {});
    const storage = await page.evaluate((gid) => {
      const history = JSON.parse(localStorage.getItem('chat_history_' + gid) || '[]');
      return {
        url: location.href,
        bodyTail: (document.body.innerText || '').replace(/\s+/g, ' ').slice(-300),
        assistantTurns: history.filter((m) => m.role === 'assistant').length,
        lastMessages: history.slice(-6).map((m) => ({ role: m.role, name: m.name, memberId: m.memberId, text: String(m.text || '').slice(0, 40), failed: m.sendFailed }))
      };
    }, GROUP_ID).catch(() => null);
    console.error('P0_GROUP_GENERATION_BROWSER_FAIL at step:', step);
    console.error(err && err.message);
    console.error('screenshot:', shot);
    console.error('storage:', JSON.stringify(storage, null, 2));
    console.error('requests:', JSON.stringify(requests, null, 2));
    console.error('pageErrors:', JSON.stringify(pageErrors, null, 2));
    console.error('consoleErrors:', JSON.stringify(consoleErrors.slice(-12), null, 2));
    process.exitCode = 1;
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

main();
