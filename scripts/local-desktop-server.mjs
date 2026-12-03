/**
 * local-desktop-server.mjs —— R61 桌面真实点击验收的本地模拟服务器。
 *
 * 目的：在没有 Cloudflare Worker 的本地环境里，完整复刻 Worker 的账号注入契约，
 * 让桌面浏览器（Chrome/Edge）中真实点击 AI 按钮时走与线上一致的
 * PhoneAPI/PhoneStream 链路，并把每一次模型请求完整留痕。
 *
 * 与 Worker 的对应关系：
 *   - HTML 注入 <meta mao-account-id/role> + mao-account-scope.js（同 Worker injectAccountScope）
 *   - /api/accounts/me 返回合成账号（同身份权威）
 *   - /v1/chat/completions 为本地 mock 模型出口：SSE / JSON 双模式，逐请求写日志
 *
 * 仅监听 127.0.0.1；仅服务本地源码树；不访问任何真实模型或真实账号。
 * 用法：node scripts/local-desktop-server.mjs [port]
 * 日志：%TEMP%/mao-desktop-model-log.jsonl（每行一个 JSON：时间、路径、请求体）
 */
import http from 'node:http';
import {createReadStream, existsSync, readFileSync, statSync, appendFileSync} from 'node:fs';
import {extname, join, normalize, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || 8931);
const ACCOUNT = process.env.MAO_DESKTOP_ACCOUNT || 'MAO-DESKTOP000001';
const ROLE = process.env.MAO_DESKTOP_ROLE || 'user';
const LOG = join(tmpdir(), 'mao-desktop-model-log.jsonl');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4', '.avif': 'image/avif', '.ttf': 'font/ttf', '.otf': 'font/otf'
};

function accountTags(account, role) {
  return '<meta name="mao-account-id" content="' + account + '">' +
    '<meta name="mao-account-role" content="' + role + '">' +
    '<script src="/shared/js/mao-account-scope.js?v=4" data-mao-account-scope></script>';
}

/* 桌面验收合成数据种子：仅当 URL 带 mao_fixture=1 时注入。
   键契约：本 seed 在 mao-account-scope.js 之后执行，此时 window.localStorage 已是该账号
   的命名空间代理，因此这里必须写「逻辑键」（不带前缀），由代理负责映射到带前缀的物理键。
   若在 seed 里手写前缀，会被代理二次加前缀导致页面读不到（2026-12-03 桌面验收实测）。 */
function fixtureSeed(account, origin) {
  const base = origin + '/v1';
  const characters = [{id: 'a', name: '桌面合成角色A', persona: '桌面验收人设A，性格温和，喜欢咖啡与散步'},
    {id: 'b', name: '桌面合成角色B', persona: '桌面验收人设B，性格安静，擅长下厨'}];
  const books = [{id: 'wb1', title: '桌面合成世界书', content: '桌面验收合成设定：小城咖啡店的日常', scope: 'local', enabled: true},
    {id: 'wb2', title: '全局书', content: '全局合成背景', scope: 'global', enabled: true}];
  const api = {model: 'desktop-fixture', apiKey: 'desktop-fixture-key', baseUrl: base, imageModel: 'desktop-fixture'};
  return '<script data-mao-desktop-fixture>(function(){' +
    'function seed(k,v){try{localStorage.setItem(k,v);}catch(e){}}' +
    'seed(\'ai_custom_characters\',' + JSON.stringify(JSON.stringify(characters)) + ');' +
    'seed(\'phone_current_contact\',\'a\');' +
    'seed(\'phone_worldbooks\',' + JSON.stringify(JSON.stringify(books)) + ');' +
    'seed(\'chat_worldbooks_a\',\'["wb1"]\');' +
    'seed(\'chat_worldbooks_g1\',\'["wb1"]\');' +
    'seed(\'chat_memories_a\',\'[]\');' +
    'seed(\'chat_memories_b\',\'[]\');' +
    'seed(\'api_settings\',' + JSON.stringify(JSON.stringify(api)) + ');' +
    '})();</script>';
}

