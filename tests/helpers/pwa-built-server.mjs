import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

// Local-only fixture emulates the deployed versioned public static asset
// contract. By default it deliberately does not simulate login or authorize private APIs.
// The explicit navigationAccountFixture option is a synthetic loopback-only
// contacts benchmark, not a login bypass or a production API substitute.
export async function startPwaBuiltServer({root='dist',port=0,navigationAccountFixture=false}={}) {
  function readSnapshot(dir) {
    const absolute=path.resolve(dir);
    return {root:absolute,release:JSON.parse(fs.readFileSync(path.join(absolute,'pwa-release.json'),'utf8')).release};
  }
  let snapshot=readSnapshot(root);
  const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2','.woff':'font/woff'};
  const server=http.createServer((req,res)=>{
    const {root,release}=snapshot;
    let url,pathname;
    try {url=new URL(req.url||'/','http://127.0.0.1');pathname=decodeURIComponent(url.pathname);}
    catch {res.writeHead(400).end();return;}
    if (pathname==='/')pathname='/index.html';
    if(navigationAccountFixture && pathname==='/api/accounts/me' && req.method==='GET'){
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify({ok:true,account:{id:'MAO-ROOTCONTACT0001',role:'user',status:'active'}}));return;
    }
    const file=path.resolve(root,'.'+pathname);
    if (!file.startsWith(root+path.sep)) {res.writeHead(403).end();return;}
    const ext=path.extname(file).toLowerCase();
    const requested=url.searchParams.get('mao_rev');
    if (requested && /\.(?:js|mjs|css)$/.test(ext) && requested!==release) {
      res.writeHead(409,{'Cache-Control':'no-store'}).end();return;
    }
    fs.readFile(file,(error,bytes)=>{
      if(error){res.writeHead(error.code==='ENOENT'?404:500,{'Cache-Control':'no-store'}).end();return;}
      const headers={'Content-Type':types[ext]||'application/octet-stream','Cache-Control':'no-store'};
      // Vite emits crossorigin on stylesheet/module tags. A local preview must
      // answer the same-origin CORS check or the browser drops the whole sheet
      // from CSSOM even though the bytes are delivered.
      if (/\.(?:js|mjs|css)$/.test(ext)) headers['Access-Control-Allow-Origin']='*';
      if(requested===release && /\.(?:js|mjs|css)$/.test(ext)) {
        headers['X-Mao-Release']=release;headers['Cache-Control']='public,max-age=31536000,immutable';
      }else if(pathname==='/account/index.html'||pathname==='/account/bootstrap.html'){
        headers['Cache-Control']='no-cache,must-revalidate';
      }
      if(navigationAccountFixture && ['/chat/v21/home.html','/chat/v21/r21.html'].includes(pathname)){
        const fixture='<meta name="mao-account-id" content="MAO-ROOTCONTACT0001"><meta name="mao-account-role" content="user"><script src="/shared/js/mao-account-scope.js?mao_rev='+encodeURIComponent(release)+'"></script>';
        bytes=Buffer.from(bytes.toString('utf8').replace(/<head[^>]*>/i,head=>head+fixture));
      }
      res.writeHead(200,headers).end(bytes);
    });
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  return {origin:'http://127.0.0.1:'+server.address().port,
    get release(){return snapshot.release;},
    switchRoot(dir){snapshot=readSnapshot(dir);return snapshot.release;},
    close:()=>new Promise(resolve=>{
    server.close(resolve);server.closeAllConnections?.();
  })};
}
