import {draftWorld} from './studio-controller.js';
import {banquet,scriptScenes} from './script.js';
import {seeds} from './shelf.js';

export function firstStory(controller){
  const s=seeds[0],world=draftWorld({...s,intention:s.intent},1);
  const roles=[
    ['陆衡','世子','谨慎守诺','说话简短，拿不准的事先问一句','查清旧信是谁送来的'],
    ['苏棠','沈府侍女','机灵护短','留心细节，私下才肯说实话','护住家人，找出送酒的人']
  ].map(([name,identity,trait,speech,goal],i)=>controller.approve({
    original:true,world,actorId:i?'actor-2':'actor',policy:'relationship-reset',
    proposal:{name,identity,personality:[trait],speech,goals:[goal],values:[trait],nativeHistory:[identity],location:'scene'}
  }));
  return {title:s.title,worlds:[{...world,roles,scenes:scriptScenes(banquet)}]};
}

export function describeLines(lines){
  const index=new Map(lines.map((l,i)=>[l.id,i+1]));
  return lines.map(l=>{
    const parent=lines[index.get(l.parent)-1];
    const origin=!parent?'故事起点':(parent.worldNumber===l.worldNumber?'分自':'接续')+'第 '+index.get(parent.id)+' 条';
    const place='第 '+l.chapter+' 章'+(l.tick?' · 已走过 '+l.tick+' 回合':' · 开篇');
    return {...l,origin,place,number:index.get(l.id)};
  });
}

export const memoryGuide={
  isolated:'只记这一世的经历。',
  inherit:'只带入选角时允许继承的记忆。',
  sealed:'旧事封存，解封后才能想起。',
  'relationship-reset':'性格还在，这一世与你重新相识。',
  'world-native':'按这个世界的身世与你相遇。'
};
