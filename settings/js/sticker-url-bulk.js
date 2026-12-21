/* Bulk HTTP(S) sticker URLs; uses the Settings 11 library transaction adapter. */
(function (global) {
  'use strict';
  function mount(root, api) {
    if (!root || root.getElementById('chooseUrlBulk')) return;
    const $ = id => root.getElementById(id);
    const { openOverlay, closeOverlay, getCurrentLibrary, getLibraries, saveLibraries, currentLibraryId, render, makeId } = api;
    const page = $('page'), method = $('methodOverlay');
    if (!page || !method) return;
    const style = document.createElement('style');
    style.textContent = `
#urlBulkInput{display:block;width:100%;min-height:96px;padding:4px 0;resize:vertical;background:transparent;border:0;border-bottom:1px solid var(--faint);border-radius:0;outline:none;box-shadow:none;font:13px/1.6 var(--serif);color:var(--ink)}
#urlBulkInput:focus{border-bottom-color:#888}
#urlBulkInput::placeholder{color:#C0C0C0}
#urlBulkResult{white-space:pre-line;overflow-wrap:anywhere}
    `;
    root.appendChild(style);
    method.querySelector('.choice-list').insertAdjacentHTML('beforeend', `
<button class="choice" type="button" id="chooseUrlBulk"><span><strong>URL 一键导入</strong><small>每行一个：表情包描述：URL</small></span><span class="mark">[ + ]</span></button>
    `);
    page.insertAdjacentHTML('beforeend', `
  <section class="overlay" id="urlBulkOverlay" aria-hidden="true">
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="urlBulkTitle">
      <div class="dialog-head"><h2 class="dialog-title" id="urlBulkTitle">URL 一键导入</h2><span class="dialog-index">03 / REMOTE</span></div>
      <p class="dialog-copy" id="urlBulkHelp">每行一张，格式：表情包描述：URL。图片保存到当前贴纸集，重复地址跳过。每批最多 100 条。</p>
      <div class="field"><label for="urlBulkInput">描述与图片地址</label><textarea id="urlBulkInput" rows="4" autocomplete="off" spellcheck="false" aria-describedby="urlBulkHelp" placeholder="开心： https://example.com/happy.png&#10;晚安: https://example.com/night.png"></textarea></div>
      <p class="dialog-copy" id="urlBulkResult" role="status" aria-live="polite"></p>
      <div class="dialog-actions"><button type="button" id="urlBulkClose" data-close="urlBulkOverlay">[ 关闭 ]</button><button type="button" class="primary" id="urlBulkImport">[ 批量导入 ]</button></div>
    </div>
  </section>
    `);
    $('urlBulkClose').addEventListener('click', () => closeOverlay('urlBulkOverlay'));
    $('urlBulkOverlay').addEventListener('click', event => {
      if (event.target === $('urlBulkOverlay')) closeOverlay('urlBulkOverlay');
    });
    function bulkStickerUrl(value) {
      if (!/^https?:\/\/[^\s]+$/i.test(value) || value.indexOf('\\') !== -1) return '';
      try {
        const url=new URL(value);
        // The shared sticker reader accepts URL-encoded punctuation, not a raw quote.
        if (url.href.indexOf("'") !== -1) return '';
        return url.username || url.password ? '' : url.href;
      } catch (_) { return ''; }
    }
    function checkBulkStickerImage(url) {
      return new Promise(resolve => {
        const image=new Image();
        let finished=false;
        const settle=ok=>{
          if (finished) return;
          finished=true;
          clearTimeout(timer);
          image.onload=image.onerror=null;
          if(!ok) image.removeAttribute('src');
          resolve(ok);
        };
        const timer=setTimeout(()=>settle(false),6500);
        image.referrerPolicy='no-referrer';
        image.onload=()=>settle(image.naturalWidth>0);
        image.onerror=()=>settle(false);
        image.src=url;
      });
    }
    let bulkImport=0;
    $('chooseUrlBulk').addEventListener('click', () => {
      ++bulkImport; closeOverlay('methodOverlay');
      $('urlBulkInput').value=''; $('urlBulkResult').textContent='';
      openOverlay('urlBulkOverlay');
    });
    $('urlBulkImport').addEventListener('click', async () => {
      const panel=$('urlBulkOverlay'), input=$('urlBulkInput'), result=$('urlBulkResult'), button=$('urlBulkImport');
      if (button.disabled) return;
      const rows=input.value.split(/\r\n|\n|\r/).map((raw,index)=>({raw:raw.trim(),line:index+1})).filter(row=>row.raw);
      if (!rows.length) { result.textContent='请先粘贴至少一行。'; return; }
      if (rows.length>100 || input.value.length>256000) { result.textContent='内容太多，请拆成多批导入（每批最多 100 条）。'; return; }
      const current=getCurrentLibrary();
      if (!current) { result.textContent='当前贴纸集不可用，未导入。'; return; }
      const libId=currentLibraryId(), run=++bulkImport;
      const active=()=>run===bulkImport && libId===currentLibraryId() && panel.classList.contains('open');
      const seen=new Set((current.stickers||[]).map(item=>item && bulkStickerUrl(item.img||'')).filter(Boolean));
      const queue=[];
      for (const row of rows) {
        const match=row.raw.match(/^(.+?)\s*[：:]\s*(https?:\/\/.*)$/i);
        const desc=match && match[1].trim(), url=match && bulkStickerUrl(match[2]);
        if (!desc || !url) row.error='格式错误或地址无效；仅支持 HTTP/HTTPS，链接中的单引号请写成 %27';
        else if (desc.length>50) row.error='描述超过 50 字';
        else if (seen.has(url)) row.duplicate=true;
        else { seen.add(url); row.desc=desc; row.url=url; queue.push(row); }
      }
      button.disabled=input.disabled=true;
      result.textContent='正在检查图片…';
      try {
        let next=0;
        await Promise.all(Array.from({length:Math.min(queue.length,6)},async ()=>{
          while (active() && next<queue.length) {
            const row=queue[next++];
            if (!await checkBulkStickerImage(row.url)) row.error='图片无法加载，请检查地址';
          }
        }));
        if (!active()) return;
        const libs=getLibraries(), lib=libs.find(x=>String(x.id)===String(libId));
        if (!lib) { result.textContent='当前贴纸集不可用，未导入。'; return; }
        const existing=new Set((lib.stickers||[]).map(item=>item && bulkStickerUrl(item.img||'')).filter(Boolean));
        const additions=[];
        for (const row of queue) {
          if (row.error) continue;
          if (existing.has(row.url)) { row.duplicate=true; continue; }
          existing.add(row.url);
          additions.push({id:makeId('sticker'),img:row.url,desc:row.desc});
        }
        if (additions.length) {
          lib.stickers=(lib.stickers||[]).concat(additions);
          if (!saveLibraries(libs)) { result.textContent='保存未成功，原输入保留，请检查本机存储空间。'; return; }
          render();
        }
        const rejected=rows.filter(row=>row.error), duplicates=rows.filter(row=>row.duplicate);
        const notes=rejected.map(row=>'第 '+row.line+' 行：'+row.error);
        if (duplicates.length) notes.push('重复行已跳过：'+duplicates.map(row=>row.line).join('、'));
        input.value=rejected.map(row=>row.raw).join('\n');
        result.textContent=['已导入 '+additions.length+' 张，跳过 '+duplicates.length+' 张重复，'+rejected.length+' 条需要修改。',...notes].join('\n');
      } finally {
        button.disabled=input.disabled=false;
      }
    });

  }
  global.MaoStickerBulk = { mount };
})(window);
