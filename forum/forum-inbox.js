// Both notification lists live inside the current account and mask partition.
(function(global){
  'use strict';
  const forum='forum_notifications', keys=[forum,'moments_notifications'];
  function rows(key){
    const raw=localStorage.getItem(key);
    const list=raw===null?[]:JSON.parse(raw);
    if(!Array.isArray(list))throw Error('Invalid notification list');
    return list;
  }
  function write(key,list){
    const raw=JSON.stringify(list);
    localStorage.setItem(key,raw);
    if(localStorage.getItem(key)!==raw)throw Error('Notification write failed');
  }
  function record(post,comments,reply){
    if(!comments.length)return true;
    try{
      const list=rows(forum);
      for(const item of comments){
        if(item.owner!=='community'||!item.text)continue;
        list.unshift({type:reply?'mention_reply':'comment',postId:post.id,
          actorName:item.name, text:(reply?'回复了你：':'评论了你的帖子：')+item.text,
          postContent:String(post.title||post.body||'').slice(0,100),time:item.time||Date.now(),read:false});
      }
      write(forum,list);
      return true;
    }catch(_){return false;}
  }
  function unread(){
    return keys.some(key=>{
      try{return rows(key).some(n=>n&&n.read!==true);}catch(_){return false;}
    });
  }
  function acknowledge(clear){
    let ok=true;
    for(const key of keys){
      try{
        const list=rows(key);
        if(!list.length)continue;
        if(clear)write(key,[]);
        else if(list.some(n=>n&&n.read!==true))write(key,list.map(n=>n&&({...n,read:true})));
      }catch(_){ok=false;}
    }
    return ok;
  }
  global.ForumInbox=Object.freeze({record,unread,acknowledge});
})(window);
