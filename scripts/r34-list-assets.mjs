// Emit small, page-specific copies from the canonical helpers. Never fork the
// R34 behavior into separately edited files. Unbuilt dev and R21 keep originals.
import fs from 'node:fs';
import path from 'node:path';
import {parseAst} from 'vite';
import {transformSync} from 'esbuild';
export const r34Helpers=['chat-v21-bridge','chat-v21-p0'];
const dir='shared/js/';
function childNodes(node,fn){
  for(const value of Object.values(node)){
    if(Array.isArray(value)){for(const item of value)if(item?.type)fn(item);}
    else if(value?.type)fn(value);
  }
}
export function makeR34Source(source){
  const ast=parseAst(source);
  const top=ast.body.filter(n=>n.type==='ExpressionStatement'&&n.expression.type==='CallExpression'&&n.expression.callee.type==='FunctionExpression');
  if(top.length!==1)throw Error('R34 helper wrapper changed: review before specializing');
  const scope=top[0].expression.callee.body.body;
  const detail=scope.filter(n=>n.type==='FunctionDeclaration'&&n.id.name==='installR21');
  const route=scope.filter(n=>n.type==='VariableDeclaration').flatMap(n=>n.declarations).filter(n=>n.id.name==='isR21');
  if(detail.length!==1||route.length!==1||!route[0].init)throw Error('R34 helper declarations changed');
  let guardedCalls=0;
  const visit=(n,guard=false,parent=null)=>{
    if(n===detail[0])return; // The body itself will not ship on the list.
    if(n.type==='WithStatement'||(n.type==='CallExpression'&&n.callee?.type==='Identifier'&&n.callee.name==='eval'))throw Error('Dynamic R34 scope requires review');
    if(n.type==='Identifier'&&n.name==='installR21'){
      if(!guard||parent?.type!=='CallExpression'||parent.callee!==n)throw Error('Unguarded R21 installer on the list');
      guardedCalls++;
    }
    if(n.type==='IfStatement'){visit(n.test,guard,n);visit(n.consequent,guard||(n.test.type==='Identifier'&&n.test.name==='isR21'),n);if(n.alternate)visit(n.alternate,guard,n);return;}
    childNodes(n,x=>visit(x,guard,n));
  };
  visit(ast);
  if(!guardedCalls)throw Error('R34 cannot verify installer ownership');
  const cuts=[[detail[0].body.start,detail[0].body.end,'{}'],[route[0].init.start,route[0].init.end,'false']].sort((a,b)=>b[0]-a[0]);
  for(const [start,end,replacement] of cuts)source=source.slice(0,start)+replacement+source.slice(end);
  return transformSync(source,{loader:'js',target:'esnext',minifyWhitespace:true,charset:'utf8',legalComments:'inline'}).code;
}
export function r34ListAssets(root){
  return {name:'mao-r34-list-assets',apply:'build',
    transformIndexHtml:{order:'post',handler(html,{filename}){
      if(path.resolve(filename)!==path.resolve(root,'chat/v21/home.html'))return;
      for(const name of r34Helpers){
        const tag='<script src="../../shared/js/'+name+'.js"></script>';
        if(html.split(tag).length!==2)throw Error('Expected one canonical R34 helper: '+name);
        html=html.replace(tag,'<script src="../../shared/js/'+name+'.r34.js"></script>');
      }
      return html;
    }},
    generateBundle(){
      for(const name of r34Helpers){
        const source=fs.readFileSync(path.join(root,dir,name+'.js'),'utf8');
        this.emitFile({type:'asset',fileName:dir+name+'.r34.js',source:makeR34Source(source)});
      }
    }
  };
}
