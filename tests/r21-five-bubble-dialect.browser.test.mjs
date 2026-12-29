import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withChatExt} from './helpers/r8-chat-ext.mjs';
const all = [['你喺邊度呀？','你在哪里呀？'],['我而家冇時間。','我现在没有时间。'],['你食咗飯未呀？','你吃过饭了吗？'],['我唔知佢喺邊度。','我不知道他在哪里。'],['唔該，幫我攞杯水。','麻烦帮我拿杯水。']];
const mixed = [['你嘎哈呢？','你在干什么呢？'],['今天我很开心。',null],['你好，莫得急事。','你好，没有急事。'],['Hello, nice to see you.','你好，很高兴见到你。'],['侬哪能晓得？','你怎么知道？']];
for (const engine of ['chromium','webkit']) test(engine+' five consecutive bubble translation coverage', {timeout:120000},async()=>{
  const map=new Map([...all,...mixed].filter(x=>x[1]));
  let turn=0;
  await withChatExt({engine,defaultTextSnow:false,characters:[{id:'A',name:'测试角色',persona:'测试角色',replyBubbleMode:'multi',createdAt:1}],responses:Array.from({length:11},()=>({body})=>{
    const isTranslation=String(body.messages?.[0]?.content||'').includes('翻译引擎');
    if(isTranslation) {const source=body.messages.at(-1).content;assert.ok(map.has(source),'unexpected translation request');return map.get(source);}
    return [all,mixed][turn++].map(x=>x[0]).join('\n\n');
  })},async({page,requests,send})=>{
    const cls=await page.evaluate(()=>['你好，莫得急事。','莫得办法。','莫得关系。','莫得问题。','莫得空。','普通话今天没急事。','他啥时候回来？','今天的事情没问题。'].map(s=>window.MaoV21Chat.detectChineseDialect(s)));
    assert.deepEqual(cls,['川渝方言','川渝方言','川渝方言','川渝方言','川渝方言','','','']);
    for(const [idx,pairs] of [all,mixed].entries()){
      await send('请连续回复五条 '+idx);
      try { await page.waitForFunction(pairs=>{
        const rows=JSON.parse(localStorage.chat_history_A||'[]').filter(m=>m.role==='assistant');
        return pairs.every(([src,tr])=>rows.some(m=>m.text===src&&(tr?m.translation===tr&&m.translationLanguage==='ZH':!m.translation)));
      },pairs,{timeout:25000}); } catch (error) {
        const rows=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A||'[]').filter(m=>m.role==='assistant').map(m=>({text:m.text,translated:!!m.translation})));
        console.log('SYNTHETIC_COVERAGE '+engine+' '+idx+' '+JSON.stringify(rows)); throw error;
      }
      const rows=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A||'[]').filter(m=>m.role==='assistant'));
      assert.equal(rows.length,(idx+1)*5);
      assert.equal(new Set(rows.map(m=>m.mid)).size,rows.length);
      assert.equal(requests.length,idx===0?6:11);
      console.log('MULTI_BUBBLE_OK '+engine+' '+idx+' original=5 translated='+pairs.filter(x=>x[1]).length);
    }
    const beforeReload=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A||'[]').filter(m=>m.role==='assistant').map(m=>({mid:m.mid,text:m.text,translation:m.translation||null})));
    assert.equal(beforeReload.length,10);
    assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('chat_stream_checkpoint_A:')).length),0,'durable turns must retire stream checkpoints before paint finishes');
    await page.reload();
    await page.locator('#p-chat.active').waitFor();
    await page.waitForFunction(()=>JSON.parse(localStorage.chat_history_A||'[]').filter(m=>m.translation).length===9);
    await page.waitForTimeout(900);
    const afterReload=await page.evaluate(()=>JSON.parse(localStorage.chat_history_A||'[]').filter(m=>m.role==='assistant').map(m=>({mid:m.mid,text:m.text,translation:m.translation||null})));
    assert.deepEqual(afterReload,beforeReload,'reload must keep original turns without duplicate recovered paragraphs');
    assert.equal(requests.length,11);
    assert.equal(await page.locator('#chatStream .r13-trans-box').count(),9);
    // Simulate a crash between a committed history write and checkpoint cleanup.
    // The persisted turn identity, not text similarity, must prevent recovery.
    await page.evaluate(()=>{
      const rows=JSON.parse(localStorage.chat_history_A);
      const anchor=rows.filter(m=>m.role==='user').at(-1);
      const turnId=rows.filter(m=>m.role==='assistant').at(-1).turnId;
      localStorage.setItem('chat_stream_checkpoint_A:synthetic-stale',JSON.stringify({message:{mid:'synthetic-stale',turnId,role:'assistant',type:'text',text:'你嘎哈呢？\\n\\n侬哪能晓得？',time:Date.now()},anchor,recoverable:true}));
    });
    await page.reload();
    await page.locator('#p-chat.active').waitFor();
    await page.waitForFunction(()=>!localStorage.getItem('chat_stream_checkpoint_A:synthetic-stale'));
    await page.waitForTimeout(900);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.chat_history_A).filter(m=>m.role==='assistant').map(m=>({mid:m.mid,text:m.text,translation:m.translation||null}))),beforeReload);
    assert.equal(requests.length,11);
    console.log('RELOAD_OK '+engine+' 9');
    // A real interrupted, not-yet-committed ordinary Mandarin reply still
    // recovers once; the duplicate guard must not disable recovery entirely.
    await page.evaluate(()=>{
      const anchor=JSON.parse(localStorage.chat_history_A).at(-1);
      localStorage.setItem('chat_stream_checkpoint_A:synthetic-new',JSON.stringify({message:{mid:'synthetic-new',turnId:'turn_synthetic_new',role:'assistant',type:'text',text:'这是一条尚未保存的普通话回复。',time:Date.now()},anchor,recoverable:true}));
    });
    await page.reload();
    await page.locator('#p-chat.active').waitFor();
    await page.waitForFunction(()=>!localStorage.getItem('chat_stream_checkpoint_A:synthetic-new')&&JSON.parse(localStorage.chat_history_A).filter(m=>m.mid==='synthetic-new').length===1);
    assert.equal(requests.length,11);
    console.log('RECOVERY_OK '+engine);
  });
});
