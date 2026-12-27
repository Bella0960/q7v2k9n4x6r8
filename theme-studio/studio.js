/* Mobile-first workbench: drafts are never persisted until Apply. */
(function () {
  'use strict';
  var api = window.MAOMAOThemeStudio;
  var BUBBLE = [
    ['myBubbleBg','我的气泡颜色','color','#111111',null,null,'','我的气泡'],
    ['myBubbleColor','我的文字颜色','color','#FFFFFF',null,null,'','我的气泡'],
    ['myBubbleFontSize','我的文字字号','number',12,9,22,'px','我的气泡'],
    ['myBubbleRadiusSize','我的气泡圆角','number',15,0,35,'px','我的气泡'],
    ['myBubblePadding','我的气泡内边距','number',10,4,28,'px','我的气泡'],
    ['myBubbleTailSize','我的气泡尾巴','number',0,0,16,'px','我的气泡'],
    ['myBubbleBorderColor','我的气泡描边','color','#111111',null,null,'','我的气泡'],
    ['myBubbleBorderWidth','我的描边粗细','number',0,0,5,'px','我的气泡'],
    ['myBubbleOpacity','我的气泡透明度','number',100,0,100,'%','我的气泡'],
    ['partnerBubbleBg','对方气泡颜色','color','#FFFFFF',null,null,'','对方气泡'],
    ['partnerBubbleColor','对方文字颜色','color','#111111',null,null,'','对方气泡'],
    ['partnerBubbleFontSize','对方文字字号','number',12,9,22,'px','对方气泡'],
    ['partnerBubbleRadiusSize','对方气泡圆角','number',15,0,35,'px','对方气泡'],
    ['partnerBubblePadding','对方气泡内边距','number',10,4,28,'px','对方气泡'],
    ['partnerBubbleTailSize','对方气泡尾巴','number',0,0,16,'px','对方气泡'],
    ['partnerBubbleBorderColor','对方气泡描边','color','#DADAE0',null,null,'','对方气泡'],
    ['partnerBubbleBorderWidth','对方描边粗细','number',1,0,5,'px','对方气泡'],
    ['partnerBubbleOpacity','对方气泡透明度','number',100,0,100,'%','对方气泡'],
    ['bubbleMaxWidth','气泡最大宽度','number',86,45,95,'%','整体布局'],
    ['bubbleGap','气泡上下间距','number',13,0,40,'px','整体布局'],
    ['avatarSize','头像大小','number',30,20,54,'px','整体布局'],
    ['avatarRadius','头像圆角','number',50,0,50,'%','整体布局']
  ];
  var LIST = [
    ['headerBg','顶部背景','标题与封面'],
    ['headerText','顶部标题颜色','标题与封面'],
    ['headerSubText','旧版副标题颜色（当前不展示）','旧版保留参数'],
    ['navTextSize','导航文字字号','标题与封面'],
    ['headerTitleSize','旧版标题字号（当前不展示）','旧版保留参数'],
    ['coverOpacity','封面显示浓度','标题与封面'],
    ['coverPosition','封面上下位置','标题与封面'],
    ['stageBg','卡片底纸颜色','主页结构'],
    ['listBg','列表底色','主页结构'],
    ['musicBg','旧版音乐舱背景（当前不展示）','旧版保留参数'],
    ['musicText','旧版歌曲标题颜色（当前不展示）','旧版保留参数'],
    ['itemBg','聊天卡片背景','聊天卡片'],
    ['itemRadius','聊天卡片圆角','聊天卡片'],
    ['itemGap','卡片之间距离','聊天卡片'],
    ['itemPadding','卡片内边距','聊天卡片'],
    ['itemBorderWidth','卡片描边宽度','聊天卡片'],
    ['itemBorderColor','卡片描边颜色','聊天卡片'],
    ['avatarRadius','头像圆角','头像与文字'],
    ['avatarSize','头像尺寸','头像与文字'],
    ['textColor','昵称颜色','头像与文字'],
    ['nameAlign','昵称位置','头像与文字'],
    ['titleSize','昵称字号','头像与文字'],
    ['previewColor','消息摘要颜色','头像与文字'],
    ['previewSize','消息摘要字号','头像与文字'],
    ['timeColor','时间文字颜色','头像与文字']
  ];
  var HOME_EXTRA=[
    ['navChats','聊天','标题与封面','导航文案'],['navContacts','联系人','标题与封面','导航文案'],['navMoments','动态','标题与封面','导航文案'],['navMe','我的','标题与封面','导航文案'],
    ['actionSearch','搜索','标题与封面','导航文案'],['actionAdd','添加','标题与封面','导航文案'],
    ['coverPlace','地点','标题与封面','封面文案'],['coverCoordinate','坐标','标题与封面','封面文案'],['coverDate','日期','标题与封面','封面文案'],['coverQuote','引文','标题与封面','封面文案'],
    ['desktopLabel','返回桌面文案','主页结构'],['listStructure','列表样式','主页结构'],['indexRail','左侧索引线和标记','主页结构'],['portraitId','头像编号与短线','主页结构'],
    ['dividerStyle','行分割线','聊天卡片'],['avatarSide','头像位置','头像与文字','排列细节'],['textFlow','昵称与摘要顺序','头像与文字','排列细节'],['summaryAlign','摘要对齐','头像与文字','排列细节'],['timePosition','时间位置','头像与文字','排列细节']
  ];
  var nestedGroups=Object.fromEntries(HOME_EXTRA.filter(function(p){return p[3];}).map(function(p){return [p[0],p[3]];}));
  LIST=LIST.concat(HOME_EXTRA.map(function(p){return p.slice(0,3);}));
  var DETAIL = [
    ['headerBg','顶部背景','顶部栏'],
    ['headerText','角色名称颜色','顶部栏'],
    ['nameAlign','角色名称位置','顶部栏'],
    ['headerSize','角色名称字号','顶部栏'],
    ['headerHeight','顶部栏高度','顶部栏'],
    ['chatBg','对话背景颜色','消息区域'],
    ['chatPadding','消息两侧留白','消息区域'],
    ['chatImagePosition','聊天背景上下位置','消息区域'],
    ['dateColor','时间戳颜色','消息区域'],
    ['composerBg','底部输入栏背景','底部输入'],
    ['composerPadding','输入栏两侧间距','底部输入'],
    ['inputBg','输入框背景','底部输入'],
    ['inputText','输入框提示颜色','底部输入'],
    ['inputRadius','输入框圆角','底部输入'],
    ['sendBg','发送文字颜色','底部输入']
  ];
  var state = api.read();
  var drafts = { list: api.clean('list',state.list), detail: api.clean('detail',state.detail), bubble: {} };
  // The approved native R21 has a flat text stream, no filled bubble by default.
  // For new, never-saved workbench drafts only, derive the initial editor colors
  // from that route. Existing saved configurations and imports remain intact.
  var modern=document.documentElement.dataset.workbenchV2==='1';
  function detailDraft(saved){
    var result=api.clean('detail',saved.detail);
    if(modern&&!saved.updatedAt&&!saved.enabled.detail&&!saved.liveEnabled.detail){
      Object.assign(result,{headerBg:'#F7F7F7',headerText:'#111111',headerSize:16,chatBg:'#F7F7F7',
        composerBg:'#F7F7F7',inputBg:'#F7F7F7',inputRadius:0,inputText:'#B7B7B7',
        sendBg:'#777777',dateColor:'#A0A0A0',chatPadding:25,composerPadding:22,headerHeight:55});
    }
    return result;
  }
  drafts.detail=detailDraft(state);
  var baseSnapshots={list:JSON.stringify(drafts.list),detail:JSON.stringify(drafts.detail)};
  var tab = 'list', scope = 'global', noticeTimer, chosenImageSlot = null;
  var photoLeases = Object.create(null), previewAway=false;
  var bubbleDraftChanged=false,codeInput=null;
  var imageFields = {list:[['coverImage','聊天主页封面','封面图片'],['listImage','聊天卡片底纸','列表图片']], detail:[['chatImage','聊天背景图','背景图片']]};
  var $ = function (id) { return document.getElementById(id); };
  function toast(message) {
    var el = $('notice');
    el.textContent = message; el.classList.add('show');
    clearTimeout(noticeTimer); noticeTimer = setTimeout(function(){el.classList.remove('show');},2600);
  }
  function bubbleValue(field, input) {
    var fallback=field[3], value=input && input[field[0]];
    if (field[2]==='color') return typeof value==='string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
    if (value === null || value === '' || !Number.isFinite(Number(value))) return fallback;
    return Math.min(field[5],Math.max(field[4],Number(value)));
  }
  function cleanBubble(raw) {
    var obj={}; BUBBLE.forEach(function(field){obj[field[0]]=bubbleValue(field,raw);}); return obj;
  }
  function hasAppliedBubbleStyle(){
    var style=window.MaoBubbleStyle,type=scope==='global'?'global':'role',id=scope==='global'?'':scope;
    return !!(style?.resolve(type,id)||style?.canRestore(type,id)||(type==='role'&&style?.canRestore('global','')));
  }
  function loadBubble() {
    var beauty=window.ChatBeauty;
    var config=window.MaoBubbleStyle?.draft(scope==='global'?'global':'role',scope==='global'?'':scope)||(beauty && beauty.resolve ? beauty.resolve(scope==='global'?null:scope) : {});
    drafts.bubble=cleanBubble(config);
    bubbleDraftChanged=false;
    // The unsigned legacy defaults are black and white, but native Archive R21
    // displays text, not a filled bubble. Initialize only an unstyled editor
    // draft from that signed route; existing explicit styles and storage stay.
    if(modern&&!hasAppliedBubbleStyle())Object.assign(drafts.bubble,{
      myBubbleBg:'#F7F7F7',partnerBubbleBg:'#F7F7F7',
      myBubbleColor:'#666666',partnerBubbleColor:'#333333',
      myBubbleOpacity:0,partnerBubbleOpacity:0,myBubbleRadiusSize:0,partnerBubbleRadiusSize:0,
      myBubbleBorderWidth:0,partnerBubbleBorderWidth:0,myBubbleFontSize:14,partnerBubbleFontSize:14,
      myBubblePadding:4,partnerBubblePadding:4,myBubbleTailSize:0,partnerBubbleTailSize:0,bubbleGap:30
    });
  }
  function fieldsFor(group) {
    if(group==='bubble')return BUBBLE;
    var pairs=(group==='list'?LIST:DETAIL).concat(api.EXTENSION_FIELDS[group]||[]);
    return pairs.filter(function(pair){
      var spec=api.SPECS[group][pair[0]];return spec&&spec[0]!=='asset'&&!['headerSubText','headerTitleSize','musicBg','musicText'].includes(pair[0]);
    }).map(function(pair){
      var spec=api.SPECS[group][pair[0]];
      var unit=pair[3]||(pair[0]==='avatarRadius'||pair[0]==='coverPosition'||
        pair[0]==='coverOpacity'||pair[0]==='chatImagePosition'?'%':spec[0]==='number'?'px':'');
      return [pair[0],pair[1],spec[0],spec[1],spec[2],spec[3],unit,pair[2]];
    });
  }
  var sectionState=Object.create(null);
  function drawFields() {
    var editor=$('editorFields'),groupTab=tab,previousTab=editor.dataset.tab;
    if(previousTab&&sectionState[previousTab])editor.querySelectorAll('.field-folder').forEach(function(section){sectionState[previousTab][section.dataset.section]=section.open;});
    editor.dataset.tab=groupTab;
    if(window.MaoWorkbenchSlider)editor.querySelectorAll('input[type=range]').forEach(function(input){window.MaoWorkbenchSlider.cancel(input);});
    window.MaoUnifiedSkin?.unmountFields();editor.replaceChildren();
    var groups=new Map(),subgroups=new Map(),opened=sectionState[groupTab]||(sectionState[groupTab]=Object.create(null));
    fieldsFor(tab).forEach(function(field){
      var title=field[7]||'基础设置';
      var group=groups.get(title);
      if(!group){
        var section=document.createElement('details');section.className='field-folder';section.dataset.section=title;
        var summary=document.createElement('summary');summary.className='field-section';
        var number=document.createElement('span');number.className='field-section-index';number.textContent=String(groups.size+1).padStart(2,'0');
        var name=document.createElement('span');name.className='field-section-name';name.textContent=title;
        summary.append(number,name);section.append(summary);
        group=document.createElement('div');group.className='field-folder-grid';section.append(group);groups.set(title,group);
        section.open=Object.hasOwn(opened,title)?opened[title]:(!modern&&groups.size===1);opened[title]=section.open;
        section.addEventListener('toggle',function(){if(section.isConnected)opened[title]=section.open;});
        editor.append(section);
      }
      var nested=groupTab==='list'&&nestedGroups[field[0]];
      if(nested){
        if(!subgroups.has(nested)){
          var extra=document.createElement('section');extra.className='field-subfolder';
          var sum=document.createElement('button');sum.type='button';sum.className='field-subtoggle';sum.textContent=nested;extra.append(sum);
          var items=document.createElement('div');items.className='field-subgrid';extra.append(items);group.append(extra);subgroups.set(nested,items);
          items.id='home-extra-'+field[0];sum.setAttribute('aria-controls',items.id);items.hidden=!opened['sub:'+nested];sum.setAttribute('aria-expanded',String(!items.hidden));sum.addEventListener('click',function(){items.hidden=!items.hidden;sum.setAttribute('aria-expanded',String(!items.hidden));opened['sub:'+nested]=!items.hidden;});
        }
        group=subgroups.get(nested);
      }
      var wrap=document.createElement('div');wrap.className='field';wrap.dataset.fieldType=field[2];
      var label=document.createElement('label');label.htmlFor='edit-'+field[0];label.textContent=field[1];
      var output=document.createElement('output');label.appendChild(output);
      var input=document.createElement(field[2]==='choice'?'select':'input');input.id='edit-'+field[0];
      input.dataset.key=field[0];
      var labels={left:'靠左',center:'居中',right:'靠右',inherit:'沿用现有方案',archive:'原稿直列',flat:'简洁直列',card:'独立卡片',show:'显示',hide:'隐藏',nameFirst:'昵称在上',summaryFirst:'摘要在上',nameLeft:'昵称在左',summaryLeft:'摘要在左',inline:'跟随昵称',leading:'行首',trailing:'行末',below:'另起一行',auto:'跟随样式',none:'无',solid:'实线',dashed:'虚线',dotted:'点线'};
      if(field[2]==='choice'){field[4].forEach(function(value){var option=document.createElement('option');option.value=value;option.textContent=labels[value]||value;input.append(option);});}
      else if(field[2]==='label'){input.type='text';input.maxLength=field[4];input.placeholder=api.HOME_LABELS[field[0]][0];input.autocomplete='off';}
      else input.type=field[2]==='color'?'color':'range';
      if(field[2]==='number'){input.min=field[4];input.max=field[5];input.step='1';}
      input.value=String(drafts[groupTab][field[0]]); output.textContent=field[2]==='label'?'':field[2]==='choice'?labels[input.value]:input.value+(field[6]||'');
      var choiceStrip=null;
      input.addEventListener(field[2]==='choice'?'change':'input',function(){
        var value=field[2]==='color'||field[2]==='choice'?input.value:Number(input.value);
        if(field[2]==='label'){
          value=api.labelValue(field[0],input.value);
          input.setCustomValidity(value===null?'仅支持普通文字，不支持网址或代码。':'');
          if(value===null){output.textContent='仅支持普通文字';return;}
        }
        drafts[groupTab][field[0]]=value;if(groupTab==='bubble')bubbleDraftChanged=true;output.textContent=field[2]==='choice'?labels[value]:input.value+(field[6]||'');
        if(choiceStrip)choiceStrip.querySelectorAll('button').forEach(function(button){button.setAttribute('aria-pressed',String(button.dataset.choice===value));});
        if(tab===groupTab)drawPreview();
      });
      wrap.appendChild(label);wrap.appendChild(input);
      // V2: visual alignment options drive the SAME existing select and draft.
      // No duplicate preference, different runtime, or automatic apply.
      if(document.documentElement.dataset.workbenchV2==='1'&&field[2]==='choice'&&field[0]==='nameAlign'){
        wrap.classList.add('visual-choice-field');input.classList.add('visual-choice-original');input.tabIndex=-1;input.setAttribute('aria-hidden','true');
        choiceStrip=document.createElement('div');choiceStrip.className='visual-choice-strip';choiceStrip.setAttribute('role','group');choiceStrip.setAttribute('aria-label',field[1]);
        field[4].forEach(function(value){
          var button=document.createElement('button');button.type='button';button.dataset.choice=value;button.setAttribute('aria-pressed',String(input.value===value));
          var diagram=document.createElement('span');diagram.className='align-diagram align-'+value;diagram.setAttribute('aria-hidden','true');diagram.append(document.createElement('i'),document.createElement('i'));
          var caption=document.createElement('span');caption.className='align-label';caption.textContent=labels[value]||value;
          button.append(diagram,caption);button.addEventListener('click',function(){input.value=value;input.dispatchEvent(new Event('change',{bubbles:true}));});choiceStrip.append(button);
        });
        wrap.appendChild(choiceStrip);
      }
      if(groupTab==='list'){
        var reset=document.createElement('button');reset.type='button';reset.className='home-reset';reset.textContent='恢复默认';
        reset.setAttribute('aria-label','恢复默认：'+field[1]);reset.addEventListener('click',function(){
          input.value=String(field[3]);input.dispatchEvent(new Event(field[2]==='choice'?'change':'input',{bubbles:true}));
        });wrap.append(reset);
      }
      group.appendChild(wrap);
      if(input.type==='range'&&window.MaoWorkbenchSlider)window.MaoWorkbenchSlider.install(input);
    });
    if(modern){
      var rail=$('editSectionRail');rail.hidden=false;rail.replaceChildren();
      groups.forEach(function(grid,title){
        var button=document.createElement('button');button.type='button';button.dataset.sectionTarget=title;
        button.textContent=title;button.setAttribute('aria-pressed',String(grid.parentElement.open));
        button.addEventListener('click',function(){selectEditorSection(title,true);});
        grid.parentElement.addEventListener('toggle',function(){if(grid.isConnected)button.setAttribute('aria-pressed',String(grid.parentElement.open));});
        rail.append(button);
      });
      if(tab!=='bubble'){
        var photo=document.createElement('button');photo.type='button';photo.textContent='图片素材';photo.dataset.sectionTarget='@images';photo.addEventListener('click',function(){selectEditorSection('@images',true);});rail.append(photo);
      }else{
        var decoration=document.createElement('a');decoration.textContent='头像框 / 动态';decoration.href='message-cards.html?workbench=1&from=workspace&kind=myAvatarFrame';decoration.className='edit-section-link';rail.append(decoration);
      }
    }
    window.MaoUnifiedSkin?.context(tab);
  }
  function selectEditorSection(section,exclusive){
    var editor=$('editor'),target=section==='@images'?$('imagePanel'):Array.from($('editorFields').querySelectorAll('.field-folder')).find(function(folder){return folder.dataset.section===section;});
    if(!target||target.hidden)return null;
    if(exclusive)$('editorFields').querySelectorAll('.field-folder').forEach(function(d){if(d!==target)d.open=false;});
    if(target.tagName==='DETAILS')target.open=true;
    var top=target.getBoundingClientRect().top-editor.getBoundingClientRect().top+editor.scrollTop;
    var rail=$("editSectionRail"),clearance=modern&&!rail.hidden?rail.offsetHeight:0;
    editor.scrollTop=Math.max(0,top-clearance-9);
    return target;
  }
  function cssValue(group,key) {
    var item=api.SPECS[group][key],value=drafts[group][key];
    if(item[0]==='label'){
      // Quoted data only. Encode declaration, comment and block delimiters
      // so arbitrary punctuation survives the whitelist CSS exchange grammar.
      return JSON.stringify(value).replace(/[;{}\/*]/g,function(c){return '\\u'+c.charCodeAt(0).toString(16).padStart(4,'0');});
    }
    return value+(item[0]==='number'?
      (key==='avatarRadius'||key==='coverPosition'||key==='chatImagePosition'||key==='coverOpacity'?'%':'px'):'');
  }
  function applyPhotoPreview(slot,cssName,id){
    var stage=$('previewSurface'),old=photoLeases[slot];
    if(old && old.id===id)return;
    if(old && old.asset)old.asset.revoke();
    var current={id:id||''};photoLeases[slot]=current;
    stage.style.removeProperty(cssName);
    if(!id || previewAway || document.hidden || !window.MAOMAOThemeStudioAssets)return;
    window.MAOMAOThemeStudioAssets.resolve(id).then(function(asset){
      if(photoLeases[slot]!==current||previewAway||document.hidden){if(asset)asset.revoke();return;}
      if(!asset)return;
      current.asset=asset;
      stage.style.setProperty(cssName,'url("'+asset.url.replace(/["\\]/g,'')+'")');
    });
  }
  function previewStyles() {
    var stage=$('previewSurface');
    ['list','detail'].forEach(function(group){
      Object.keys(api.SPECS[group]).forEach(function(key){
        if(['asset','label'].includes(api.SPECS[group][key][0]))return;
        var value=drafts[group][key];
        if(key==='coverOpacity')value=Number(value)/100;
        else if(key==='avatarRadius'||key==='coverPosition'||key==='chatImagePosition')value+='%';
        else if(api.SPECS[group][key][0]==='number')value+='px';
        stage.style.setProperty('--p-'+group+'-'+api.cssKey(key),value);
      });
    });
    stage.style.setProperty('--p-list-name-justify',{left:'flex-start',center:'center',right:'flex-end'}[drafts.list.nameAlign]||'flex-start');
    applyPhotoPreview('list.coverImage','--p-list-cover-image',tab==='list'?drafts.list.coverImage:'');
    applyPhotoPreview('list.listImage','--p-list-paper-image',tab==='list'?drafts.list.listImage:'');
    applyPhotoPreview('detail.chatImage','--p-detail-chat-image',tab==='list'?'':drafts.detail.chatImage);
    var bubble=drafts.bubble;
    function previewColor(hex,opacity){return 'rgba('+[1,3,5].map(function(i){return parseInt(hex.slice(i,i+2),16);}).join(',')+','+(opacity/100)+')';}
    stage.style.setProperty('--p-my-bg',previewColor(bubble.myBubbleBg,bubble.myBubbleOpacity));
    stage.style.setProperty('--p-my-text',bubble.myBubbleColor);
    stage.style.setProperty('--p-partner-bg',previewColor(bubble.partnerBubbleBg,bubble.partnerBubbleOpacity));
    stage.style.setProperty('--p-partner-text',bubble.partnerBubbleColor);
    stage.style.setProperty('--p-bubble-width',bubble.bubbleMaxWidth+'%');
    stage.style.setProperty('--p-my-radius',bubble.myBubbleRadiusSize+'px');
    stage.style.setProperty('--p-partner-radius',bubble.partnerBubbleRadiusSize+'px');
    stage.style.setProperty('--p-my-pad',(bubble.myBubblePadding-0.5)+'px '+(bubble.myBubblePadding+3)+'px');
    stage.style.setProperty('--p-partner-pad',(bubble.partnerBubblePadding-0.5)+'px '+(bubble.partnerBubblePadding+3)+'px');
    stage.style.setProperty('--p-my-tail-size',bubble.myBubbleTailSize+'px');
    stage.style.setProperty('--p-partner-tail-size',bubble.partnerBubbleTailSize+'px');
    stage.style.setProperty('--p-my-border-width',bubble.myBubbleBorderWidth+'px');
    stage.style.setProperty('--p-my-border-color',bubble.myBubbleBorderColor);
    stage.style.setProperty('--p-partner-border-width',bubble.partnerBubbleBorderWidth+'px');
    stage.style.setProperty('--p-partner-border-color',bubble.partnerBubbleBorderColor);
    stage.style.setProperty('--p-my-font-size',bubble.myBubbleFontSize+'px');
    stage.style.setProperty('--p-partner-font-size',bubble.partnerBubbleFontSize+'px');
    $('mockMessages').style.gap=bubble.bubbleGap+'px';
    document.querySelector('.mock-bubble-row.mine .mock-bubble').style.removeProperty('opacity');
    document.querySelector('.mock-bubble-row.partner .mock-bubble').style.removeProperty('opacity');
    document.querySelectorAll('.mock-bubble-avatar').forEach(function(el){
      el.style.width=(modern?bubble.avatarSize:Math.round(bubble.avatarSize*.72))+'px';
      el.style.height=(modern?bubble.avatarSize:Math.round(bubble.avatarSize*.72))+'px';
      el.style.borderRadius=bubble.avatarRadius+'%';
    });
  }
  function renderImageSlots(){
    var panel=$('imagePanel'),box=$('imageSlots');
    panel.hidden=tab==='bubble';
    box.querySelectorAll('.image-thumb').forEach(function(el){if(el._asset)el._asset.revoke();});
    box.replaceChildren();
    if(tab==='bubble')return;
    imageFields[tab].forEach(function(row){
      var key=row[0],slot=tab+'.'+key,id=drafts[tab][key];
      var wrap=document.createElement('div');wrap.className='image-slot';
      var thumb=document.createElement('div');thumb.className='image-thumb';thumb.textContent=id?'素材':'空';
      if(id && !previewAway && !document.hidden && window.MAOMAOThemeStudioAssets){
        window.MAOMAOThemeStudioAssets.resolve(id).then(function(asset){
          if(!asset)return;
          if(!thumb.isConnected||previewAway||document.hidden){asset.revoke();return;}
          var previous=thumb._asset;
          if(previous)previous.revoke();
          thumb._asset=asset;thumb.style.backgroundImage='url("'+asset.url+'")';thumb.textContent='';
        });
      }
      var copy=document.createElement('div');copy.className='image-copy';
      var name=document.createElement('b');name.textContent=row[1];
      var status=document.createElement('small');status.textContent=id?'已选择本机图片':'尚未设置，沿用当前主题';
      copy.append(name,status);
      var actions=document.createElement('div');actions.className='image-actions';
      var upload=document.createElement('button');upload.type='button';upload.textContent=id?'更换图片':'选择图片';
      upload.addEventListener('click',function(){chosenImageSlot={tab:tab,key:key};$('imageFile').click();});
      var clear=document.createElement('button');clear.type='button';clear.textContent='移除';
      clear.disabled=!id;
      clear.addEventListener('click',function(){drafts[tab][key]='';renderImageSlots();drawPreview();toast('已从草稿移除，点击应用才生效');});
      actions.append(upload,clear);wrap.append(thumb,copy,actions);box.appendChild(wrap);
    });
  }
  function drawPreview() {
    previewStyles();
    var showList=tab==='list';
    if(showList)api.homePresentation($('mockList'),drafts.list,true);
    $('mockList').hidden=!showList;$('mockDetail').hidden=showList;
    $('previewLabel').textContent=showList?'聊天主页 · 应用后效果':tab==='detail'?'聊天详情':'聊天气泡';
    // Historical mock is retained for compatibility but never shown in the new workbench.
    $('previewSwitch').hidden=true;
    $('mockNativeHeader').hidden=false;
    $('mockWechatHeader').hidden=true;
    if(modern){
      var bubbleActive=hasAppliedBubbleStyle();
      $('previewSurface').dataset.nativeMessages=String(!bubbleActive&&(tab==='detail'||(tab==='bubble'&&!bubbleDraftChanged)));
      $('previewSurface').dataset.avatarPreview=String(tab==='bubble');
      configurePreviewTargets();
    }
    window.MaoUnifiedSkin?.preview();
  }
  function configurePreviewTargets(){
    var stage=$('previewSurface');
    if(stage.dataset.directEditTab===tab)return;
    stage.dataset.directEditTab=tab;
    stage.querySelectorAll('[data-direct-edit]').forEach(function(node){
      node.removeAttribute('data-direct-edit');node.removeAttribute('data-edit-focus');node.removeAttribute('role');node.removeAttribute('tabindex');node.removeAttribute('aria-label');
    });
    var areas=tab==='list'?[['.mock-native-header','标题与封面'],['.mock-cover','@images'],['.mock-card-copy','聊天卡片'],['.mock-avatar','头像与文字'],['.mock-conversation-heading','主页结构']]:
      tab==='detail'?[['.mock-detail-header','顶部栏'],['.mock-messages','消息区域'],['.mock-composer','底部输入']]:
      [['.mock-bubble-row.mine .mock-bubble','我的气泡'],['.mock-bubble-row.partner .mock-bubble','对方气泡'],['.mock-message-date','整体布局'],['.mock-bubble-avatar','整体布局']];
    if(tab==='list')$('mockList').querySelector('.mock-home-features').removeAttribute('aria-hidden');
    areas.forEach(function(pair){stage.querySelectorAll(pair[0]).forEach(function(node){
      node.dataset.directEdit=pair[1];node.removeAttribute('aria-hidden');node.setAttribute('role','button');node.tabIndex=0;node.setAttribute('aria-label',pair[1]==='@images'?'编辑图片素材':'编辑'+pair[1]);
    });});
  }
  function openPreviewTarget(node){
    if(!node||node.closest('.wb-float-window'))return;
    var section=node.dataset.directEdit;
    var target=selectEditorSection(section,true);
    if(!target)return;
    $('previewSurface').querySelectorAll('[data-edit-focus]').forEach(function(el){el.removeAttribute('data-edit-focus');});
    node.dataset.editFocus='true';
  }
  function renderPresets() {
    var box=$('presetList');box.replaceChildren();
    var presets=state.presets.filter(function(p){return p.tab===tab;});
    if(!presets.length){var p=document.createElement('p');p.textContent='还没有保存方案';box.appendChild(p);return;}
    presets.forEach(function(p){
      var wrap=document.createElement('div');wrap.className='preset-entry';
      var use=document.createElement('button');use.type='button';use.textContent=p.name;
      use.addEventListener('click',function(){
        drafts[tab]=tab==='bubble'?cleanBubble(p.values):api.clean(tab,p.values);if(tab==='bubble')bubbleDraftChanged=true;
        drawFields();drawPreview();renderImageSlots();toast('已载入草稿，点应用后生效');
      });
      var remove=document.createElement('button');remove.type='button';remove.textContent='×';remove.className='remove';remove.setAttribute('aria-label','删除 '+p.name);
      remove.addEventListener('click',function(){
        if(!window.confirm('删除方案「'+p.name+'」？'))return;
        var next=api.read();next.presets=next.presets.filter(function(item){return item.id!==p.id;});
        next.updatedAt=Date.now();
        if(!api.save(next)){toast('删除失败，请检查存储空间');return;}
        state=api.read();renderPresets();toast('方案已删除');
      });
      wrap.appendChild(use);wrap.appendChild(remove);box.appendChild(wrap);
    });
  }
  function setTab(next) {
    if(codeInput&&next!==tab){codeInput.flush();codeInput.show('',true);exchangeStatus('仅编辑当前区域的代码，其他区域不会改变。');}
    tab=next;document.documentElement.dataset.edition=next;
    $('editionIndex').textContent=next==='list'?'01':next==='detail'?'02':'03';
    $('editionEnglish').textContent=next==='list'?'Index.':next==='detail'?'Dialogue.':'Forms.';
    $('editionChinese').textContent=next==='list'?'聊天主页':next==='detail'?'聊天详情':'聊天气泡';
    document.querySelectorAll('[data-tab]').forEach(function(btn){
      var selected=btn.dataset.tab===next;
      btn.classList.toggle('selected',selected);btn.setAttribute('aria-pressed',String(selected));
    });
    $('panelTitle').textContent=next==='list'?'聊天主页':next==='detail'?'聊天详情':'聊天气泡';
    $('panelSubtitle').textContent=next==='bubble'?'全局或角色独立':next==='list'?'封面 · 列表 · 头像 · 图片':'顶部 · 对话 · 背景 · 输入栏';
    $('bubbleScopeRow').hidden=next!=='bubble';$('studioComponentLinks').hidden=next!=='bubble';
    $('disableButton').textContent=next==='bubble'?'清除气泡覆盖':'停用当前定制';
    $('editor').scrollTop=0;drawFields();drawPreview();renderImageSlots();renderPresets();
  }
  function validHomeDraft(){
    if(tab!=='list')return true;
    var invalid=$('editorFields').querySelector('input[type=text]:invalid');
    if(!invalid)return true;
    toast('请先修正不合法的文字；未覆盖原方案');invalid.closest('.field-folder').open=true;
    var sub=invalid.closest('.field-subfolder');if(sub&&sub.querySelector('.field-subgrid').hidden)sub.querySelector('button').click();invalid.focus();return false;
  }
  function rollBackLayout(before,after,account){
    try{if(window.__MAO_ACCOUNT_SCOPE__?.accountId!==account||localStorage.getItem(api.KEY)!==after)return false;
      if(before===null)localStorage.removeItem(api.KEY);else localStorage.setItem(api.KEY,before);return localStorage.getItem(api.KEY)===before;
    }catch(_){return false;}
  }
  function saveCurrent() {
    if(!validHomeDraft())return;
    if(!window.MaoUnifiedSkin?.local()&&codeInput&&!codeInput.flush()){toast('请先修正代码；没有应用旧草稿');return;}
    if(tab==='bubble'){
      if(!window.MaoBubbleStyle){toast('聊天美化模块未加载');return;}
      if(modern&&!hasAppliedBubbleStyle()&&!bubbleDraftChanged){toast('当前已使用新版原始样式，无需覆盖');return;}
      if(!window.MaoBubbleStyle.applyDraft(scope==='global'?'global':'role',scope==='global'?'':scope,cleanBubble(drafts.bubble),true)){toast('气泡保存失败：请核对参数或存储空间');return;}
      bubbleDraftChanged=false;drawPreview();
    }else{
      var skin=window.MaoUnifiedSkin?.stage(tab);if(skin&&!skin.ok){toast('请先修正控件代码或确认范围，原设置未改');return;}
      var baseDirty=JSON.stringify(drafts[tab])!==baseSnapshots[tab], writeBase=!skin?.local&&(baseDirty||!skin?.pending&&!skin?.skinOwner),before=localStorage.getItem(api.KEY),after,account=window.__MAO_ACCOUNT_SCOPE__?.accountId;
      if(writeBase){var next=api.read();next[tab]=api.clean(tab,drafts[tab]);next.enabled[tab]=true;next.liveEnabled[tab]=true;next.updatedAt=Date.now();
        if(!api.save(next)){toast('排版未保存，未改动控件设置');return;}after=localStorage.getItem(api.KEY);}
      if(skin?.pending&&!skin.commit()){
        var restored=!writeBase||rollBackLayout(before,after,account);
        toast(restored?'控件未保存，原设置已保留':'设置状态已变化，请重新打开核对');return;
      }
      if(writeBase){state=api.read();baseSnapshots[tab]=JSON.stringify(drafts[tab]);}
    }
    toast('已应用当前范围，其他标签的草稿保留。');
    if($('cssExchange').open)exchangeStatus('已应用到聊天。');
    try{window.dispatchEvent(new CustomEvent('maomao:chat-theme-change',{detail:{source:'theme-studio',tab:tab,scope:scope}}));}catch(e){}
  }
  async function disableCurrent() {
    if(tab==='bubble'){
      if(!window.MaoBubbleStyle){toast('聊天美化模块未加载');return;}
      if(scope==='global'){
        if(!confirm('将当前账号所有角色和群聊恢复为最初的气泡？保留已保存的作品。'))return;
        var r=await window.MaoBubbleStyle.restoreAllInitial(null,()=>tab==='bubble'&&scope==='global');
        if(!r.ok){toast(r.error);return;}
      }else if(!window.MaoBubbleStyle.clear('role',scope)){toast('恢复失败，请检查存储空间');return;}
      loadBubble();drawFields();drawPreview();toast(scope==='global'?'已恢复原有气泡默认值':'已恢复跟随全局气泡');
    }else{
      var local=window.MaoUnifiedSkin?.local(),next=api.read(),before=localStorage.getItem(api.KEY),after,account=window.__MAO_ACCOUNT_SCOPE__?.accountId;
      var changeBase=!local&&(next.enabled[tab]||next.liveEnabled[tab]);
      if(changeBase){next.enabled[tab]=false;next.liveEnabled[tab]=false;next.updatedAt=Date.now();
        if(!api.save(next)){toast('停用排版失败，控件没有改动');return;}after=localStorage.getItem(api.KEY);}
      if(window.MaoUnifiedSkin&&!window.MaoUnifiedSkin.disableArea(tab)){
        var restored=!changeBase||rollBackLayout(before,after,account);toast(restored?'恢复失败，原设置保留':'设置状态已变化，请重新打开核对');return;
      }
      if(local){toast('当前对话已恢复原样');return;}
      state=api.read();toast('已停用，原有聊天样式会恢复');
    }
  }
  function storePreset() {
    if(!validHomeDraft())return;
    var name=window.prompt('给当前方案起个名字');
    if(!name||!name.trim())return;
    name=name.trim().slice(0,24);
    var next=api.read();
    if(next.presets.length>=20){toast('最多保存 20 个方案');return;}
    next.presets.push({id:'ts-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8),
      name:name,tab:tab,values:JSON.parse(JSON.stringify(drafts[tab]))});
    next.updatedAt=Date.now();
    if(!api.save(next)){toast('方案保存失败，请检查存储空间');return;}
    state=api.read();renderPresets();toast('方案已保存（未自动应用）');
  }
  function exportObject() {
    return {format:'maomao-theme-studio',version:1,
      list:api.clean('list',drafts.list),detail:api.clean('detail',drafts.detail),
      bubble:cleanBubble(drafts.bubble)};
  }
  function makeDownload(filename,content,type) {
    try{
      var blob=new Blob([content],{type:type});
      var url=URL.createObjectURL(blob),a=document.createElement('a');
      a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
      setTimeout(function(){URL.revokeObjectURL(url);},5000);
      toast('已生成文件');return true;
    }catch(e){toast('导出失败，请检查浏览器下载权限');return false;}
  }
  function exportJSON() {
    makeDownload('theme-studio.json',JSON.stringify(exportObject(),null,2),'application/json');
  }
  function serializeCSS(selected) {
    var label={list:'聊天主页',detail:'聊天详情',bubble:'聊天气泡'};var rows=['/* '+(label[selected]||'全套聊天')+'：请 AI 仅调整下面已有 --ts-* 变量及数值，保留变量名，不要添加选择器或脚本。 */',':root {'];
    ['list','detail'].forEach(function(group){
      if(selected&&selected!==group)return;
      Object.keys(api.SPECS[group]).forEach(function(key){
        if(api.SPECS[group][key][0]==='asset')return; // Blob bytes never exported as CSS.
        rows.push('  --ts-'+group+'-'+api.cssKey(key)+': '+cssValue(group,key)+';');
      });
    });
    if(!selected||selected==='bubble')BUBBLE.forEach(function(field){
      var value=drafts.bubble[field[0]];
      rows.push('  --ts-bubble-'+api.cssKey(field[0])+': '+value+(field[2]==='number'?(field[6]||''):'')+';');
    });
    rows.push('}');
    return rows.join('\n');
  }
  function exportCSS() {makeDownload('mao-chat-'+({list:'home',detail:'detail',bubble:'bubble'}[tab])+'.css',serializeCSS(tab),'text/css');}
  function exchangeStatus(message){$('cssExchangeStatus').textContent=message;}
  function refreshCssText(focus){
    codeInput.show(serializeCSS(tab),true);
    exchangeStatus('当前样式代码，可直接复制或替换。');
    if(focus){$('cssExchangeText').scrollIntoView({block:'center',behavior:'auto'});}
  }
  function copyCssText(){
    var field=$('cssExchangeText'),value=serializeCSS(tab);
    function fallback(){
      var temp=document.createElement('textarea');temp.value=value;temp.readOnly=true;temp.style.cssText='position:fixed;left:0;top:0;opacity:0;pointer-events:none';
      document.body.appendChild(temp);temp.select();var copied=false;try{copied=document.execCommand('copy');}catch(e){}finally{temp.remove();}
      exchangeStatus(copied?'已复制，可以发给 AI。':'自动复制不可用，点「查看当前代码」后长按复制。');
    }
    if(navigator.clipboard?.writeText){navigator.clipboard.writeText(value).then(function(){exchangeStatus('已复制，可以发给 AI。');},fallback);}else fallback();
  }
  function previewCssText(source){
    try{var count=unpackImport(source,'pasted.css',true);
      drawFields();drawPreview();renderImageSlots();
      exchangeStatus('已预览 '+count+' 项 · 当前区域，确认后应用。'+(ignoredCode?' 其他区域或不支持的规则未导入。':''));
      return true;
    }catch(error){exchangeStatus(error&&error.message||'导入失败，原草稿不变');return false;}
  }
  var ignoredCode=0;
  codeInput=window.MaoWorkbenchCodeInput.attach({field:$('cssExchangeText'),paste:$('importCssText'),ready:function(){return !window.__MAO_ACCOUNT_SCOPE__||window.__MAO_ACCOUNT_SCOPE__.ready===true;},lease:function(){return scope+'|'+tab+'|'+(window.__MAO_ACCOUNT_SCOPE__?.accountId||'');},status:exchangeStatus,parse:previewCssText});
  $('cssExchange').addEventListener('toggle',function(){if(this.open)document.documentElement.dataset.codeMode='1';else{delete document.documentElement.dataset.codeMode;codeInput.flush();}});

  function unpackImport(text,filename,track) {
    if(text.length>65536)throw new Error('文件过大（最多 64KB）');
    if(/\.css$/i.test(filename)){
      text=text.replace(/\/\*[\s\S]*?\*\//g,' ');
      if(text.includes('/*')||text.includes('*/'))throw new Error('CSS 注释没有闭合，草稿未变更');
      ignoredCode=0;var found=0,changes=[],match,regex=/--ts-(list|detail|bubble)-([a-z0-9-]+)\s*:\s*([^;{}]+)(?:;|(?=})|$)/gi;
      while((match=regex.exec(text))){
        var group=match[1].toLowerCase(),key=match[2].replace(/-([a-z])/g,function(_,c){return c.toUpperCase();});
        var defs=group==='bubble'?BUBBLE.map(function(p){return [p[0],p[2],p[4],p[5],p[3]];}):Object.keys(api.SPECS[group]).map(function(k){var s=api.SPECS[group][k];return [k,s[0],s[2],s[3],s[1]];});
        var d=defs.filter(function(def){return def[0]===key;})[0];if(!d||(track&&group!==tab)){ignoredCode++;continue;}
        var value=match[3].trim();
        var checked;
        if(d[1]==='label'){
          try{var rawText=JSON.parse(value);var safe=api.labelValue(key,rawText);if(safe!==null)checked=safe;}catch(_){}
        }else if(d[1]==='color' && /^#[0-9a-f]{6}$/i.test(value))checked=value;
        else if(d[1]==='choice'&&d[2].includes(value))checked=value;
        else if(d[1]==='number'&&/^-?\d+(?:\.\d+)?(?:px|%)?$/.test(value)){
          var number=Number(value.replace(/(px|%)$/,''));if(number>=d[2]&&number<=d[3])checked=number;
        }
        if(checked===undefined){if(track)throw Error('参数 --ts-'+group+'-'+match[2]+' 无效或超出范围，原草稿保留。');ignoredCode++;continue;}
        changes.push([group,key,checked]);found++;
      }
      if(!found)throw new Error(track?'未找到当前区域兼容的 --ts-* 变量，请使用当前区域复制的代码；其他区域不会改变。':'未找到兼容的 --ts-* 变量，请使用 JSON 或工作台导出的 CSS');
      if(track){
        var extras=text.replace(regex,'').replace(/:root\s*\{|\}/g,'').trim();if(extras)ignoredCode++;
      }
      changes.forEach(function(row){
        var old=drafts[row[0]][row[1]],diff=String(old).toLowerCase()!==String(row[2]).toLowerCase();
        drafts[row[0]][row[1]]=row[2];
        if(row[0]==='bubble'&&(diff||!track))bubbleDraftChanged=true;
      });return found;
    }else{
      var value=JSON.parse(text);
      if(value.format!=='maomao-theme-studio'||value.version!==1)throw new Error('主题格式不兼容');
      if(value.list){
        Object.keys(api.HOME_LABELS).forEach(function(k){
          if(Object.hasOwn(value.list,k)&&api.labelValue(k,value.list[k])===null)throw Error('文案字段无效：'+k+'，草稿未变更');
        });
        drafts.list=api.clean('list',value.list);
      }
      if(value.detail)drafts.detail=api.clean('detail',value.detail);
      if(value.bubble){drafts.bubble=cleanBubble(value.bubble);bubbleDraftChanged=true;}
    }
  }
  function populateScopes() {
    try {
      var roles=JSON.parse(localStorage.getItem('ai_custom_characters')||'[]');
      if(!Array.isArray(roles))return;
      var used=new Set(['global']);
      roles.forEach(function(role){
        if(!role||role.id==null||role.id==='')return;
        var id=String(role.id);if(used.has(id))return;used.add(id);
        var opt=document.createElement('option');opt.value=id;opt.textContent=String(role.name||'未命名角色').slice(0,35);
        $('bubbleScope').appendChild(opt);
      });
    } catch(e){}
  }
  if(document.documentElement.dataset.workbenchV2==='1'){
    $('previewSurface').addEventListener('click',function(event){openPreviewTarget(event.target.closest('[data-direct-edit]'));});
    $('previewSurface').addEventListener('keydown',function(event){if(event.key==='Enter'||event.key===' '){var node=event.target.closest('[data-direct-edit]');if(node){event.preventDefault();openPreviewTarget(node);}}});
  }
  $('editorTabs').addEventListener('click',function(event){
    var button=event.target.closest('[data-tab]');if(button)setTab(button.dataset.tab);
  });
  $('bubbleScope').addEventListener('change',function(){
    codeInput.cancel();codeInput.show('',true);scope=this.value;loadBubble();drawFields();drawPreview();exchangeStatus('应用范围已切换，请粘贴该范围的代码。');
  });
  $('applyButton').addEventListener('click',saveCurrent);
  $('disableButton').addEventListener('click',disableCurrent);
  $('savePreset').addEventListener('click',storePreset);
  $('restoreDraft').addEventListener('click',function(){
    window.MaoUnifiedSkin?.restoreArea(tab);var saved=api.read();
    if(tab==='bubble')loadBubble();else drafts[tab]=tab==='detail'?detailDraft(saved):api.clean(tab,saved[tab]);codeInput.show('',true);
    if(tab!=='bubble')baseSnapshots[tab]=JSON.stringify(drafts[tab]);drawFields();drawPreview();renderImageSlots();toast('已还原到最后保存的配置');
  });
  $('exportButton').addEventListener('click',exportJSON);
  $('exportCssButton').addEventListener('click',exportCSS);
  $('openCssExchange').addEventListener('click',function(){var panel=$('cssExchange');panel.open=true;panel.scrollIntoView({block:'start',behavior:'auto'});});
  $('refreshCssText').addEventListener('click',function(){refreshCssText(false);});
  $('copyCssText').addEventListener('click',copyCssText);
  $('importCssFile').addEventListener('click',function(){$('importFile').click();});
  $('downloadCssText').addEventListener('click',exportCSS);
  $('importButton').addEventListener('click',function(){$('importFile').click();});
  $('importFile').addEventListener('change',function(){
    var file=this.files&&this.files[0],fileTab=tab,fileScope=scope,fileAccount=window.__MAO_ACCOUNT_SCOPE__?.accountId;if(!file)return;
    if(file.size>65536){toast('文件过大（最多 64KB）');this.value='';return;}
    file.text().then(function(text){
      if(fileTab!==tab||fileScope!==scope||fileAccount!==window.__MAO_ACCOUNT_SCOPE__?.accountId){toast('区域已切换，未导入文件');return;}
      if(/\.css$/i.test(file.name)){$('cssExchange').open=true;codeInput.show(text,false);if(codeInput.flush())toast('导入成功，预览已更新');}else{unpackImport(text,file.name);drawFields();drawPreview();renderImageSlots();toast('导入成功，请分别检查并应用各区域');}
    }).catch(function(error){toast(error && error.message ? error.message : '导入失败');});
    this.value='';
  });
  $('previewMode').addEventListener('change',drawPreview);
  $('imageFile').addEventListener('change',function(){
    var file=this.files&&this.files[0],target=chosenImageSlot;
    this.value='';
    if(!file||!target)return;
    var assets=window.MAOMAOThemeStudioAssets;
    if(!assets){toast('图片仓库未加载，请刷新再试');return;}
    toast('正在处理并保存图片…');
    assets.upload(file,target.tab+'.'+target.key).then(function(id){
      drafts[target.tab][target.key]=id;
      if(tab===target.tab)renderImageSlots();
      drawPreview();
      toast('图片已导入本机，请点「应用到聊天」');
    }).catch(function(error){toast(error&&error.message||'图片导入失败');});
  });
  function releasePreviewPhotos(){
    Object.keys(photoLeases).forEach(function(key){if(photoLeases[key].asset)photoLeases[key].asset.revoke();});
    photoLeases=Object.create(null);
    ['--p-list-cover-image','--p-list-paper-image','--p-detail-chat-image'].forEach(function(key){$('previewSurface').style.removeProperty(key);});
    document.querySelectorAll('.image-thumb').forEach(function(el){if(el._asset){el._asset.revoke();el._asset=null;el.style.removeProperty('background-image');}});
  }
  window.addEventListener('pagehide',function(){previewAway=true;releasePreviewPhotos();});
  window.addEventListener('pageshow',function(){if(previewAway){previewAway=false;drawPreview();renderImageSlots();}});
  document.addEventListener('visibilitychange',function(){if(document.hidden)releasePreviewPhotos();else if(!previewAway){drawPreview();renderImageSlots();}});
  var entryParams=new URLSearchParams(location.search);
  if(entryParams.get('workbench')==='1'){var back=document.querySelector('a.back');if(back){back.href='workbench.html';back.setAttribute('aria-label','返回美化工作台');}}
  var requestedPanel=entryParams.get('panel');
  populateScopes();loadBubble();setTab(['list','detail','bubble'].includes(requestedPanel)?requestedPanel:'list');codeInput.show('',true);exchangeStatus('在此粘贴 AI 返回的代码，自动预览。');
  if(window.MaoWorkbenchPreview)window.MaoWorkbenchPreview.install({preview:'#previewSurface',controls:'.preview-caption'});
})();
