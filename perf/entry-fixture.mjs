import {devices} from 'playwright';
import http from 'node:http';
import fs from 'node:fs/promises';
import worker from '../worker.js';
const root=process.env.DIST||'dist';
const fixture={id:'MAO-TESTTESTTEST0001',username:'QA Synthetic',role:'user',status:'active'};
const env={ASSETS:{async fetch(req){
 const u=new URL(req.url), name=u.pathname.replace(/^\//,'')||'index.html';
 if(name.includes('..'))return new Response(null,{status:400});
 const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2',webp:'image/webp'};
 try{return new Response(await fs.readFile(root+'/'+name),{headers:{'content-type':types[name.split('.').at(-1)]||'application/octet-stream','access-control-allow-origin':'*'}})}catch{return new Response(null,{status:404});}
}},CLOUD_DB:{idFromName:()=>1,get:()=>({fetch:async r=>new URL(r.url).pathname==='/api/accounts/me'&&r.headers.get('cookie')?.includes('mao_synthetic=1')?Response.json({ok:true,account:fixture}):Response.json({ok:false},{status:401})})}};

export async function startServer(beforeRequest){
const server=http.createServer(async(req,res)=>{
 try{

  if(req.headers.host!==new URL(origin).host)return res.writeHead(403).end();
  if(req.url.startsWith('/api/'))return res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify(req.url==='/api/accounts/me'?{ok:true,account:fixture}:{ok:false}));

 if(beforeRequest)await beforeRequest(req);
 const r=await worker.fetch(new Request('http://'+req.headers.host+req.url,{headers:req.headers,method:req.method}),env);

 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
 }catch{res.writeHead(500).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
 return {server,origin};
}

export async function context(browser,apple,origin){
   const ctx=await browser.newContext({...devices[apple?'iPhone 13':'Pixel 7'],viewport:{width:390,height:844},serviceWorkers:'block'});
   await ctx.addCookies([{name:'mao_synthetic',value:'1',url:origin}]);
 return ctx;
}

export async function seed(p){
   await p.evaluate(()=>{
    if(!sessionStorage.fixture){
     const roles=Array.from({length:80},(_,i)=>({id:'r'+i,name:'角色'+i,createdAt:i+1}));
     localStorage.ai_custom_characters=JSON.stringify(roles);
     for(const {id} of roles){
      localStorage['chat_history_'+id]=JSON.stringify(Array.from({length:['r0','r1'].includes(id)?3000:80},(_,i)=>({
       mid:id+'-'+i,role:i%2?'assistant':'user',type:'text',text:id+' 历史消息 '+i,time:1700000000000+i*1000
      })));
     }
     sessionStorage.fixture='1';
    }
   });

}
