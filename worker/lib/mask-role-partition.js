// Mask identity is not account authorization. The authenticated account remains
// the owner of every existing role table; only the role key is namespaced.
// The original-history owner uses its legacy role IDs with no mask header.
import {sha256Hex} from './crypto.js';
import {ApiError} from './http.js';
const MASK=/^[A-Za-z0-9_-]{1,120}$/;
const ROLE=/^[A-Za-z0-9_.:-]{1,96}$/;
const WIRE=/^mp1:([a-f0-9]{32}):[a-f0-9]{48}$/;
export function readMaskContext(request){
 const value=request.headers.get('x-mao-mask-context');
 if(value===null)return '';
 if(!MASK.test(value))throw new ApiError(400,'MASK_CONTEXT_INVALID','面具上下文无效');
 return value;
}
export const maskWireTag=id=>WIRE.exec(String(id||''))?.[1]||'';
export const isMaskWireRole=id=>WIRE.test(String(id||''));
export async function maskPartitionTag(maskId){
 if(!MASK.test(maskId))throw new ApiError(400,'MASK_CONTEXT_INVALID','面具上下文无效');
 return (await sha256Hex(JSON.stringify(['mao-mask-tag-v1',maskId]))).slice(0,32);
}
export async function maskRoleWireId(maskId,localId){
 if(!ROLE.test(localId)||isMaskWireRole(localId))throw new ApiError(400,'MASK_ROLE_INVALID','角色标识无效');
 const tag=await maskPartitionTag(maskId);
 const digest=(await sha256Hex(JSON.stringify(['mao-mask-role-v1',maskId,localId]))).slice(0,48);
 return 'mp1:'+tag+':'+digest;
}
export async function partitionRolePath(path,request){
 const match=/^(\/api\/(?:autonomy\/)?characters\/)([^/]+)(\/.*|$)/.exec(path);
 if(!match)return {path,localId:null};
 let localId;
 try{localId=decodeURIComponent(match[2]);}catch{return {path,localId:null};}
 if(!ROLE.test(localId)) return {path,localId:null};
 if(isMaskWireRole(localId))throw new ApiError(400,'MASK_ROLE_RESERVED','角色标识属于内部面具命名空间');
 const mask=readMaskContext(request);
 if(!mask)return {path,localId};
 const wire=await maskRoleWireId(mask,localId);
 return {path:match[1]+encodeURIComponent(wire)+match[3],localId,wire};
}
export async function requireActivityMask(request,activity){
 if(!activity)return;
 const mask=readMaskContext(request),tag=maskWireTag(activity.character_id);
 if(tag!==(mask?await maskPartitionTag(mask):'')){
  throw new ApiError(409,'MASK_CONTEXT_CHANGED','当前面具不能处理其他面具的活动');
 }
}
