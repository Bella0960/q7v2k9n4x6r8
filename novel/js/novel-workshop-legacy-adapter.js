/* MAOMAO Novel Workshop <-> legacy author store bridge.
 * Canonical store remains maomao_novel_author_v1. The v2 key is read only as a
 * recoverable source for installations that used the standalone preview.
 */
(function (global) {
  'use strict';
  const LEGACY_KEY = 'maomao_novel_author_v1';
  const PROFILE_KEY = 'maomao_novel_author_profile_v1';
  const V2_KEY = 'mao_novel_workshop_v2';
  const BACKUP_KEY = 'maomao_novel_author_v1_before_workshop_v1';
  const META_KEY = 'maomao_novel_workshop_meta_v1';
  const scope=()=>JSON.stringify(global.__MAO_ACCOUNT_SCOPE__||null);
  const owner=scope();
  const safeParse = (raw, fallback) => { try { const v = JSON.parse(raw || ''); return v && typeof v === 'object' ? v : fallback; } catch (_) { return fallback; } };
  const escapeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const htmlToText = value => {
    const source = String(value == null ? '' : value);
    if (typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(source, 'text/html');
      doc.querySelectorAll('br').forEach(el=>el.replaceWith('\n'));
      doc.querySelectorAll('p,div,li').forEach(el=>el.append('\n'));
      return (doc.body.textContent || '').replace(/\u00a0/g, ' ').trim();
    }
    return source.replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/(p|div|li|h[1-6])\s*>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
  };
  function cleanMarkup(value) {
    if (typeof document==='undefined') return value;
    const template=document.createElement('template');
    template.innerHTML=String(value);
    for(const el of template.content.querySelectorAll('*')){
      if(!['DIV','SPAN','P','BR','EM','STRONG','B','I','U','BLOCKQUOTE','H1','H2','H3'].includes(el.tagName)){
        el.replaceWith(document.createTextNode(el.textContent));continue;
      }
      for(const attr of [...el.attributes]){
        if(attr.name==='id' && attr.value==='insert-point')continue;
        if(attr.name==='contenteditable')continue;
        if(attr.name==='class' && /^[a-z0-9 _-]+$/i.test(attr.value))continue;
        el.removeAttribute(attr.name);
      }
    }
    return template.innerHTML;
  }
  const textToHtml = value => '<div class="text-content text-block" contenteditable="true">' + escapeHtml(value).replace(/\r?\n/g, '<br>') + '</div><div id="insert-point"></div>';
  const legacyStatusToWorkshop = status => {
    const s = String(status || '');
    if (/完结|完成|done/i.test(s)) return 'done';
    if (/归档|archiv/i.test(s)) return 'archived';
    return 'writing';
  };
  const workshopStatusToLegacy = (status, previous) => {
    if (status === 'done') return '已完结';
    if (status === 'archived') return '已归档';
    if (previous === '构思中' && status === 'writing') return '构思中';
    return '连载中';
  };
  const readLegacy = () => safeParse(localStorage.getItem(LEGACY_KEY), { works: [], activeId: null });
  const readProfile = () => safeParse(localStorage.getItem(PROFILE_KEY), {});

  function fromLegacy(legacy) {
    const works = Array.isArray(legacy.works) ? legacy.works : [];
    const books = works.map(work => {
      const chapters = (Array.isArray(work.chapters) ? work.chapters : []).map((chapter, index) => {
        const body = String(chapter.body == null ? '' : chapter.body);
        const content = typeof chapter.content==='string' && chapter.content &&
          (chapter.body==null || htmlToText(chapter.content)===body.trim()) ? cleanMarkup(chapter.content) : textToHtml(body);
        return { ...chapter, id: String(chapter.id ?? ('legacy-chapter-' + work.id + '-' + index)), title: chapter.title || ('第' + (index + 1) + '章'), content, status: chapter.published ? 'PUBLISHED' : 'DRAFT', published: !!chapter.published, updated: chapter.updated || work.updated || work.created || 0 };
      });
      const wordSource = chapters.map(c => htmlToText(c.content)).join('');
      return {
        ...work,
        id: String(work.id), title: work.title || '未命名的故事',
        status: legacyStatusToWorkshop(work.status), legacyStatus: work.status,
        words: Number(work.words || wordSource.replace(/\s/g, '').length),
        description: work.description || work.outline || work.setting || '',
        updated: work.updated || work.created || 0,
        content: chapters.find(c => c.id === String(work.activeChapterId))?.content || chapters[0]?.content || (work.content ? textToHtml(work.content) : ''),
        chapters,
        activeChapterId: chapters.find(c=>c.id===String(work.activeChapterId))?.id || chapters[0]?.id || null,
        people: Array.isArray(work.people) ? work.people : [],
        timeline: Array.isArray(work.timeline) ? work.timeline : [],
        foreshadow: Array.isArray(work.foreshadow) ? work.foreshadow : [],
        chapterPlans: Array.isArray(work.chapterPlans) ? work.chapterPlans : [],
        notes: Array.isArray(work.notes) ? work.notes : [],
        views: Number(work.views || 0), likes: Number(work.likes || 0), follows: Number(work.follows || 0)
      };
    });
    const comments = [];
    books.forEach(book => (book.notes || []).forEach((note, index) => {
      if (note.type !== '读者' && note.type !== 'reader' && note.type !== 'comment') return;
      comments.push({ id: note.id || ('legacy-note-' + book.id + '-' + index), user: note.reader || note.user || '读者', text: note.text || '', bookId: book.id, createdAt: note.at || note.createdAt || 0, chapterId: note.chapterId || null, read: !!note.read, replied: !!note.replied, legacyNote: true });
    }));
    const profile = readProfile();
    return {
      books,
      selected: books.some(b => b.id === String(legacy.activeId)) ? String(legacy.activeId) : (books[0]?.id || null),
      selectedReaderBook: books[0]?.id || null,
      comments,
      author: {
        name: profile.name || '', attr: profile.genre || profile.attr || '', bio: profile.bio || '',
        avatar: profile.avatarImage || '', avatarLabel: profile.avatar || '', avatarImage: profile.avatarImage || null, bg: profile.bg || ''
      },
      drafts: legacy.drafts || {},
      __bridgeVersion: 1
    };
  }

  function toLegacy(workshop, existing) {
    const original = existing && typeof existing === 'object' ? existing : { works: [], activeId: null };
    const oldWorks = Array.isArray(original.works) ? original.works : [];
    const oldById = new Map(oldWorks.map(w => [String(w.id), w]));
    const books = Array.isArray(workshop.books) ? workshop.books : [];
    const works = books.map(book => {
      const prior = oldById.get(String(book.id)) || {};
      const priorChapters = Array.isArray(prior.chapters) ? prior.chapters : [];
      const priorChapterMap = new Map(priorChapters.map(c => [String(c.id), c]));
      const chapters = (Array.isArray(book.chapters) ? book.chapters : []).map(chapter => {
        const old = priorChapterMap.get(String(chapter.id)) || {};
        const html = String(chapter.content || '');
        const body = typeof old.body==='string' && html===(old.content || textToHtml(old.body))
          ? old.body : typeof chapter.content === 'string' ? htmlToText(html) : String(chapter.body || '');
        return { ...old, ...chapter, id: String(chapter.id), title: chapter.title || old.title || '未命名章节', body, content: html, published: !!chapter.published || chapter.status === 'PUBLISHED', updated: chapter.updated || Date.now() };
      });
      const active = chapters.find(c => c.id === book.activeChapterId);
      const content = active ? active.body : (chapters[0]?.body ?? htmlToText(book.content || ''));
      const notes = Array.isArray(prior.notes) ? prior.notes.slice() : (Array.isArray(book.notes) ? book.notes.slice() : []);
      const noteIds = new Set(notes.map(n => String(n.id || '')));
      (workshop.comments || []).filter(c => String(c.bookId) === String(book.id)).forEach((comment, commentIndex) => {
        // Assign the id back onto the in-memory comment. Without this, each save
        // would append the same new comment again with a freshly generated id.
        if (!comment.id) comment.id = 'workshop-comment-' + String(book.id) + '-' + String(comment.createdAt || Date.now()) + '-' + commentIndex;
        const id = String(comment.id);
        if (id && noteIds.has(id)) {
          const n = notes.find(x => String(x.id || '') === id);
          if (n) { n.read = !!comment.read; n.replied = !!comment.replied; }
          return;
        }
        if (!comment.legacyNote && comment.text) {
          notes.push({ id: id || ('workshop-comment-' + Date.now()), type: '读者', reader: comment.user || '读者', user: comment.user || '读者', text: comment.text, chapterId: comment.chapterId || null, at: comment.createdAt || Date.now(), read: !!comment.read, replied: !!comment.replied });
        }
      });
      return {
        ...prior, ...book,
        id: String(book.id), title: book.title || prior.title || '未命名的故事',
        status: workshopStatusToLegacy(book.status, prior.status || book.legacyStatus),
        setting: book.setting == null ? (prior.setting || '') : book.setting,
        outline: book.outline == null ? (prior.outline || '') : book.outline,
        genre: book.genre || prior.genre || '未设置题材',
        chapters,
        activeChapterId: book.activeChapterId || prior.activeChapterId || chapters[0]?.id || null,
        content,
        people: Array.isArray(book.people) ? book.people : (prior.people || []),
        timeline: Array.isArray(book.timeline) ? book.timeline : (prior.timeline || []),
        foreshadow: Array.isArray(book.foreshadow) ? book.foreshadow : (prior.foreshadow || []),
        chapterPlans: Array.isArray(book.chapterPlans) ? book.chapterPlans : (prior.chapterPlans || []),
        notes,
        views: Number(book.views == null ? prior.views || 0 : book.views),
        likes: Number(book.likes == null ? prior.likes || 0 : book.likes),
        follows: Number(book.follows == null ? prior.follows || 0 : book.follows),
        created: prior.created || book.created || Date.now(), updated: book.updated || Date.now()
      };
    });
    return { ...original, works, drafts:workshop.drafts??original.drafts, activeId: workshop.selected || works[0]?.id || null };
  }

  const keys=[LEGACY_KEY, PROFILE_KEY, META_KEY];
  const snapshot=()=>keys.map(key=>localStorage.getItem(key));
  let baseline;
  function validate(rows) {
    if (!Array.isArray(rows)) throw Error('Invalid records');
    const ids=new Set();
    for(const r of rows) {
      if (!r || !['string','number'].includes(typeof r.id) || ['__proto__','constructor','prototype'].includes(String(r.id)) || !String(r.id).trim() || ids.has(String(r.id))) throw Error('Invalid id');
      ids.add(String(r.id));
    }
  }
  function check(raw) {
    raw.forEach((text,i)=>{
      if(text===null)return;
      const value=JSON.parse(text);
      if(!value || typeof value!=='object'||Array.isArray(value)) throw Error('Invalid storage');
      if(i===0) {
        const rows=value.works;
        validate(rows);
        for(const row of rows) if(row.chapters!=null) validate(row.chapters);
      }
    });
  }
  function read() {
    const raw=snapshot();
    if(scope()!==owner)throw Error("Account changed");
    check(raw);
    if (!baseline) baseline=raw;
    if (raw.some((v,i)=>v!==baseline[i])) throw Error('Storage changed; reload required');
    const legacy = readLegacy();
    let state = fromLegacy(legacy);
    const meta = safeParse(localStorage.getItem(META_KEY), {});
    if (meta.selectedReaderBook && state.books.some(b => b.id === meta.selectedReaderBook)) state.selectedReaderBook = meta.selectedReaderBook;
    return state;
  }

  function write(state, removal=null) {
    const written=[];
    function publish(key,value) {
      const text=JSON.stringify(value);
      localStorage.setItem(key,text);
      written.push([key,text]);
      if(localStorage.getItem(key)!==text)throw Error('Storage readback failed');
    }
    try {
      const raw=snapshot();
      if(scope()!==owner || !baseline || raw.some((v,i)=>v!==baseline[i]))return false;
      check(raw);
      validate(state.books);
      for(const b of state.books)validate(b.chapters??[]);
      const removed=[];
      for(const prior of readLegacy().works){
        const book=state.books.find(b=>String(b.id)===String(prior.id));
        if(!book){
          if(removal?.book!==String(prior.id) || removal.chapter!=null)return false;
          removed.push({work:prior,at:Date.now()});
        } else for(const c of prior.chapters||[]){
          if(book.chapters?.some(x=>String(x.id)===String(c.id)))continue;
          if(!book.chapters?.length || removal?.book!==String(prior.id)||removal.chapter!==String(c.id))return false;
          removed.push({book:prior.id,chapter:c,at:Date.now()});
        }
      }
      const existingRaw = localStorage.getItem(LEGACY_KEY);
      const existing = safeParse(existingRaw, { works: [], activeId: null });
      // Keep one recoverable pre-write snapshot. If quota prevents the snapshot,
      // do not overwrite the user's only copy of the original work database.
      if (existingRaw && !localStorage.getItem(BACKUP_KEY)) {
        try {
          localStorage.setItem(BACKUP_KEY, existingRaw);
          if (localStorage.getItem(BACKUP_KEY) !== existingRaw || scope() !== owner ||
              snapshot().some((value,i)=>value!==raw[i])) return false;
        }
        catch (_) { return false; }
      }
      const legacy = toLegacy(state, existing);
      if(removed.length) legacy.workshopTrash=[...(existing.workshopTrash||[]),...removed];
      publish(LEGACY_KEY,legacy);
      if (state.author && typeof state.author === 'object') {
        const profile = readProfile();
        if (typeof state.author.name==='string') profile.name = state.author.name;
        if (typeof state.author.attr==='string') profile.genre = state.author.attr;
        if (typeof state.author.bio==='string') profile.bio = state.author.bio;
        if (state.author.avatarLabel) profile.avatar = state.author.avatarLabel;
        if (state.author.avatar) profile.avatarImage = state.author.avatar;
        if (state.author.avatarImage) profile.avatarImage = state.author.avatarImage;
        if (state.author.bg) profile.bg = state.author.bg;
        publish(PROFILE_KEY,profile);
      }
      publish(META_KEY,{ selectedReaderBook: state.selectedReaderBook || null, bridgeVersion: 1, savedAt: Date.now() });
      // Do not delete V2: it remains a secondary recovery source until formal acceptance.
      baseline=snapshot();
      return true;
    } catch (_) {
      for(const [key,text] of written.reverse()) {
        try {
          if(localStorage.getItem(key)!==text)continue;
          const old=baseline[keys.indexOf(key)];
          if(old===null)localStorage.removeItem(key);
          else localStorage.setItem(key,old);
        } catch { baseline=null; }
      }
      return false;
    }
  }

  function returnToDesktop() {
    if (/\/novel\/[^/]*$/.test(global.location.pathname)) { global.location.href = '../index.html'; return true; }
    if (typeof global.__MAOMAO_DESKTOP_RETURN__ === 'function') { global.__MAOMAO_DESKTOP_RETURN__(); return true; }
    global.dispatchEvent(new CustomEvent('maomao:desktop-home', { detail: { source: 'novel-workshop', target: 'desktop' } }));
    if (global.parent && global.parent !== global) { global.parent.postMessage({ type: 'MAOMAO_NAVIGATE', target: 'desktop', source: 'novel-workshop' }, '*'); return true; }
    return false;
  }

  // Backups are additions only. Do not trust saved HTML or replace an existing profile.
  function planImport(payload) {
    if(payload?.format!=='MAO-NOVEL-WORKSHOP-BACKUP'||payload.version!==1)throw Error('非工坊备份');
    const input=payload.state;
    validate(input.books);
    const current=read(),ids=new Set(current.books.map(b=>b.id)),expected=baseline;
    const added=new Set();
    for(const book of input.books){
      if(typeof book.id!=='string'||typeof book.title!=='string'||!book.title.trim()||
         ['__proto__','constructor','prototype'].includes(book.id)) throw Error('作品信息异常');
      if(ids.has(book.id))continue;
      const chapters=book.chapters??[];
      validate(chapters);
      const safe=chapters.map(c=>{
        if(typeof c.title!=='string'||typeof (c.content??c.body)!=='string')throw Error('章节异常');
        const content=c.content?cleanMarkup(c.content):textToHtml(c.body);
        return {...c,id:String(c.id),content,body:htmlToText(content)};
      });
      if(!safe.length && typeof book.content!=='string')throw Error('缺少正文');
      const active=safe.find(c=>c.id===book.activeChapterId)||safe[0];
      for(const k of ['notes','people','timeline','foreshadow','chapterPlans']){
        if(book[k]!=null && !Array.isArray(book[k]))throw Error('作品附属数据异常');
      }
      current.books.push({...book,chapters:safe,activeChapterId:active?.id||null,
        content:active?.content||cleanMarkup(book.content),cover:''});
      added.add(book.id);
    }
    for(const c of input.comments||[]){
      if(added.has(c.bookId) && typeof c.text==='string')current.comments.push(c);
    }
    if(!current.selected)current.selected=current.books[0]?.id;
    return {count:added.size,apply:()=>baseline===expected && added.size>0 && write(current)};
  }
  global.NovelWorkshopBridge = { read, write, cleanMarkup, planImport, returnToDesktop, keys: { legacy: LEGACY_KEY, profile: PROFILE_KEY, preview: V2_KEY, backup: BACKUP_KEY } };
})(window);
