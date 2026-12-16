
(() => {
  'use strict';
  // 独立预览命名空间：不会读写正式项目的 sticker_libraries。
  const STORAGE_KEY = 'sticker_libraries';
  const $ = (id) => document.getElementById(id);
  let currentLibId = null;
  let batchQueue = [];
  let batchIndex = 0;
  let pendingDelete = null;
  let toastTimer = null;

  const getLibraries = () => {
    try {
      const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
      return Array.isArray(value) ? value.filter(x => x && typeof x === 'object' && x.id != null) : [];
    } catch (_) { return []; }
  };
  const saveLibraries = (items) => {
    try {
      var _store = window.MAOMAOWallpaperStore;
      if (_store && typeof _store.saveByKey === 'function') {
        (items || []).forEach(function (lib) {
          if (!lib || !Array.isArray(lib.stickers)) return;
          lib.stickers.forEach(function (st) {
            if (st && typeof st.img === 'string' && st.img.indexOf('data:image/') === 0 && st.img.length > 60000) {
              var mediaKey = 'sticker_media_' + st.id;
              try { _store.saveByKey(mediaKey, st.img).catch(function () {}); st.mediaKey = mediaKey; st.img = ''; } catch (e) {}
            }
          });
        });
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items)); return true;
    }
    catch (_) { toast('预览存储空间不足'); return false; }
  };
  // 媒体存储回读：把 IndexedDB 中的大图补回 img 元素（不改变布局）
  const hydrateMedia = (imgEl, sticker) => {
    if (!imgEl || !sticker) return;
    var _store = window.MAOMAOWallpaperStore;
    if (sticker.mediaKey && _store && typeof _store.getByKey === 'function') {
      _store.getByKey(sticker.mediaKey).then(function (url) { if (url) imgEl.src = url; }).catch(function () {});
    }
  };
  const escapeText = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const makeId = (prefix) => prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2,7);
  const getCurrentLibrary = () => getLibraries().find(x => String(x.id) === String(currentLibId)) || null;

  function toast(message) {
    const el = $('toast'); el.textContent = message; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }
  function openOverlay(id) {
    const el = $(id); if (!el) return;
    el.classList.add('open'); el.setAttribute('aria-hidden','false');
    const input = el.querySelector('input'); if (input) setTimeout(() => input.focus({preventScroll:true}), 180);
  }
  function closeOverlay(id) {
    const el = $(id); if (!el) return;
    el.classList.remove('open'); el.setAttribute('aria-hidden','true');
  }
  function closeAllOverlays() {
    document.querySelectorAll('.overlay.open').forEach(el => closeOverlay(el.id));
  }
  function validHttpUrl(raw) {
    try { const u = new URL(raw); return ['http:','https:'].includes(u.protocol) ? u.href : ''; }
    catch (_) { return ''; }
  }
  function makeCover(library) {
    const sticker = library.stickers && library.stickers[0];
    if (sticker && (sticker.img || sticker.mediaKey)) {
      const img = document.createElement('img'); if (sticker.img) img.src = sticker.img; img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer'; hydrateMedia(img, sticker);
      img.onerror = () => { img.remove(); };
      return img;
    }
    const empty = document.createElement('span'); empty.className = 'cover-empty'; empty.textContent = 'NO IMAGE'; empty.dataset.i18n='NO IMAGE|[ 暂无图片 ]';
    return empty;
  }
  function render() {
    const main = $('main');
    const libraries = getLibraries();
    main.replaceChildren();
    $('addBtn').style.display = '';
    $('backBtn').style.visibility = currentLibId ? 'visible' : 'hidden';

    if (!currentLibId) {
      $('navTitle').textContent = '贴纸管理'; $('navSub').textContent = 'STICKERS'; $('navSub').dataset.i18n='STICKERS|[ 贴纸管理 ]'; $('navSub').dataset.language='en';
      const eyebrow = document.createElement('div'); eyebrow.className = 'eyebrow';
      eyebrow.innerHTML = '<span data-i18n="PERSONAL ARCHIVE|[ 个人档案 ]">PERSONAL ARCHIVE</span><span data-i18n="COLLECTIONS|[ 贴纸集 ]">COLLECTIONS</span>';
      main.appendChild(eyebrow);
      const intro = document.createElement('section'); intro.className = 'intro';
      intro.innerHTML = '<h2>收纳那些想留下的表情。</h2><p>把零散的图像，整理成自己的小小档案。</p>';
      main.appendChild(intro);
      const count = document.createElement('div'); count.className = 'count-line';
      count.innerHTML = '<span class="label" data-i18n="COLLECTION INDEX|[ 贴纸集索引 ]">COLLECTION INDEX</span><span class="value">' + String(libraries.length).padStart(2,'0') + '</span>';
      main.appendChild(count);
      if (!libraries.length) {
        const empty = document.createElement('section'); empty.className = 'empty';
        empty.innerHTML = '<div class="empty-index" data-i18n="NO COLLECTIONS · 00|[ 暂无贴纸集 · 00 ]">NO COLLECTIONS · 00</div><h2 class="empty-title">这里还没有贴纸集</h2><p class="empty-copy">先创建一个收纳空间。<br>之后可以从相册多选，或粘贴图片 URL。</p><button class="empty-create" id="emptyCreate" type="button" data-i18n="[ + CREATE COLLECTION ]|[ + 创建贴纸集 ]">[ + CREATE COLLECTION ]</button>';
        main.appendChild(empty);
        $('emptyCreate').addEventListener('click', () => { $('libName').value=''; openOverlay('createOverlay'); });
        bindTranslation(main);
        return;
      }
      const list = document.createElement('section'); list.className = 'library-list';
      libraries.forEach((library,index) => {
        const row = document.createElement('article'); row.className = 'library-row';
        const cover = document.createElement('div'); cover.className = 'library-cover'; cover.appendChild(makeCover(library));
        const info = document.createElement('div'); info.className = 'library-info';
        const name = document.createElement('div'); name.className = 'library-name'; name.textContent = library.name || '未命名贴纸集';
        const meta = document.createElement('div'); meta.className = 'library-meta';
        const collectionNo=String(index+1).padStart(2,'0'); const itemNo=String((library.stickers || []).length).padStart(2,'0'); meta.textContent='COLLECTION '+collectionNo+'  /  '+itemNo+' ITEMS'; meta.dataset.i18n='COLLECTION '+collectionNo+'  /  '+itemNo+' ITEMS|[ 贴纸集 '+collectionNo+' / '+itemNo+' 张 ]';
        info.append(name,meta);
        const actions = document.createElement('div'); actions.className = 'row-actions';
        const open = document.createElement('button'); open.className = 'text-action'; open.type='button'; open.textContent='[ OPEN ]'; open.dataset.i18n='OPEN|[ 打开 ]';
        open.addEventListener('click', () => { currentLibId = library.id; render(); });
        const del = document.createElement('button'); del.className = 'text-action danger'; del.type='button'; del.textContent='[ DELETE ]'; del.dataset.i18n='DELETE|[ 删除 ]';
        del.addEventListener('click', () => askDelete('library',library.id,library.name));
        actions.append(open,del); row.append(cover,info,actions);
        row.addEventListener('click', (event) => { if (!event.target.closest('button')) { currentLibId = library.id; render(); } });
        list.appendChild(row);
      });
      main.appendChild(list);
      bindTranslation(main);
      return;
    }

    const library = libraries.find(x => String(x.id) === String(currentLibId));
    if (!library) { currentLibId = null; render(); return; }
    $('navTitle').textContent = library.name || '贴纸集'; $('navSub').textContent = 'COLLECTION'; $('navSub').dataset.i18n='COLLECTION|[ 当前贴纸集 ]'; $('navSub').dataset.language='en';
    const head = document.createElement('section'); head.className = 'collection-head';
    head.innerHTML = '<div class="sub"><span data-i18n="STICKER ARCHIVE|[ 贴纸档案 ]">STICKER ARCHIVE</span><span></span></div>';
    const itemCount=String((library.stickers || []).length).padStart(2,'0'); head.querySelector('.sub span:last-child').textContent=itemCount+' ITEMS'; head.querySelector('.sub span:last-child').dataset.i18n=itemCount+' ITEMS|[ '+itemCount+' 张贴纸 ]';
    main.appendChild(head);
    const grid = document.createElement('section'); grid.className = 'sticker-grid';
    (library.stickers || []).forEach(sticker => {
      const cell = document.createElement('article'); cell.className = 'sticker-cell';
      const visual = document.createElement('div'); visual.className = 'sticker-visual';
      const img = document.createElement('img'); if (sticker.img) img.src = sticker.img; img.alt = sticker.desc || '贴纸'; img.loading='lazy'; img.referrerPolicy='no-referrer'; hydrateMedia(img, sticker);
      img.onerror = () => { visual.replaceChildren(); const unavailable=document.createElement('span'); unavailable.textContent='IMAGE UNAVAILABLE'; unavailable.dataset.i18n='IMAGE UNAVAILABLE|[ 图片无法读取 ]'; unavailable.style.cssText='font:7px var(--mono);color:var(--faint);letter-spacing:.5px'; visual.appendChild(unavailable); bindTranslation(visual); };
      visual.appendChild(img);
      const desc = document.createElement('div'); desc.className = 'sticker-desc'; desc.textContent = sticker.desc || '未添加描述';
      const remove = document.createElement('button'); remove.className = 'sticker-remove'; remove.type='button'; remove.textContent='[ × ]'; remove.setAttribute('aria-label','删除贴纸');
      remove.addEventListener('click', () => askDelete('sticker',sticker.id,sticker.desc));
      cell.append(remove,visual,desc); grid.appendChild(cell);
    });
    const upload = document.createElement('button'); upload.type='button'; upload.className='upload-cell';
    upload.innerHTML='<span class="plus">＋</span><span data-i18n="ADD IMAGE|[ 添加图片 ]">ADD IMAGE</span>';
    upload.addEventListener('click', () => openOverlay('methodOverlay'));
    grid.appendChild(upload); main.appendChild(grid);
    const footer = document.createElement('div'); footer.className='collection-footer';
    footer.textContent='LOCAL ARCHIVE  /  ' + (library.stickers || []).length + ' STORED'; footer.dataset.i18n=footer.textContent+'|[ 本地收纳 / '+(library.stickers || []).length+' 已保存 ]'; main.appendChild(footer);
    bindTranslation(main);
  }
  function bindTranslation(root) {
    root.querySelectorAll('[data-i18n]').forEach(el => {
      if (el.dataset.boundTranslation) return;
      el.dataset.boundTranslation='1';
      el.addEventListener('click', (event) => {
        event.stopPropagation();
        const [en,zh] = el.dataset.i18n.split('|');
        const isZh = el.dataset.language === 'zh';
        el.textContent = isZh ? en : zh;
        el.dataset.language = isZh ? 'en' : 'zh';
      });
    });
  }
  function askDelete(type,id,label) {
    pendingDelete={type,id};
    $('confirmCopy').textContent = type === 'library'
      ? '删除「' + (label || '未命名贴纸集') + '」及其中的全部贴纸？此操作无法撤销。'
      : '删除这张贴纸？此操作无法撤销。';
    openOverlay('confirmOverlay');
  }

  $('addBtn').addEventListener('click', () => {
    if (currentLibId) openOverlay('methodOverlay');
    else { $('libName').value=''; openOverlay('createOverlay'); }
  });
  $('backBtn').addEventListener('click', () => { if (currentLibId) { currentLibId=null; render(); } });
  $('createSave').addEventListener('click', () => {
    const name=$('libName').value.trim();
    if (!name) { toast('请先填写贴纸集名称'); $('libName').focus(); return; }
    const libs=getLibraries(); const item={id:makeId('lib'),name,stickers:[]}; libs.push(item);
    if (!saveLibraries(libs)) return;
    currentLibId=item.id; closeOverlay('createOverlay'); render(); toast('贴纸集已创建');
  });
  $('chooseLocal').addEventListener('click', () => { closeOverlay('methodOverlay'); $('fileInput').click(); });
  $('chooseUrl').addEventListener('click', () => {
    closeOverlay('methodOverlay'); $('urlInput').value=''; $('urlDesc').value=''; $('urlPreview').hidden=true;
    $('urlStatus').hidden=false; $('urlStatus').textContent='粘贴图片地址后预览'; openOverlay('urlOverlay');
  });
  $('urlInput').addEventListener('input', () => {
    const url=validHttpUrl($('urlInput').value.trim()); const img=$('urlPreview'); const status=$('urlStatus');
    img.hidden=true; status.hidden=false;
    if (!url) { status.textContent='粘贴图片地址后预览'; return; }
    status.textContent='正在载入预览…'; img.onload=()=>{img.hidden=false;status.hidden=true;};
    img.onerror=()=>{img.hidden=true;status.hidden=false;status.textContent='图片无法预览，请检查地址';};
    img.src=url;
  });
  $('urlImport').addEventListener('click', () => {
    const url=validHttpUrl($('urlInput').value.trim()); const desc=$('urlDesc').value.trim();
    if (!url) { toast('请输入有效的图片 URL'); $('urlInput').focus(); return; }
    if (!desc) { toast('请填写贴纸描述'); $('urlDesc').focus(); return; }
    const libs=getLibraries(); const lib=libs.find(x=>String(x.id)===String(currentLibId)); if (!lib) return;
    if (!Array.isArray(lib.stickers)) lib.stickers=[];
    lib.stickers.push({id:makeId('sticker'),img:url,desc});
    if (!saveLibraries(libs)) return;
    closeOverlay('urlOverlay'); render(); toast('贴纸已导入');
  });

  function compressImage(file) {
    return new Promise((resolve,reject) => {
      const reader=new FileReader();
      reader.onerror=()=>reject(new Error('文件读取失败'));
      reader.onload=event=>{
        const image=new Image(); image.onerror=()=>reject(new Error('图片格式无法读取'));
        image.onload=()=>{
          const max=400; let width=image.width,height=image.height;
          if (width>height) { height=Math.round(height*max/width); width=max; }
          else { width=Math.round(width*max/height); height=max; }
          const canvas=document.createElement('canvas'); canvas.width=Math.max(1,width);canvas.height=Math.max(1,height);
          const context=canvas.getContext('2d');
          if (!context) { reject(new Error('图片压缩不可用')); return; }
          context.drawImage(image,0,0,canvas.width,canvas.height);
          try {
            // 保留贴纸透明通道，避免透明 PNG 转 JPEG 后出现黑底。
            const webp=canvas.toDataURL('image/webp',.82);
            resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png'));
          } catch(e) { reject(e); }
        };
        image.src=event.target.result;
      };
      reader.readAsDataURL(file);
    });
  }
  $('fileInput').addEventListener('change', async event => {
    const files=Array.from(event.target.files || []).filter(file=>file.type.startsWith('image/'));
    event.target.value=''; if (!files.length) return;
    try {
      batchQueue=await Promise.all(files.map(compressImage)); batchIndex=0; showBatchItem();
    } catch (error) { toast(error.message || '图片处理失败'); }
  });
  function showBatchItem() {
    if (batchIndex>=batchQueue.length) {
      batchQueue=[]; closeOverlay('batchOverlay'); render(); toast('批量导入完成'); return;
    }
    $('batchCounter').textContent=String(batchIndex+1).padStart(2,'0')+' / '+String(batchQueue.length).padStart(2,'0');
    $('batchTitle').textContent='填写贴纸描述'; $('batchPreview').src=batchQueue[batchIndex]; $('batchDesc').value='';
    $('batchNext').textContent=batchIndex===batchQueue.length-1?'[ FINISH ]':'[ NEXT ]'; $('batchNext').dataset.i18n=batchIndex===batchQueue.length-1?'FINISH|[ 完成 ]':'NEXT|[ 下一张 ]'; $('batchNext').dataset.language='en';
    openOverlay('batchOverlay');
  }
  $('batchNext').addEventListener('click', () => {
    const desc=$('batchDesc').value.trim(); if (!desc) { toast('请填写贴纸描述'); $('batchDesc').focus(); return; }
    const libs=getLibraries(); const lib=libs.find(x=>String(x.id)===String(currentLibId)); if (!lib) return;
    if (!Array.isArray(lib.stickers)) lib.stickers=[];
    lib.stickers.push({id:makeId('sticker'),img:batchQueue[batchIndex],desc});
    if (!saveLibraries(libs)) return;
    batchIndex++; showBatchItem();
  });
  $('batchCancel').addEventListener('click', () => {
    batchQueue=[]; batchIndex=0; closeOverlay('batchOverlay'); render(); toast('已停止剩余导入');
  });
  $('confirmDelete').addEventListener('click', () => {
    if (!pendingDelete) return;
    const libs=getLibraries();
    if (pendingDelete.type==='library') {
      const next=libs.filter(lib=>String(lib.id)!==String(pendingDelete.id));
      if (saveLibraries(next)) { if (String(currentLibId)===String(pendingDelete.id)) currentLibId=null; toast('贴纸集已删除'); }
    } else {
      const lib=libs.find(x=>String(x.id)===String(currentLibId));
      if (lib) { lib.stickers=(lib.stickers||[]).filter(s=>String(s.id)!==String(pendingDelete.id)); if (saveLibraries(libs)) toast('贴纸已删除'); }
    }
    pendingDelete=null; closeOverlay('confirmOverlay'); render();
  });
  document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>closeOverlay(button.dataset.close)));
  document.querySelectorAll('.overlay').forEach(overlay=>overlay.addEventListener('click',event=>{if(event.target===overlay){if(overlay.id==='batchOverlay'){batchQueue=[];batchIndex=0;}closeOverlay(overlay.id);}}));
  document.addEventListener('keydown',event=>{if(event.key==='Escape')closeAllOverlays();});

  bindTranslation(document);
  render();
  // Expose only preview diagnostics for browser acceptance tests.
  window.__stickerPreview = {storageKey:STORAGE_KEY,render,getLibraries};
})();
