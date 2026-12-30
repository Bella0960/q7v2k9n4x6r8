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
    const routes=row.whenTold??[];
    if(!Array.isArray(routes)||routes.length>12)throw Error('请检查知情分支');
    const whenTold=Array.from(routes,r=>{
      if(!Number.isInteger(r?.from)||r.from<1||r.from>i||!rows[r.from-1]?.prop||
        !Number.isInteger(r.next)||r.next<=i+1||r.next>rows.length)throw Error('请检查第 '+(i+1)+' 幕的知情分支，来源须为前面的道具幕，去向须为后续幕');
      return {from:r.from,name:check(r.name,100),next:r.next,...(r.reply?{reply:check(r.reply,180)}:{})};
    });
    if(new Set(whenTold.map(r=>JSON.stringify([r.from,r.name]))).size!==whenTold.length)throw Error('同一道具和人物不能重复指定去向');
    return {prompt:check(row.prompt,500),choices,at:row.at,...(whenTold.length?{whenTold}:{}),...(row.prop?{prop:row.prop}:{})};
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
  return seed==='雪落长安'?banquet:seed==='白昼尽头'?train:seed==='失约的星期三'?photograph:[];
}

// The original three-scene draft stays available for replay and small fixtures.
// Scene numbers are editing addresses, not the order a reader experiences.
export const banquet=[
  oldLetter[0],
  {...oldLetter[1],whenTold:[{from:1,name:'陆衡',next:4,reply:'我换去西边。你替我看，酒壶跟着人走，还是留在原处？'},{from:1,name:'苏棠',next:5,reply:'姑娘，今晚送酒的是我哥哥。可他半个时辰前就被人锁在后院了。'}],
    choices:oldLetter[1].choices.map((c,i)=>({...c,next:6+i}))},
  {...oldLetter[2],choices:oldLetter[2].choices.map((c,i)=>({...c,next:8+i}))},
  {at:1,prompt:'东席的名牌翻了个面。陆衡刚在西边落座，托着酒壶的侍者便停下了脚步。',choices:[
    {label:'盯住那把酒壶',scope:'self',result:'你看见侍者追着陆衡换到西席，壶盖下却露出一角纸。你趁人转身，接下几滴酒和纸屑。',next:7},
    {label:'当众把两席的杯子对调',scope:'scene',result:'陆衡换到了西席。侍者看见杯子换了位置，竟撇下酒壶去追那只空杯。',next:6}]},
  {at:1,prompt:'苏棠把一把铜钥匙塞进你的手里。钥匙还是温的，齿缝里沾着一小块红蜡。',choices:[
    {label:'请苏棠带我去后院',scope:'self',result:'你跟苏棠绕到柴房外，锁已被撬开。一串鞋印通向井边，左脚后跟少了一角。',next:9},
    {label:'让管事当场核对送酒名册',scope:'scene',result:'管事点了两遍名。送酒的那一栏被人刮掉了。陆衡示意他封住酒壶。',next:8}]},
  {at:2,prompt:'陆衡把杯子轻轻一转。杯底有个朱砂圈。邻座的酒杯底下，竟也有一个。',choices:[
    {label:'请所有人翻过杯子',scope:'scene',result:'满席只有两只杯子带印。管事认出那是三年前撤下的旧瓷。陆衡放下杯子，吩咐人取当年的席次簿。',next:0},
    {label:'借袖口拓下朱砂印',scope:'self',result:'你在袖里将印子和信上的梅花比了一遍。两朵梅花，都缺了朝北的一瓣。',next:0}]},
  {at:2,prompt:'银白的薄片在掌心化开，露出半个“微”字。有人在酒里藏了一张极薄的纸。',choices:[
    {label:'将纸片放回灯下',scope:'scene',result:'热气蒸干酒渍，显出一行字：“沈知微，三年前你救错了人。”席间突然静了。',next:0},
    {label:'把纸片夹进旧信',scope:'self',result:'纸片正好补齐信尾的缺口。你终于读全落款，那封信写给了三年后的自己。',next:0}]},
  {at:2,prompt:'酒壶封好了。老管事却迟迟不肯在封条上签字。他盯着壶柄，低声说：“那不是我送进来的那把。”',choices:[
    {label:'请他指出不同之处',scope:'scene',result:'管事翻起壶盖，露出内壁的第二道封泥。有人在众目睽睽之下换过壶盖。',next:0},
    {label:'守在门口等人回来取壶',scope:'self',result:'你隔着帘子看见一只小手伸向空托盘。那孩子攥着另一半封条。',next:0}]},
  {at:2,prompt:'后院的雪里多了一串反向的脚印。缺角的左鞋正留在井边，鞋尖朝着你。',choices:[
    {label:'喊管事来辨认',scope:'scene',result:'管事说这是三年前失踪的传信人穿的鞋。鞋底下压着今晚的座次单。',next:0},
    {label:'蹲下看井沿',scope:'self',result:'井沿没有水迹，只有一线未干的红蜡。你顺着蜡滴摸到一封尚未写上日期的信。',next:0}]}
];
