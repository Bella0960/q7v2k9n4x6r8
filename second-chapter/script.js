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
    return {prompt:check(row.prompt,500),choices,at:row.at};
  });
}

export const oldLetter=[
  {prompt:'陆衡把信推到你面前。封口的梅花印还完整，背面却留着你的指纹。',at:0,choices:[
    {label:'背过身，独自拆信',result:'信上只有一行小字：不要碰东席的酒。你把它折进袖中，旁人没看见信的内容。',scope:'self',next:2},
    {label:'请陆衡当众念信',result:'陆衡读出“不要碰东席的酒”。门外忽然传来碎瓷声，席间所有人都听见了。',scope:'scene',next:3}]},
  {prompt:'侍女已经端起了酒壶。陆衡在等你的解释。',at:1,choices:[
    {label:'用自己的茶换下那杯酒',result:'你换走了东席的酒。陆衡按住杯口，示意侍女留下。',scope:'scene',next:0},
    {label:'藏下酒样，暂不声张',result:'你悄悄留下一小瓶酒样，瓶底沉着一丝银白。',scope:'self',next:0}]},
  {prompt:'帘后只剩一双带雪的鞋印。有人朝后院去了。',at:1,choices:[
    {label:'当众封存酒壶',result:'管事把酒壶交给陆衡，宾客开始争相离席。',scope:'scene',next:0},
    {label:'记住鞋底的缺口',result:'你记下左脚后跟缺了一角，打算在下一场雪里找他。',scope:'self',next:0}]}
];
