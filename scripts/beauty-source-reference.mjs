// Build a public, static reference from the exact approved R34/R21 source.
// It contains stylesheet text only; never live HTML, account metadata, or data.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
export const BEAUTY_SOURCE_REFERENCE_PATH = 'beauty/chat-source-reference.txt';
const SOURCES = [
  {file:'chat/v21/home.html',title:'聊天首页 / R34'},
  {file:'chat/v21/r21.html',title:'聊天详情 / R21'}
];
const LINKED = {'../../shared/css/chat-ui-grayscale.css':'shared/css/chat-ui-grayscale.css','../../shared/css/theme-studio-live.css':'shared/css/theme-studio-live.css','../../shared/css/message-card-style.css':'shared/css/message-card-style.css','../../shared/css/chat-interface-skin.css':'shared/css/chat-interface-skin.css','../../shared/css/chat-layout-details.css':'shared/css/chat-layout-details.css'};
function attr(tag,name){
  const m=tag.match(new RegExp('\\b'+name+"\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))",'i'));
  return m ? (m[1]??m[2]??m[3]) : '';
}
export function buildBeautySourceReference(root){
  const parts=['/* Mao. 聊天美化 · 当前正式静态样式参考。按源文件顺序复制 style 与本地 stylesheet；不包含脚本运行时生成的变量、账号、消息或用户设置。这里只是源码参考，不代表每个 CSS 规则均可安全导入或应用。 */'];
  for(const source of SOURCES){
    let html=readFileSync(resolve(root,source.file),'utf8');
    // Ignore any literal markup in inline scripts, as well as inactive HTML comments.
    html=html.replace(/<!--[\s\S]*?-->/g,'').replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,'');
    const blocks=[];
    for(const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>|<link\b[^>]*>/gi)){
      if(m[1]!==undefined){if(m[1].trim())blocks.push(m[1].trim());continue;}
      if(!attr(m[0],'rel').toLowerCase().split(/\s+/).includes('stylesheet'))continue;
      const href=attr(m[0],'href');
      const path=LINKED[href];
      if(path){blocks.push('/* '+path+' */\n'+readFileSync(resolve(root,path),'utf8').trim());}
      else {throw new Error('Unreviewed chat stylesheet reference; check approved static CSS mapping');}
    }
    if(!blocks.length)throw new Error('Missing approved chat stylesheet '+source.file);
    parts.push('/* '+source.title+' · '+source.file+' */\n'+blocks.join('\n\n'));
  }
  return parts.join('\n\n')+'\n';
}