function injectHead(html, tags) {
  return html.replace(/<head\b[^>]*>/i, match => match + tags);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1:' + port);
  const origin = 'http://127.0.0.1:' + port;

  if (url.pathname === '/api/accounts/me') {
    res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
    res.end(JSON.stringify({ok: true, account: {id: ACCOUNT, role: ROLE, status: 'active'}}));
    return;
  }
  if (url.pathname === '/pwa-release.json') {
    res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
    res.end(JSON.stringify({release: 'local-desktop'}));
    return;
  }
  if (/\/chat\/completions$/.test(url.pathname) && req.method === 'POST') {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch {}
      appendFileSync(LOG, JSON.stringify({time: new Date().toISOString(),
        path: url.pathname, body}) + '\n');
      // 页面用 completeJSON 时（system/user 里带 JSON 契约关键字），返回一个字段超集的
      // 合法 JSON：页面只挑自己需要的字段，多余字段被忽略。文本请求返回纯文本。
      const promptText = (body.messages || [])
        .map(m => (m && typeof m.content === 'string') ? m.content : JSON.stringify(m && m.content || ''))
        .join('\n');
      const wantsJSON = /JSON/i.test(promptText);
      const reply = wantsJSON
        ? JSON.stringify({choice: 0, reason: '桌面合成建议：保持当前稳健的选择。', line: '先照顾好今天来店里的每一个人。',
          menu: ['latte', 'americano'], budget: 20, pricing: 'standard', service: 'warm',
          title: '桌面合成标题', content: '桌面合成正文内容。', reply: '桌面合成评论回复。', comment: '桌面合成评论。',
          text: '桌面合成文本。', summary: '桌面合成摘要要点。', tone: 'warm', keywords: ['桌面合成'],
          messages: [{role: 'assistant', content: '桌面合成消息。'}], name: '桌面合成新朋友',
          persona: '桌面合成人设', memory: '桌面合成记忆', word: '桌面合成词语', answer: '桌面合成回答',
          entries: [
            {time: '08:20', action: '在窗边晒了一会儿太阳，把今天的咖啡豆磨好。', status: '安静、有点犯困', thought: '今天的豆子气味比昨天更亮一些。'},
            {time: '11:40', action: '去巷口取了刚到的明信片，顺手喂了店门口的猫。', status: '轻松', thought: '猫今天没有躲我，算一个小进步。'},
            {time: '15:10', action: '整理货架时翻出上个月的库存单，顺手把过期项记下来。', status: '专注', thought: '把小事做完的感觉比想象中踏实。'},
            {time: '18:45', action: '关店前给熟客留了座位的便签。', status: '满足', thought: '希望她明天真的会来。'},
            {time: '21:30', action: '散步回家，路过便利店买了一份布丁。', status: '放松', thought: '一天就这样收尾，刚刚好。'}],
          title: '合成的雨夜档案室', intro: '暴雨之夜，档案室里的一份签收记录消失了。三个人各有一套说法，而监控恰好缺席了七分钟。真相藏在谁来过、谁说谎的缝隙里。',
          evidence: [
            {title: '缺席的七分钟监控', detail: '档案室走廊监控在 21:14 至 21:21 无记录，恰好覆盖签收单失踪时间。'},
            {title: '湿透的外套', detail: '门口衣架上只有一件湿外套，内袋里有一张当晚 20:58 的出租车票。'},
            {title: '被替换的签收本', detail: '签收本的倒数第二页纸痕与装订线不吻合，明显是新插入的替页。'},
            {title: '窗台的水痕', detail: '窗台内侧有自外向内的滴水轨迹，说明有人曾在开窗时由外进入。'}],
          suspects: [
            {name: '值班员老郑', statement: '我一直在大厅值班，没离开过监控范围。'},
            {name: '档案员小杨', statement: '我 21 点整理完就走了，之后的事不知道。'},
            {name: '外包电工阿凯', statement: '我修完电路就走了，档案室和我没关系。'}],
          answer: 2, explain: '阿凯的出租车票时间是 20:58，而暴雨导致道路封闭，他不可能 21 点前离开；水痕方向证明有人由窗进入，只有掌握电工通道钥匙的他具备条件。', explainNote: '合成验收用简化案件。'})
        : '桌面验收合成回复';
      if (body.stream) {
        res.writeHead(200, {'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store'});
        res.write('data: ' + JSON.stringify({choices: [{delta: {content: reply}}]}) + '\n\n');
        setTimeout(() => { res.end('data: [DONE]\n\n'); }, 300);
      } else {
        res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
        res.end(JSON.stringify({choices: [{message: {content: reply}}]}));
      }
    });
    return;
  }

  // 图片生成 mock：返回 1x1 PNG 的 b64_json（仅本地验收用，不产生真实图片服务）
  if (/\/images\/generations$/.test(url.pathname) && req.method === 'POST') {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => {
      let body = {};
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch {}
      appendFileSync(LOG, JSON.stringify({time: new Date().toISOString(),
        path: url.pathname, body: {model: body.model, prompt: String(body.prompt || '').slice(0, 300), size: body.size, n: body.n}}) + '\n');
      const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      res.writeHead(200, {'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store'});
      res.end(JSON.stringify({created: Math.floor(Date.now() / 1000), data: [{b64_json: PNG_1PX}]}));
    });
    return;
  }

  try {
    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = normalize(join(root, pathname));
    if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
    const stat = statSync(file);
    if (stat.isDirectory()) { res.writeHead(302, {location: pathname + '/'}); res.end(); return; }
    if (/\.html$/i.test(file) && existsSync(file)) {
      const tags = url.searchParams.has('mao_fixture')
        ? accountTags(ACCOUNT, ROLE) + fixtureSeed(ACCOUNT, origin)
        : accountTags(ACCOUNT, ROLE);
      res.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store'});
      res.end(injectHead(readFileSync(file, 'utf8'), tags));
      return;
    }
    res.writeHead(200, {'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store'});
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(404, {'content-type': 'text/plain; charset=utf-8'});
    res.end('not found: ' + url.pathname);
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log('desktop server on http://127.0.0.1:' + port + '  account=' + ACCOUNT + ' role=' + ROLE);
  console.log('model request log: ' + LOG);
});
