// Real-entry (r21.html) repro/verify for chat top-3. EXPECT=fix turns on assertions.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium, webkit, devices} from 'playwright';
import {startPwaBuiltServer} from './helpers/pwa-built-server.mjs';
for (const engineName of ['chromium','webkit']) test('R21 sticker/image vision, poke order, quoted segments: '+engineName, {timeout:180000}, async () => {
const expectFix = true;
const srv = await startPwaBuiltServer({root: process.env.DIST || 'dist'});
let browser; const obs = {}; const fails = [];
const check = (name, cond, detail) => { obs[name] = detail; if (expectFix && !cond) fails.push(name + ': ' + JSON.stringify(detail)); };
try {
  browser = await (engineName === 'webkit' ? webkit : chromium).launch(engineName === 'webkit' && process.env.WEBKIT_PATH ? {executablePath: process.env.WEBKIT_PATH, env: {...process.env, PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS:'1'}} : {});
  const ctx = await browser.newContext({...devices[engineName === 'webkit' ? 'iPhone 13' : 'Pixel 7'], viewport:{width:390,height:844}, reducedMotion:'reduce', serviceWorkers:'block'});
  const calls = []; let reply = '嗯。'; const account = 'MAO-TESTTESTTEST0001';
  await ctx.route('**/*', async r => {
    const req = r.request(), u = new URL(req.url());
    if (u.hostname === 'fixture.invalid') {
      const headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST, OPTIONS'};
      if (req.method() === 'OPTIONS') return r.fulfill({status:204, headers});
      const body = req.postDataJSON(); calls.push(body);
      return body.stream
        ? r.fulfill({headers:{...headers,'Content-Type':'text/event-stream'}, body:'data: ' + JSON.stringify({choices:[{delta:{content:reply}}]}) + '\n\ndata: [DONE]\n\n'})
        : r.fulfill({headers, json:{choices:[{message:{content:reply}}]}});
    }
    if (u.origin !== srv.origin) return r.abort();
    if (u.pathname === '/api/accounts/me') return r.fulfill({json:{ok:true, account:{id:account, role:'user', status:'active'}}});
    if (u.pathname.startsWith('/api/')) return r.fulfill({json:{ok:false}});
    if (!u.pathname.endsWith('.html')) return r.continue();
    const res = await r.fetch();
    return r.fulfill({response:res, body:(await res.text()).replace(/<head\b[^>]*>/i, h => h + '<meta name="mao-account-id" content="' + account + '"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js"></script>')});
  });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000);
  const base = srv.origin + '/chat/v21/r21.html';
  await p.goto(base); await p.waitForFunction(() => window.__MAO_ACCOUNT_SCOPE__?.ready);
  await p.evaluate(() => {
    const profile = {id:'pic', provider:'custom', baseUrl:'https://fixture.invalid/v1', apiKey:'test-placeholder', model:'fixture-multimodal', stream:false, maxTokens:512};
    localStorage.setItem('api_settings', JSON.stringify(profile));
    localStorage.setItem('api_profiles_v1', JSON.stringify([profile]));
    localStorage.setItem('api_active_profile', profile.id);
    localStorage.setItem('ai_custom_characters', JSON.stringify([{id:'A',name:'阿甲',persona:'言简意赅。'},{id:'B',name:'阿乙',persona:'温和。'}]));
    localStorage.setItem('phone_groups', JSON.stringify([{id:'G',name:'群',groupName:'群',type:'group',ownerId:'__user',userMembership:'joined',settings:{autoTalkEnabled:false},members:[{id:'A',name:'阿甲',type:'character'},{id:'B',name:'阿乙',type:'character'}]}]));
    localStorage.setItem('v21_chat_settings_A', JSON.stringify({bubbleMode:'自动', autoChat:false, stickerScope:'全部表情'}));
    localStorage.setItem('v21_chat_settings_B', JSON.stringify({bubbleMode:'自动', autoChat:false, stickerScope:'全部表情'}));
    const c = document.createElement('canvas'); c.width = 64; c.height = 64; const b = c.getContext('2d');
    b.fillStyle = '#f6c9d8'; b.fillRect(0,0,64,64); b.fillStyle = '#333'; b.beginPath(); b.arc(22,26,4,0,7); b.arc(42,26,4,0,7); b.fill();
    b.strokeStyle = '#333'; b.beginPath(); b.arc(32,38,12,0.2,2.9); b.stroke();
    sessionStorage.testSticker = c.toDataURL();
    b.fillStyle = '#cbdde5'; b.fillRect(0,0,64,64); b.fillStyle = '#557f71'; b.fillRect(0,40,64,24);
    sessionStorage.testPic = c.toDataURL();
    // desc deliberately empty: the common user-imported sticker case
    localStorage.setItem('sticker_libraries', JSON.stringify([{id:'lib', name:'合成图库', stickers:[{id:'st1', desc:'', img:sessionStorage.testSticker}]}]));
    localStorage.setItem('chat_history_A', JSON.stringify([{mid:'seedA', role:'assistant', type:'text', time:1700000000000, text:'角色原消息'}]));
  });
  const enter = async (id='A', type='role') => { await p.goto(base + '?chat=' + id + '&type=' + type); await p.waitForFunction(id => window.MaoV21Chat?.current()?.id === id && document.querySelector('#p-chat.active'), id); };
  const rows = id => p.evaluate(id => JSON.parse(localStorage.getItem('chat_history_' + id) || '[]'), id);
  const text = t => p.evaluate(t => MaoV21Chat.sendText(t), t);
  const imgParts = b => (b?.messages || []).flatMap(m => Array.isArray(m.content) ? m.content.filter(k => k.type === 'image_url') : []);
  const lastUserText = b => { const us = (b?.messages || []).filter(m => m.role === 'user'); const c = us.at(-1)?.content; return Array.isArray(c) ? c.map(k => k.text || '').join('') : String(c || ''); };

  await enter('A');
  // --- 1a user sticker via real sticker menu UI ---
  let stickerVia = 'ui';
  try {
    await p.locator('#plusBtn').click();
    await p.locator('#matrixGrid [onclick="extraMatrixAction(2)"]').click();
    await p.waitForSelector('#overlay .chat-sticker-grid button img');
    await p.waitForFunction(() => { const i = document.querySelector('#overlay .chat-sticker-grid button img'); return i && i.naturalWidth > 0; });
    await p.locator('#overlay .chat-sticker-grid button').first().click();
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('chat_history_A') || '[]').some(m => m.type === 'sticker' && m.role === 'user'));
  } catch (e) {
    stickerVia = 'appendOutgoing-fallback:' + String(e.message || e).slice(0, 120);
    await p.evaluate(() => MaoV21Chat.appendOutgoing({type:'sticker', stickerId:'st1', text:'[表情]'}));
  }
  obs.sticker_via = stickerVia;
  obs.sticker_row = (await rows('A')).filter(m => m.type === 'sticker').map(m => ({stickerId:m.stickerId, stickerLibraryId:m.stickerLibraryId || '', desc:m.desc || '', text:m.text}));
  reply = '看到啦，好可爱。';
  await text('你看到我发的表情了吗？');
  check('sticker_ask_img', imgParts(calls.at(-1)).length === 1, {img:imgParts(calls.at(-1)).length, lastUser:lastUserText(calls.at(-1))});
  // unrelated follow-up must not retransmit sticker pixels
  reply = '好。'; await text('晚饭吃什么？');
  check('sticker_no_retransmit', imgParts(calls.at(-1)).length === 0, {img:imgParts(calls.at(-1)).length});
  // role isolation: B never sent a sticker
  await enter('B'); reply = '没看到哦。'; await text('你看到我发的表情了吗？');
  check('sticker_role_isolation', imgParts(calls.at(-1)).length === 0, {img:imgParts(calls.at(-1)).length});
  await enter('A');

  // --- 1b natural image phrases (fresh upload each) ---
  async function upload(id) {
    const prior = (await rows(id)).filter(m => m.type === 'image').length;
    await p.locator('#plusBtn').click();
    const f = p.waitForEvent('filechooser');
    await p.locator('#matrixGrid [onclick="matrixAction(0)"]').click();
    const image = Buffer.from(await p.evaluate(() => sessionStorage.testPic.split(',')[1]), 'base64');
    await (await f).setFiles({name:'pic.png', mimeType:'image/png', buffer:image});
    await p.waitForFunction(({id, prior}) => JSON.parse(localStorage.getItem('chat_history_' + id) || '[]').filter(m => m.type === 'image' && m.photoAssetId).length > prior, {id, prior});
  }
  obs.image_phrases = {};
  for (const phrase of ['好看吗？','给你看看','怎么样？','收到没？','你觉得呢？','看看这个','这张照片呢？']) {
    await upload('A'); reply = '嗯，看到了。'; await text(phrase);
    obs.image_phrases[phrase] = imgParts(calls.at(-1)).length;
  }
  check('image_phrases_all', Object.values(obs.image_phrases).every(v => v === 1), obs.image_phrases);
  // decline + topic-change negatives
  await upload('A'); reply = '好，不看。'; await text('不要看我刚发的照片。');
  check('image_decline', imgParts(calls.at(-1)).length === 0, {img:imgParts(calls.at(-1)).length});
  reply = '好。'; await text('换个话题，聊聊天气。'); await text('好看吗？');
  check('image_topic_change', imgParts(calls.at(-1)).length === 0, {img:imgParts(calls.at(-1)).length});

  // --- 2 poke order: text first in model output, then poke wire ---
  const pokeWire = JSON.stringify({type:'poke', targetId:'user', verb:'pat'});
  let before = (await rows('A')).length;
  reply = '先说一句。\n' + pokeWire; await text('拍我一下');
  let fresh = (await rows('A')).slice(before).filter(m => m.role === 'assistant');
  check('poke_after_text', fresh.map(m => m.type || 'text').join(',') === 'text,poke', fresh.map(m => (m.type || 'text') + ':' + (m.text || '')));
  obs.poke_dom_tail = await p.evaluate(() => [...document.querySelectorAll('#chatStream .msg-row, #chatStream [class*=sys]')].slice(-4).map(e => e.innerText.trim().slice(0, 40)));
  // poke first in model output stays first (preserve model order)
  before = (await rows('A')).length;
  reply = pokeWire + '\n后说一句。'; await text('再拍一下');
  fresh = (await rows('A')).slice(before).filter(m => m.role === 'assistant');
  check('poke_before_text', fresh.map(m => m.type || 'text').join(',') === 'poke,text', fresh.map(m => (m.type || 'text') + ':' + (m.text || '')));
  // group poke after text
  await enter('G', 'group'); before = (await rows('G')).length;
  reply = '群里先说。\n' + JSON.stringify({type:'poke', targetId:'B', verb:'poke'});
  await text('@阿甲 逗一下阿乙');
  fresh = (await rows('G')).slice(before).filter(m => m.role === 'assistant');
  check('group_poke_after_text', fresh.map(m => m.type || 'text').join(',') === 'text,poke', fresh.map(m => (m.type || 'text') + ':' + (m.text || '') + ':' + (m.memberId || '')));
  await enter('A');

  // --- 3 auto segmentation: blank line inside quotes ---
  before = (await rows('A')).length;
  reply = '他说：“第一行\n\n第二行”\n\n我点头。'; await text('引号分段');
  fresh = (await rows('A')).slice(before).filter(m => m.role === 'assistant' && (!m.type || m.type === 'text'));
  check('seg_quoted', fresh.length === 2 && fresh[0].text.includes('第一行') && fresh[0].text.includes('第二行'), fresh.map(m => m.text));
  // ordinary blank-line split still splits
  before = (await rows('A')).length;
  reply = '第一句。\n\n第二句！\n\n第三句？'; await text('普通分段');
  fresh = (await rows('A')).slice(before).filter(m => m.role === 'assistant' && (!m.type || m.type === 'text'));
  check('seg_blank_still_splits', fresh.length === 3, fresh.map(m => m.text));
  // nested quotes + book title quotes
  before = (await rows('A')).length;
  reply = '她念道：「外层\n\n内层“引文\n\n还在引文里”结束」\n\n我记下了。'; await text('嵌套引号');
  fresh = (await rows('A')).slice(before).filter(m => m.role === 'assistant' && (!m.type || m.type === 'text'));
  check('seg_nested_quotes', fresh.length === 2, fresh.map(m => m.text));
  // foreign-account sticker row and ambiguous legacy sticker never attach
  await p.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('chat_history_A') || '[]');
    a.push({mid:'foreign-sticker', role:'user', type:'sticker', stickerId:'st1', stickerLibraryId:'lib', accountId:'MAO-OTHEROTHER0001', text:'[表情]', time:Date.now()});
    localStorage.setItem('chat_history_A', JSON.stringify(a));
  });
  reply = '没看到哦。'; await text('你看到我发的表情了吗？');
  check('sticker_foreign_account', imgParts(calls.at(-1)).length === 0, {img:imgParts(calls.at(-1)).length});
  await p.evaluate(() => {
    const libs = JSON.parse(localStorage.getItem('sticker_libraries') || '[]');
    libs.push({id:'lib2', name:'另一图库', stickers:[{id:'st1', desc:'', img:sessionStorage.testPic}]});
    localStorage.setItem('sticker_libraries', JSON.stringify(libs));
    const a = JSON.parse(localStorage.getItem('chat_history_A') || '[]');
    a.push({mid:'legacy-sticker', role:'user', type:'sticker', stickerId:'st1', text:'[表情]', time:Date.now()});
    localStorage.setItem('chat_history_A', JSON.stringify(a));
  });
  reply = '没看到哦。'; await text('你看到我发的表情了吗？');
  check('sticker_ambiguous_legacy', imgParts(calls.at(-1)).length === 0 &&
    /无可读表情/.test(calls.at(-1).messages[0].content), {img:imgParts(calls.at(-1)).length});
  // manual generate right after sending a sticker (library-scoped row) attaches it
  await p.evaluate(() => MaoV21Chat.appendOutgoing({type:'sticker', stickerId:'st1', stickerLibraryId:'lib', desc:'', text:'[表情]'}));
  reply = '看到啦。'; await p.evaluate(() => MaoV21Chat.generate());
  check('sticker_manual_generate', imgParts(calls.at(-1)).length === 1, {img:imgParts(calls.at(-1)).length});

  // reload keeps quoted bubble whole
  await p.reload(); await p.waitForFunction(() => window.MaoV21Chat?.current()?.id === 'A');
  obs.after_reload_tail = (await rows('A')).slice(-6).map(m => (m.type || 'text') + ':' + String(m.text || '').slice(0, 30));

  obs.errors = [];
  assert.deepEqual(fails, [], JSON.stringify(obs));
  console.log(engineName, 'sticker pixels + isolation, natural image phrases, poke order single/group, quoted blank-line segments');
} finally { await browser?.close(); await srv.close(); }
});
