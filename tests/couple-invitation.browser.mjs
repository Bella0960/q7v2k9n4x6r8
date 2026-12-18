import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const pageSource = readFileSync('chat/chat/chat-detail.html','utf8');
assert.match(pageSource,/msg\.type === 'couple_invitation' && !isGroupChat/);
assert.match(pageSource,/MaoCoupleCard.render\(msg, currentCharacter.id, isSent/);
const browser=await chromium.launch(process.env.EDGE_TEST ? {channel:'msedge'} : {});
try {
  const page=await browser.newPage();
  await page.addScriptTag({path:'chat/chat/js/couple-invitation.js'});
  for (const width of [360,375,390,393,412,430,768,1280]) {
    await page.setViewportSize({width,height:844});
    const output=await page.evaluate(()=>{
      const m={type:'couple_invitation',senderId:'s',recipientId:'r',roleId:'role',
        senderName:'<b>甲</b>',recipientName:'乙',invitationId:'test-1',status:'pending',
        senderAvatar:'/a.png',recipientAvatar:'/b.png'};
      const render=(status,mine=false)=>window.MaoCoupleCard.render({...m,status},'role',mine);
      document.body.replaceChildren(render('pending'),render('pending',true),render('accepted'),render('declined'));
      const [a,b,c,d]=Array.from(document.body.children,x=>x.shadowRoot);
      return [
        a.querySelector('.card').offsetWidth,
        a.querySelector('.left').offsetLeft < b.querySelector('.right').offsetLeft,
        a.querySelectorAll('button:disabled').length,b.querySelectorAll('button').length,
        a.querySelector('.s4-names').textContent,
        ...[a,c,d].map(root=>getComputedStyle(root.querySelector('path')).animationName),
        ...Array.from(a.querySelectorAll('.img'),el=>el.style.backgroundImage),
        window.MaoCoupleCard.render(m,'other',false).textContent,
        document.documentElement.scrollWidth<=innerWidth
      ];
    });
    assert.deepEqual(output,[248,true,2,0,'<b>甲</b>/乙','ecgBreathe','ecgDraw','none',
      'url("/a.png")','url("/b.png")','邀请信息无效',true]);
    console.log('PASS card fragment',width);
  }
} finally { await browser.close(); }
