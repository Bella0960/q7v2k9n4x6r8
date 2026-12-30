// A forward-only graph: each numbered scene has two exits. Zero closes this thread.
export function scriptScenes(rows=[]){
  if(!Array.isArray(rows)||rows.length>40)throw Error('每个世界最多 40 幕');
  return Array.from(rows,(row,i)=>{
    const check=(v,n)=>{
      if(typeof v!=='string'||!v.trim()||v.length>n)throw Error('请补全第 '+(i+1)+' 幕的情境、选择与后果');
      return v.trim();
    };
    if(!Array.isArray(row?.choices)||row.choices.length!==2)throw Error('每幕需有两个选择');
    const choices=Array.from(row.choices,c=>{
      if(!Number.isInteger(c?.next)||c.next!==0&&(c.next<=i+1||c.next>rows.length))throw Error('第 '+(i+1)+' 幕只能前往后面的幕或收束');
      if(!['self','scene'].includes(c.scope))throw Error('请选择知情范围');
      return {label:check(c.label,120),result:check(c.result,800),scope:c.scope,next:c.next};
    });
    if(choices[0].label===choices[1].label)throw Error('同一幕的两个选择需有区别');
    if(!Number.isInteger(row.at)||row.at<0||row.at>10000)throw Error('请填写有效的开放回合');
    if(row.prop!==undefined&&!['letter','photo','ticket'].includes(row.prop))throw Error('未知的剧本道具');
    return {prompt:check(row.prompt,500),choices,at:row.at,...(row.prop?{prop:row.prop}:{})};
  });
}

export const oldLetter=[
  {prop:'letter',prompt:'陆衡把信推到你面前。封口的梅花印还完整，背面却留着你的指纹。',at:0,choices:[
    {label:'背过身，独自拆信',result:'信上只有一行小字：不要碰东席的酒。你把它折进袖中，旁人没看见信的内容。',scope:'self',next:2},
    {label:'请陆衡当众念信',result:'陆衡读出“不要碰东席的酒”。门外忽然传来碎瓷声，席间所有人都听见了。',scope:'scene',next:3}]},
  {prompt:'侍女已经端起了酒壶。陆衡在等你的解释。',at:1,choices:[
    {label:'用自己的茶换下那杯酒',result:'你换走了东席的酒。陆衡按住杯口，示意侍女留下。',scope:'scene',next:0},
    {label:'藏下酒样，暂不声张',result:'你悄悄留下一小瓶酒样，瓶底沉着一丝银白。',scope:'self',next:0}]},
  {prompt:'帘后只剩一双带雪的鞋印。有人朝后院去了。',at:1,choices:[
    {label:'当众封存酒壶',result:'管事把酒壶交给陆衡，宾客开始争相离席。',scope:'scene',next:0},
    {label:'记住鞋底的缺口',result:'你记下左脚后跟缺了一角，打算在下一场雪里找他。',scope:'self',next:0}]}
];

// Objects belong to individual scenes. Their theme never decides who learns the result.
export const objects={letter:'拆开旧信',photo:'翻看背面',ticket:'查验车票'};
export function readerPalette(genre){
  if(/无限流|惊悚|恐怖/.test(genre))return 'night';
  if(/现代|都市|校园/.test(genre))return 'rain';
  if(/古代|古风|古装|武侠/.test(genre))return 'snow';
  return 'ink';
}
export const train=[
  {prop:'ticket',at:0,prompt:'一只戴着白手套的手伸过来。“请出示车票。”你摸到票根背面有一排凹痕。',choices:[
    {label:'借窗外的红光辨认凹痕',scope:'self',result:'逆光下浮出四个字：切勿应答。你把票压在掌心。',next:2},
    {label:'举起车票，指向车厢号码',scope:'scene',result:'票上是十三，车门上却只剩一道刮痕。那只手慢慢缩了回去。',next:2}]},
  {at:1,prompt:'广播里响起你自己的声音。它在问，你们一共有几个人？',choices:[
    {label:'保持沉默，默数脚步',scope:'self',result:'你在心里数到第四声。有人一直和你同一步调。',next:0},
    {label:'用指节在玻璃上敲两下',scope:'scene',result:'玻璃另一面也响了两下。窗外出现了站牌。',next:0}]}
];
export const photograph=[
  {prop:'photo',at:0,prompt:'他把照片放在我手心。纸角还带着一点温度。雨棚下的钟，停在十一点五十九分。',choices:[
    {label:'藏起照片，独自读完背面的字',scope:'self',result:'明天的日期下还有一行小字：零点之前，留住这张照片。',next:2},
    {label:'把背面那行字读给他听',scope:'scene',result:'你念出“零点之前，留住这张照片”。他把伞递给你，拿出了一张一模一样的照片。',next:2}]},
  {at:1,prompt:'报时声响起。站台又回到了清晨，只有掌心的相纸仍是湿的。',choices:[
    {label:'在照片上写下这次的时间',scope:'self',result:'你写下十一点五十九分，笔迹旁浮出一道旧墨痕。',next:0},
    {label:'举起照片，请他认出伞下的人',scope:'scene',result:'他指着伞下的背影，叫出了你的名字。',next:0}]}
];
export function starterScenes(seed){
  return seed==='雪落长安'?oldLetter:seed==='白昼尽头'?train:seed==='失约的星期三'?photograph:[];
}
