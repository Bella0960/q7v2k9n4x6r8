// Pure MAO v14 desktop insertion helper for coordinator-owned launcher integration.
// Must not be called to activate until agreed route/backup/browser gates are complete.
export const DESKTOP_ENTRY=Object.freeze({id:'app_second_chapter',name:'第二序章',href:'second-chapter/index.html',icon:'second-chapter/icon.svg'});
export function insertSecondChapter(layout,{featureReady=false}={}){
  if(!featureReady)return {changed:false,layout};
  if(!layout||layout.v!==14||!Array.isArray(layout.pages)||!layout.pages.length||
      !layout.pages.every(p=>Array.isArray(p))||!Array.isArray(layout.dock)||!Array.isArray(layout.removed))throw Error('invalid desktop layout');
  const id=DESKTOP_ENTRY.id;
  if(layout.pages.some(p=>p.includes(id))||layout.dock.includes(id)||layout.removed.includes(id))return {changed:false,layout};
  let index=layout.pages.findIndex(p=>p.includes('app_dreamtravel')||p.includes('app_novelstudio'));
  if(index<0)index=Math.min(2,layout.pages.length-1);
  const pages=layout.pages.map(p=>p.slice()),page=pages[index];
  let anchor=page.indexOf('app_dreamtravel');if(anchor<0)anchor=page.indexOf('app_novelstudio');
  page.splice(anchor<0?page.length:anchor+1,0,id);
  return {changed:true,layout:{...layout,pages,dock:layout.dock.slice(),removed:layout.removed.slice()}};
}
