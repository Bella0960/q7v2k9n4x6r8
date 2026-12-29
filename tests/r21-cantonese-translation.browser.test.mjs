import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withChatExt} from './helpers/r8-chat-ext.mjs';

for (const engine of ['chromium','webkit']) test(engine+' automatic foreign and dialect to Mandarin only',{timeout:120000},async()=>{
  const dialects=[
    ['你喺邊度呀？我而家冇時間。','你在哪里呀？我现在没有时间。','粤语'],
    ['莫得急事，啷个办嘛？','没有急事，怎么办呢？','川渝方言'],
    ['Hello, nice to see you.','你好，很高兴见到你。','']
  ];
  const normal='今天我用 iPhone 写完记录了。';
  await withChatExt({engine,responses:[...dialects.flatMap(x=>x.slice(0,2)),normal],defaultTextSnow:false},async({page,requests,send})=>{
    const cls=await page.evaluate(()=>{
      const rt=window.MaoV21Chat;
      return ['你食咗飯未呀？','我唔知佢喺邊度。','啷个办嘛？','你嘎哈呢？','侬哪能晓得？','食饱未？','這是我的紀錄。','今天我在学习粤语。','今天用 iPhone 和 ChatGPT 写东西。','https://example.invalid/唔該','Hello','他啥时候回来？'].map(t=>[rt.detectChineseDialect(t),rt.needsChineseTranslation(t)]);
    });
    assert.deepEqual(cls,[['粤语',true],['粤语',true],['川渝方言',true],['东北方言',true],['上海话',true],['闽南语',true],['',false],['',false],['',false],['',false],['',true],['',false]]);
    for(const [index,[source,target,label]] of dialects.entries()){
      await send('测试回复 '+index);
      await page.waitForFunction(([src,translated])=>JSON.parse(localStorage.chat_history_A||'[]').some(m=>m.text===src&&m.translation===translated&&m.translationLanguage==='ZH'),[source,target],{timeout:15000});
      assert.equal(requests.length,(index+1)*2);
      assert.match(requests[index*2+1].body.messages[0].content,/简体中文/);
      if(label)assert.ok(requests[index*2+1].body.messages[0].content.includes(label));
      assert.equal(await page.locator('#chatStream .r13-trans-box').count(),index+1);
    }
    await send('再用普通话说一句');
    await page.waitForFunction(text=>JSON.parse(localStorage.chat_history_A||'[]').some(m=>m.text===text),normal);
    await page.waitForTimeout(900);assert.equal(requests.length,7);
    const idx=await page.evaluate(text=>{
      const s=window.__MAO_V21_R21_STATE__||window.state;
      return s.messages[s.contact].findIndex(m=>m.text===text);
    },normal);
    assert.ok(idx>=0);
    await page.evaluate(i=>window.messageMenu(i),idx);
    // The menu is attached before its entrance transition makes controls
    // accessible. Wait for the original translation entry; keep exact count.
    const menu=page.locator('#r12Menu');
    await menu.getByRole('button',{name:/^翻译/}).waitFor({state:'visible'});
    assert.equal(await menu.getByRole('button',{name:/翻译粤语/}).count(),0);
    assert.equal(await menu.getByRole('button',{name:/^翻译/}).count(),1);
    await page.evaluate(()=>window.closeOverlay());
    await page.reload();await page.locator('#p-chat.active').waitFor();
    await page.waitForTimeout(900);assert.equal(requests.length,7);
    assert.equal(await page.locator('#chatStream .r13-trans-box').count(),3);
  });
});
