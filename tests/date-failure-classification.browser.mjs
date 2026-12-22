/**
 * P0-02b 赴约真实生成 / 字数生效 / 持久化恢复 / 角色隔离（mock 服务商）。
 *
 * 复用 date 页真实路径：#dateInput + #dateSend -> requestReply ->
 * ContextAssembler -> PhoneStream -> 落库 chat_history_<id>（mode=date）。
 * 不使用真实密钥；激活方案与镜像故意不同，验证优先读取 api_active_profile。
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.DATE_P0_PORT || 8941);
const BASE = `http://127.0.0.1:${PORT}`;
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml'
};
const ACCOUNT = 'MAO-PROBEACCOUNT01';
const MOCK_HOST = 'https://date-active.example/v1';

const ROLE_X = {
  id: 'date_x', name: '林晚', persona: '林晚是水彩插画师，DATE_X_PERSONA_MARK。',
  memory: '她记得和你约在老地方的咖啡馆，DATE_X_MEMORY_MARK。'
};
const ROLE_Y = {
  id: 'date_y', name: '沈昼', persona: '沈昼是夜班医生，DATE_Y_PERSONA_MARK。',
  memory: '他记得一台没做完的手术，DATE_Y_MEMORY_MARK。'
};

function sse(text) {
  return String(text).match(/[\s\S]{1,8}/g)
    .map((p) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: p } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
}

function seedFor(roleId) {
  return {
    ai_custom_characters: JSON.stringify([ROLE_X, ROLE_Y]),
    // 镜像故意是另一套失效配置；激活方案必须胜出。
    api_settings: JSON.stringify({
      apiKey: 'mirror-should-not-win', baseUrl: 'https://mirror.invalid/v1', model: 'mirror-model'
    }),
    api_profiles_v1: JSON.stringify([{
      id: 'active-date', name: '赴约激活方案', provider: 'custom',
      baseUrl: MOCK_HOST, apiKey: 'active-date-key', model: 'date-active-model',
      temperature: 0.8, maxTokens: 2048
    }]),
    api_active_profile: 'active-date',
    myProfile: JSON.stringify({ nickname: '阿毛' }),
    ['chat_history_' + ROLE_X.id]: JSON.stringify([]),
    ['chat_history_' + ROLE_Y.id]: JSON.stringify([]),
    ['chat_memories_' + ROLE_X.id]: JSON.stringify([]),
    ['chat_memories_' + ROLE_Y.id]: JSON.stringify([])
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, BASE);
  if (url.pathname === '/api/accounts/me') {
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    return res.end(JSON.stringify({ ok: true, account: { id: ACCOUNT, role: 'super_admin' } }));
  }
  const filePath = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!filePath.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (filePath.endsWith('date.html')) {
    const html = fs.readFileSync(filePath, 'utf8')
      .replace('<head>', `<head><meta name="mao-account-id" content="${ACCOUNT}">`);
    res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' });
    return res.end(html);
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
});

async function openDate(browser, roleId) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const requests = [];
  let response;
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e && e.message || e)));
  await page.route('**/chat/completions', async (route) => {
    const req = route.request();
    let payload = {};
    try { payload = JSON.parse(req.postData() || '{}'); } catch (_) {}
    const system = JSON.stringify(payload.messages || []);
    requests.push({
      url: req.url(),
      authorization: req.headers()['authorization'] || '',
      model: payload.model,
      system
    });
    if (response) return route.fulfill(response);
    const who = system.includes('DATE_Y_') ? 'Y' : 'X';
    await route.fulfill({
      status: 200,
      headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/event-stream' },
      body: sse(who === 'Y' ? '沈昼低声应了一句。DATE_Y_REPLY' : '林晚抬起头。DATE_X_REPLY')
    });
  });
  await page.addInitScript((seed) => {
    // 每次文档（含 reload）都同步账号作用域；种子只在首次写入，避免刷新清空历史。
    window.__MAO_ACCOUNT_SCOPE__ = { ready: true, accountId: 'MAO-PROBEACCOUNT01', role: 'super_admin' };
    if (localStorage.getItem('__date_p0_seed_v1')) return;
    localStorage.setItem('__date_p0_seed_v1', '1');
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
  }, seedFor(roleId));
  await page.goto(`${BASE}/chat/date/date.html?id=${roleId}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#dateInput', { timeout: 20000 });
  await page.waitForTimeout(700);
  return { ctx, page, requests, errors, use: v => { response=v; } };
}


await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox','--no-proxy-server']});
try {
 const x=await openDate(browser,ROLE_X.id);
 const h={'Access-Control-Allow-Origin':'*','Content-Type':'text/event-stream'};
 const rows=[
  [200,'data: [DONE]\n\n',/API 已连接.*没有返回/],
  [200,'data: '+JSON.stringify({choices:[{delta:{content:'{"dateRounds":['},finish_reason:'length'}]})+'\n\ndata: [DONE]\n\n',/生成上限/],
  [200,'data: '+JSON.stringify({choices:[{delta:{content:'{"dateRounds":['}}]})+'\n\n',/回复中途停止/],
  [200,sse('{"dateRounds":[]}'),/剧情格式不完整/],
  [401,JSON.stringify({error:{message:'private debug text'}}),/未通过验证/],
  [429,JSON.stringify({error:{code:'insufficient_quota'}}),/报告额度不足/],
  [429,JSON.stringify({error:{code:'rate_limit_exceeded'}}),/请求过于频繁/],
  [503,'bad gateway',/服务商暂时出错/],
 ];
 for (const [i,[status,body,expected]] of rows.entries()){
   x.use({status,headers:h,body});
   await x.page.locator('#dateInput').fill('尝试续写。'+i);
   await x.page.locator('#dateSend').click();
   await x.page.getByText(expected).last().waitFor();
   const hist=await x.page.evaluate(id=>JSON.parse(localStorage.getItem('chat_history_'+id)),ROLE_X.id);
   assert.equal(hist.filter(m=>m.role==='assistant').length,0,'do not save empty/partial/malformed as an assistant turn');
   assert.equal(hist.filter(m=>m.role==='user').length,i+1);
 }
 x.use({status:200,headers:h,body:sse('终于写成这一幕。')});
 await x.page.locator('#dateInput').fill('最后重试。');
 await x.page.locator('#dateSend').click();
 await x.page.getByText('终于写成这一幕。',{exact:true}).waitFor();
 assert.equal(await x.page.getByText(/private debug text|网络断开了/).count(),0);
 console.log('PASS date actual composer: empty/length/premature/format/401/429 quota/429 rate/503 and successful retry');
} finally {await browser.close();server.close();}
