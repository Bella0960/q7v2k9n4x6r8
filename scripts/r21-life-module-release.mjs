// R21 HTML and its life-memory parent must reference the same ES module URL.
// Only rewrite an exact built, local, single-import copy. Preserve Vite's
// canonical files (including their content-hash names) for all other routes.
import fs from 'node:fs';
import path from 'node:path';
import {parseAst} from 'vite';
const chatPages = ['chat/v21/r21.html', 'chat/v21/home.html'];
function planR21LifeModule(outputDir,relativeFile,html,release){
 if(!chatPages.includes(relativeFile)||!/^[a-f0-9]{24}$/.test(release))return null;
 const scripts=[];
 // Comments, script text and template strings cannot act as entry declarations.
 html.replace(/<!--[\s\S]*?-->|<script\b([^>]*?)>[\s\S]*?<\/script\s*>/gi,(block,attrs,pos)=>{
  if(!attrs||!/(?:^|\s)type\s*=\s*["']module["']/i.test(attrs))return;
  const ref=attrs.match(/(?:^|\s)src\s*=\s*(["'])(\.\.\/\.\.\/assets\/(life-(?:memory|repository)-[\w-]+\.js))\1/i);
  if(ref)scripts.push({name:ref[3],url:ref[2],at:pos+block.indexOf(attrs)+ref.index+ref[0].indexOf(ref[2])});
 });
 const entries=scripts.filter(x=>x.name.startsWith('life-memory-')),deps=scripts.filter(x=>x.name.startsWith('life-repository-'));
 if(entries.length!==1||deps.length!==1)return null; // Unfamiliar output keeps original graph.
 const entry=entries[0],dep=deps[0],dir=path.join(outputDir,'assets'),file=path.join(dir,entry.name);
 if(!fs.existsSync(file)||!fs.existsSync(path.join(dir,dep.name)))return null;
 const source=fs.readFileSync(file,'utf8'),imports=parseAst(source).body.filter(x=>x.type==='ImportDeclaration');
 if(imports.length!==1||imports[0].source.value!=='./'+dep.name)return null;
 const node=imports[0].source,generated='"mao-r21-build-owned-life-alias-v1";\n'+source.slice(0,node.start)+JSON.stringify(node.value+'?mao_rev='+release)+source.slice(node.end);
 const alias=entry.name.replace(/\.js$/,'.mao-'+release+'.js'),out=path.join(dir,alias);
 return {alias,out,generated,entry};
}
export function r21LifeReleaseInput(outputDir){
 // Include each alias consumer so a newly reused dependency invalidates old caches.
 return chatPages.map(page=>{
   const file=path.join(outputDir,page);
   if(!fs.existsSync(file))return '';
   const plan=planR21LifeModule(outputDir,page,fs.readFileSync(file,'utf8'),'0'.repeat(24));
   return plan?'r21-life-alias\0'+page+'\0'+plan.alias+'\0'+plan.generated:'';
 }).join('');
}
export function stampR21LifeModule(outputDir,relativeFile,html,release){
 const plan=planR21LifeModule(outputDir,relativeFile,html,release);if(!plan)return html;
 const {alias,out,generated,entry}=plan;
 if(fs.existsSync(out)&&fs.readFileSync(out,'utf8')!==generated)throw Error('Conflicting R21 life module alias');
 fs.writeFileSync(out,generated);
 return html.slice(0,entry.at)+'../../assets/'+alias+html.slice(entry.at+entry.url.length);
}

export function pruneR21LifeAliases(outputDir){
 const dir=path.join(outputDir,'assets');if(!fs.existsSync(dir))return;
 for(const item of fs.readdirSync(dir,{withFileTypes:true})){
  const match=item.name.match(/^life-memory-[\w-]+\.mao-([a-f0-9]{24})\.js$/);
  if(!item.isFile()||!match)continue;
  const file=path.join(dir,item.name),source=fs.readFileSync(file,'utf8');
  // Never delete canonical assets, symlinks or user-supplied similarly named
  // files. The ownership directive survives the legacy JS transpile pass.
  if(/^["']mao-r21-build-owned-life-alias-v1["'];/.test(source)&&source.includes('mao_rev='+match[1]))fs.unlinkSync(file);
 }
}
