// Only public labels for the shelf. Never use this projection to restore or mutate a story.
export function shelfLabel(checkpoint){
  const worlds=checkpoint.spec.worlds;
  const lines=new Map([['root',{world:0,chapter:1,excerpt:''}]]);
  let line=lines.get('root');
  for(const c of checkpoint.commands){
    if(c.type==='select')line=lines.get(c.timeline);
    else if(c.type==='branch'){line={...line};lines.set('branch-'+c.seq,line)}
    else if(c.type==='travel'){line={world:line.world+1,chapter:1,excerpt:''};lines.set('world-'+c.seq,line)}
    else if(c.type==='direct'&&['scene','chapter'].includes(c.action)){
      if(c.action==='chapter')line.chapter++;
      line.excerpt=c.text;
    }else if(c.type==='aside'&&c.scope==='scene')line.excerpt=c.text;
    else if(['chat','relay','autonomous'].includes(c.type)&&c.visibility==='scene')line.excerpt=c.result.dialogue||c.result.narration;
  }
  const w=worlds[line.world];
  const excerpt=line.excerpt||w.rules.find(r=>r.startsWith('开篇：'))?.slice(3)||'';
  return {worldTitle:w.title,worldNumber:line.world+1,genre:w.genre,chapter:line.chapter,excerpt:Array.from(excerpt).slice(0,65).join('')};
}

export const seeds=[
  {title:'雪落长安',genre:'古代',scene:'沈府西廊',playerName:'沈知微',cover:'沈家二小姐',opening:'他不记得我了。\n可他随身带着的，是我写的信。',quest:'在家宴之前查清旧信的来历。',rules:'暮雪封路，今夜无人能离开沈府。',cast:'陆衡 · 世子',intent:'改变三日后的家宴结局。'},
  {title:'白昼尽头',genre:'悬疑 · 无限流',scene:'第十三节车厢',playerName:'林时',cover:'持单程票的乘客',opening:'车厢里只有我们两个人。\n身后却响起第三个人的脚步声。',quest:'找出车票上被抹去的终点站。',rules:'每过一站熄灯三秒。\n这辆列车没有检票员。',cast:'同行者 · 唯一认得你的人',intent:'带同行者一起下车。'},
  {title:'失约的星期三',genre:'现代 · 循环世界',scene:'南站月台',playerName:'宋遥',cover:'驻站摄影师',opening:'他递来一张我们撑伞的合照。\n照片背面，写着明天的日期。',quest:'弄清是谁在每天零点调慢车站的钟。',rules:'午夜回到周三早晨。\n只有冲洗出的照片能留下。',cast:'旧友 · 末班车司机',intent:'让明天真的到来。'}
];
