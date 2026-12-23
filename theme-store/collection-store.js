/* Collection metadata only. Appearance remains owned by ChatBeauty and WallpaperStore. */
(function (global) {
  'use strict';
  const KEY = 'maomao_market_collection_v1';
  const scopes = Object.freeze({theme:'整套聊天主题',bubbles:'聊天气泡',list:'聊天首页',wallpaper:'桌面壁纸',layout:'桌面布局与组件',icons:'桌面图标套装',font:'字体'});
  const keys = {list:'maomao_chat_list_theme_preset_v1',layout:'ds_layout_v14'};
  const copy = value => JSON.parse(JSON.stringify(value));
  const scriptSource=global.document?.currentScript?.src;
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const object=v=>v&&typeof v==='object'&&!Array.isArray(v);
  function account(){const a=global.__MAO_ACCOUNT_SCOPE__;if(!a||a.ready!==true||typeof a.accountId!=='string'||!/^MAO-[A-Z0-9]{12,24}$/.test(a.accountId))throw Error('账号尚未就绪');return {scope:a,id:a.accountId};}
  function guard(a){const s=global.__MAO_ACCOUNT_SCOPE__;if(!s||s!==a.scope||!s.ready||s.accountId!==a.id)throw Error('账号已切换，已停止应用搭配');}
  let desktopLoader;
  function desktopApi(){
    if(global.MaoThemeDesktopAssets?.prepareLegacyApply)return Promise.resolve(global.MaoThemeDesktopAssets);
    if(!desktopLoader)desktopLoader=new Promise((resolve,reject)=>{
      const doc=global.document;if(!doc||!scriptSource){reject(Error('桌面搭配存储不可用'));return;}
      const url=new URL('../shared/js/theme-package-desktop-assets.js',scriptSource),rev=doc.querySelector('meta[name="mao-build-release"]');
      if(rev?.content)url.searchParams.set('mao_rev',rev.content);
      const el=doc.createElement('script');el.src=url.href;el.onload=()=>global.MaoThemeDesktopAssets?.prepareLegacyApply?resolve(global.MaoThemeDesktopAssets):reject(Error('桌面搭配存储未准备好'));
      el.onerror=()=>{el.remove();reject(Error('桌面搭配存储加载失败'));};doc.head.appendChild(el);
    }).catch(e=>{desktopLoader=null;throw e;});
    return desktopLoader;
  }
  // Share the desktop icon manager's saved preset format; never put image data in localStorage.
  const ICON_PRESETS_KEY='home_icon_presets_v1';
  const ICON_ACTIVE_KEY='home_icon_active_preset_v1';
  const ICON_IMAGE_PREFIX='home_icon_img_';
  function iconPresets(){
    let items;
    try {items=JSON.parse(global.localStorage.getItem(ICON_PRESETS_KEY)||'[]');}
    catch {throw Error('图标套装列表无法读取，请先在图标设置中检查');}
    if(!Array.isArray(items))throw Error('图标套装数据无效');
    return items;
  }
  async function currentIconImages(){
    if(!global.MAOMAOWallpaperStore?.getByKey)throw Error('桌面图标图片存储不可用');
    const a=account(),api=await desktopApi();guard(a);
    const apps=adapterValue(await api.listApps());guard(a);
    const rows=await Promise.all(apps.map(async ({id:appId})=>({appId,image:await global.MAOMAOWallpaperStore.getByKey(ICON_IMAGE_PREFIX+appId)||''})));
    guard(a);return rows;
  }
  async function captureIcons(){
    const presetId=global.localStorage.getItem(ICON_ACTIVE_KEY)||'';
    if(presetId){
      const preset=iconPresets().find(item=>item?.id===presetId);
      if(!preset)throw Error('正在使用的图标套装已不存在，请到图标设置重新保存');
      return {presetId};
    }
    if((await currentIconImages()).some(item=>!!item.image))throw Error('请先到「桌面图标」保存当前图标套装，再保存商城搭配');
    return {presetId:''};
  }
  // Read only the saved icon metadata here; the desktop CAS adapter resolves
  // exact source and target records in one guarded IDB snapshot.
  function iconPlan(record,presetsRaw){
    if(!record||typeof record.presetId!=='string')throw Error('图标搭配数据不完整');
    const presetId=record.presetId;let ids=[];
    if(presetId){
      let presets;try{presets=JSON.parse(presetsRaw||'[]');}catch{throw Error('图标套装列表无法读取，请先在图标设置中检查');}
      const preset=Array.isArray(presets)&&presets.find(item=>item?.id===presetId);
      if(!preset||!Array.isArray(preset.appIds)||preset.appIds.some(id=>typeof id!=='string'||!/^app_[a-z0-9_-]{1,64}$/.test(id)))throw Error('图标套装已删除或结构无效，请到桌面图标确认');
      ids=preset.appIds;
    }
    return {presetId,appIds:[...new Set(ids)]};
  }
  function read() {
    const raw = global.localStorage.getItem(KEY);
    if (!raw) return {v:1,favorites:[],outfits:[],creations:[]};
    const value = JSON.parse(raw);
    if (value.v!==1 || !['favorites','outfits','creations'].every(k=>Array.isArray(value[k]))) throw Error('收藏数据无法读取，请先备份，不会覆盖原记录');
    return value;
  }
  function mutate(fn) {
    const value=read(); fn(value);
    const json=JSON.stringify(value);
    if(json.length>180000) throw Error('搭配记录较多，请先整理已有方案');
    global.localStorage.setItem(KEY,json);
    if(global.localStorage.getItem(KEY)!==json)throw Error('保存未完成，请检查存储空间');
    return value;
  }
  function name(value) { value=String(value||'').trim(); if(!value||value.length>40)throw Error('名称请填写 1–40 个字'); return value; }
  function id(){return 'm_'+Date.now().toString(36)+'_'+global.crypto.randomUUID();}
  function bubbleData(scope){
    const resolved=global.MaoBubbleStyle?.draft(scope==='global'?'global':'role',scope==='global'?'':scope)||global.ChatBeauty.resolve(scope==='global'?null:scope), result={};
    Object.keys(global.ChatBeauty.getDefaults()).filter(k=>!['themePreset','chatBg','chatBgDim','redPacketImage','transferImage'].includes(k)&&!/^avatar/i.test(k)).forEach(k=>{result[k]=resolved[k];});
    // Bubble backgrounds are styling; scene backgrounds and avatar settings are deliberately excluded.
    ['myBubbleBg','partnerBubbleBg'].forEach(k=>result[k]=resolved[k]);
    return result;
  }
  function selection(selected){
    if(!Array.isArray(selected)||!selected.length||selected.some(s=>!Object.hasOwn(scopes,s)))throw Error('请选择有效的应用范围');
    return [...new Set(selected)];
  }
  const THEME_IDS=Object.freeze(['default','wechat','imessage','qq','silver-butterfly','atmosphere']);
  function roleIds(){
    let roles;
    try{roles=JSON.parse(global.localStorage.getItem('ai_custom_characters')||'[]');}catch{return [];}
    if(!Array.isArray(roles))return [];
    return roles.filter(r=>r&&r.id!=null).map(r=>String(r.id));
  }
  function isValidScope(scope){return scope==='global'||roleIds().includes(String(scope));}
  const BUBBLE_KEY='beauty_v21_bubble_optin_v1',GLOBAL_BUBBLE='beauty_chat_global_v1';
  const roleBubble=id=>id==='global'?GLOBAL_BUBBLE:'beauty_chat_'+id;
  function assertRaw(raw,a){guard(a);for(const [key,value] of raw)if(global.localStorage.getItem(key)!==value)throw Error('其他窗口已更改搭配相关设置，请重新应用');guard(a);}
  function savedBubble(raw,strict){
    if(raw===null)return {v:1,vars:{}};
    try{const v=JSON.parse(raw);if(!object(v)||v.v!==1||!object(v.vars))throw Error();return v;}
    catch{if(strict)throw Error('气泡原配置无法读取，未覆盖原记录');return {v:1,vars:{}};}
  }
  function prepareLocal(data,selected,target,a){
    const raw=new Map(),changes=new Map(),desktop={};let bubbleTarget=null;
    function read(k){if(!raw.has(k)){guard(a);raw.set(k,global.localStorage.getItem(k));}return raw.get(k);}
    function set(k,v){read(k);if(v!=null&&typeof v!=='string')throw Error('搭配字段无效：'+k);changes.set(k,v??null);}
    for(const s of selected){
      if(s==='theme'){
        if(typeof data.theme!=='string'||!THEME_IDS.includes(data.theme))throw Error('搭配主题已失效，请重新保存方案');
        // Archive V19's real theme setter is intentionally a no-op for default.
        if(data.theme!=='default')throw Error('主题应用失败');
      }else if(s==='bubbles'){
        if(!object(data.bubbles)||!object(data.bubbles.vars))throw Error('气泡搭配数据不完整');
        const source=String(data.bubbles.scope||'global');
        read('ai_custom_characters');
        if(!isValidScope(source))throw Error('气泡来源角色已不存在，无法安全应用');
        if(!isValidScope(target))throw Error('目标气泡作用域无效，请重新选择');
        const draft=data.bubbles.vars,defaults=global.ChatBeauty.getDefaults();
        for(const k of Object.keys(draft))if(!own(defaults,k))throw Error('气泡含有无法识别的设置项');
        const oldKey=roleBubble(target),oldRaw=read(oldKey);
        read(GLOBAL_BUBBLE);
        const api=global.MaoBubbleStyle;
        if(api){
          const type=target==='global'?'global':'role',id=target==='global'?'':target,typedRaw=read(BUBBLE_KEY);
          const prepared=api.prepareDraft(type,id,draft);
          if(!prepared)throw Error('气泡参数无法安全应用');
          const cfg=savedBubble(oldRaw,true),legacy=Object.keys(draft).filter(k=>!own(prepared.values,k)&&!own(prepared.extras,k)&&!['myBubbleRadius','myBubbleRadiusSize','partnerBubbleRadius','partnerBubbleRadiusSize','themePreset'].includes(k));
          if(legacy.length){for(const k of legacy){if(draft[k]===null)delete cfg.vars[k];else cfg.vars[k]=draft[k];}cfg.updatedAt=Date.now();set(oldKey,JSON.stringify(cfg));}
          // The real prepareDraft already validates the full typed store. Preserve
          // unrelated rows/legacy data as-is instead of normalizing the entire map.
          const typed=typedRaw===null?{v:1,entries:[]}:JSON.parse(typedRaw);
          typed.entries=typed.entries.filter(row=>row.type!==type||row.id!==id);
          typed.entries.push({type,id,values:prepared.values,extras:prepared.extras});
          bubbleTarget={type,id};
          set(BUBBLE_KEY,JSON.stringify(typed));
        }else{
          const cfg=savedBubble(oldRaw,true);
          for(const k of Object.keys(draft)){if(draft[k]===null)delete cfg.vars[k];else cfg.vars[k]=draft[k];}
          cfg.updatedAt=Date.now();set(oldKey,JSON.stringify(cfg));
        }
      }else if(s==='wallpaper'){
        const image=data.wallpaper;
        if(image&&typeof image==='object'){if(typeof image.key!=='string'||!image.key)throw Error('搭配壁纸已缺失');}
        else if(image!=null&&typeof image!=='string')throw Error('壁纸搭配数据无效');
        desktop.wallpaper=image??null;
      }else if(s==='icons'){
        desktop.icons=iconPlan(data.icons,read(ICON_PRESETS_KEY));
      }else if(s==='font'){
        if(!object(data.font))throw Error('字体搭配数据无效');
        set('active_font_preset_id',data.font.id);set('custom_font_url',data.font.url);
      }else set(keys[s],data[s]);
    }
    for(const [k,v] of changes)if(v===raw.get(k))changes.delete(k);
    assertRaw(raw,a);return {raw,changes,desktop,bubbleTarget};
  }
  function adapterValue(result){if(!result?.ok)throw Error(result?.error||'桌面搭配应用失败');return result.value;}
  async function prepareOutfit(item,selected,bubbleTarget,a){
    guard(a);selected=selection(selected);
    if(!item||!Array.isArray(item.scopes)||selected.some(s=>!item.scopes.includes(s)))throw Error('方案没有包含此范围');
    const data=item.data||{},local=prepareLocal(data,selected,bubbleTarget,a);
    let api=null,desktopToken=null;
    if(Object.keys(local.desktop).length){
      api=await desktopApi();guard(a);assertRaw(local.raw,a);
      desktopToken=adapterValue(await api.prepareLegacyApply(local.desktop));guard(a);
    }
    assertRaw(local.raw,a);return {local,api,desktopToken};
  }
  // Public compatibility check remains read-only; no wallpaper migration.
  async function preflightApply(item,selected,bubbleTarget){
    const a=account(),target=String(bubbleTarget||item?.data?.bubbles?.scope||'global');
    await prepareOutfit(copy(item),selected,target,a);
  }
  async function capture(selected,scope){
    selected=selection(selected);const data={};
    for(const s of selected){
      if(s==='theme')data.theme=global.ChatBeauty.getThemePreset();
      else if(s==='bubbles')data.bubbles={scope:scope||'global',vars:bubbleData(scope||'global')};
      else if(s==='wallpaper')data.wallpaper=await global.MAOMAOWallpaperStore.get();
      else if(s==='icons')data.icons=await captureIcons();
      else if(s==='font')data.font={id:global.localStorage.getItem('active_font_preset_id'),url:global.localStorage.getItem('custom_font_url')};
      else data[s]=global.localStorage.getItem(keys[s]);
    }return data;
  }
  async function saveOutfit(label,selected,scope){
    const item={id:id(),name:name(label),createdAt:Date.now(),scopes:selection(selected)};
    item.data=await capture(item.scopes,scope);
    if(/data:image\//.test(JSON.stringify(item.data.bubbles||{}))) throw Error('气泡含有嵌入图片，请先在聊天美化中保存素材预设；搭配暂不能复制这类图片');
    if(item.data.wallpaper){
      const imageKey='market_outfit_wallpaper_'+item.id;
      await global.MAOMAOWallpaperStore.saveByKey(imageKey,item.data.wallpaper,{requireIDB:true});
      item.data.wallpaper={key:imageKey};
    }
    try {mutate(v=>v.outfits.push(item));} catch(error){if(item.data.wallpaper?.key)await global.MAOMAOWallpaperStore.removeByKey(item.data.wallpaper.key).catch(()=>{});throw error;}
    return copy(item);
  }
  function write(key,value){if(value==null)global.localStorage.removeItem(key);else global.localStorage.setItem(key,value);if(global.localStorage.getItem(key)!==(value==null?null:value))throw Error('设置未能保存');}
  function undoBubbleRow(row,now,a){
    try{
      const target=row.bubbleTarget;if(!target||now===null)return false;
      function parse(raw){const v=raw===null?{v:1,entries:[]}:JSON.parse(raw);if(!object(v)||v.v!==1||!Array.isArray(v.entries))throw Error();return v;}
      const before=parse(row.before),after=parse(row.next),current=parse(now);
      const matches=x=>x&&x.type===target.type&&x.id===target.id;
      const get=v=>{const rows=v.entries.filter(matches);if(rows.length>1)throw Error();return rows[0]||null;};
      const old=get(before),ours=get(after),actual=get(current);
      if(JSON.stringify(actual)===JSON.stringify(old))return true;
      if(!ours||JSON.stringify(actual)!==JSON.stringify(ours))return false;
      // An unrelated scope may have changed in the same shared JSON map. Restore
      // just the row still equal to this attempt, preserving the external rows.
      const i=current.entries.findIndex(matches);
      if(old)current.entries[i]=old;else current.entries.splice(i,1);
      guard(a);if(global.localStorage.getItem(row.key)!==now)return false;
      write(row.key,JSON.stringify(current));guard(a);return true;
    }catch(_){return false;}
  }
  let busy=false;
  async function applyOutfit(item,selected,options){
    if(busy)throw Error('正在应用，请稍候');
    const a=account();options=options||{};selected=selection(selected);
    const stable=copy(item),target=String(options.bubbleTarget||stable.data?.bubbles?.scope||'global');
    busy=true;let plan=null,attempted=false,journal=[];
    try {
      plan=await prepareOutfit(stable,selected,target,a);guard(a);
      const {local,api,desktopToken}=plan;
      assertRaw(local.raw,a);
      if(desktopToken){attempted=true;adapterValue(await api.commitApply(desktopToken));guard(a);}
      assertRaw(local.raw,a);
      const expected=new Map(local.raw);
      for(const [key,next] of local.changes){
        guard(a);assertRaw(expected,a);
        // Record only actual selected writes, with the exact value this attempt owns.
        journal.push({key,before:local.raw.get(key),next,bubbleTarget:key===BUBBLE_KEY?local.bubbleTarget:null});
        write(key,next);guard(a);expected.set(key,next);
      }
      assertRaw(expected,a);
      if(desktopToken){adapterValue(await api.verifyApply(desktopToken,'after'));guard(a);assertRaw(expected,a);}
    }catch(error){
      let recovered=true;
      // LS writes followed the desktop transaction: compensate in reverse order.
      for(const row of journal.slice().reverse()){
        try{guard(a);const now=global.localStorage.getItem(row.key);
          if(now===row.before)continue;
          if(now!==row.next){if(!undoBubbleRow(row,now,a))recovered=false;continue;} // Never overwrite a concurrent update.
          write(row.key,row.before);guard(a);
        }catch(_){recovered=false;}
      }
      if(attempted&&plan?.desktopToken){
        try{guard(a);if(!(await plan.api.rollbackApply(plan.desktopToken)).ok)recovered=false;guard(a);}catch(_){recovered=false;}
      }
      if(!recovered)throw Error('应用未完成；部分设置已被其他窗口更改或无法安全恢复，保留外部新值，请检查当前外观。'+(error?.message||''));
      throw error;
    }finally{busy=false;}
    guard(a);
    if(plan.desktopToken)plan.api.notifyApply(plan.desktopToken);
    if(selected.includes('bubbles'))global.dispatchEvent(new CustomEvent('mao:bubble-optin-change'));
    global.dispatchEvent(new CustomEvent('maomao:chat-theme-change'));
    global.dispatchEvent(new CustomEvent('maomao:chat-list-theme-change'));
  }
  async function addCreation(label,dataUrl){
    if(!/^data:image\/(png|jpeg|webp);base64,/.test(dataUrl))throw Error('请上传 PNG、JPEG 或 WebP 图片');
    const item={id:id(),name:name(label),createdAt:Date.now()};item.key='market_creation_'+item.id;
    await global.MAOMAOWallpaperStore.saveByKey(item.key,dataUrl,{requireIDB:true});
    try{mutate(v=>v.creations.push(item));}catch(error){await global.MAOMAOWallpaperStore.removeByKey(item.key).catch(()=>{});throw error;}return item;
  }
  async function editOutfit(itemId,label,selected,scope,recapture){
    const old=read().outfits.find(x=>x.id===itemId);if(!old)throw Error('搭配已不存在');
    selected=selection(selected);const item={...copy(old),name:name(label),scopes:selected,updatedAt:Date.now()};
    let imageKey='';
    if(recapture){
      item.data=await capture(selected,scope||old.data.bubbles?.scope||'global');
      if(/data:image\//.test(JSON.stringify(item.data.bubbles||{})))throw Error('当前气泡含有嵌入图片，请先在聊天美化中保存素材预设');
      if(item.data.wallpaper){imageKey='market_outfit_wallpaper_'+id();await global.MAOMAOWallpaperStore.saveByKey(imageKey,item.data.wallpaper,{requireIDB:true});item.data.wallpaper={key:imageKey};}
    }else{
      if(selected.some(s=>!old.scopes.includes(s)))throw Error('新增范围请使用“用当前外观更新”');
      item.data=Object.fromEntries(selected.map(s=>[s,item.data[s]]));
    }
    try{mutate(v=>{const i=v.outfits.findIndex(x=>x.id===itemId);if(i<0)throw Error('搭配已不存在');v.outfits[i]=item;});}catch(error){if(imageKey)await global.MAOMAOWallpaperStore.removeByKey(imageKey).catch(()=>{});throw error;}
    return copy(item);
  }
  function rename(type,itemId,label){mutate(v=>{const item=v[type].find(x=>x.id===itemId);if(!item)throw Error('记录不存在');item.name=name(label);});}
  function remove(type,itemId){
    // Keep referenced image bytes for backup/recovery. Removing metadata never clears active appearance.
    mutate(v=>{v[type]=v[type].filter(x=>x.id!==itemId);});
  }
  global.MAOMAOMarketCollection=Object.freeze({read,scopes,capture,saveOutfit,applyOutfit,preflightApply,addCreation,editOutfit,rename,remove,
    favorite(itemId){return mutate(v=>{const i=v.favorites.indexOf(itemId);if(i<0)v.favorites.push(itemId);else v.favorites.splice(i,1);});}});
})(window);
