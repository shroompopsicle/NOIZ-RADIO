/** Per-listener ephemeral navigation. No drawer or page state is shared. */
import { panelPayload } from './view.mjs';
export const views = new Map();
export function stateFor(userId){
  let v=views.get(userId);
  if(!v){v={drawer:'closed',queuePage:0,reorderPage:0,topPage:0,selectedId:null,queueTab:'queue',chartTab:'alltime',genre:'heavy',searchTerm:'',rouletteUrl:null};views.set(userId,v);}
  return v;
}
export function openFor(userId,drawer){
  const v=stateFor(userId);
  v.drawer=drawer;
  if(drawer==='top20'||drawer==='charts'){v.topPage=0;if(drawer==='charts')v.chartTab='alltime';}
  if(drawer==='queue')v.queueTab='queue';
  if(drawer==='reorder')v.selectedId=null;
  return v;
}
export function privatePayload(station,userId){
  const v=stateFor(userId);
  // Inherit station methods (including progress()), but override UI-only fields.
  const snapshot=Object.create(station);
  snapshot.panelDrawer=v.drawer;
  snapshot.queuePanelPage=v.queuePage;
  snapshot.reorderPanelPage=v.reorderPage;
  snapshot.topPanelPage=v.topPage;
  snapshot.panelSelectedId=v.selectedId;
  snapshot.panelUserId=String(userId);
  snapshot.panelQueueTab=v.queueTab;
  snapshot.panelChartTab=v.chartTab;
  snapshot.panelGenre=v.genre;
  snapshot.panelSearchTerm=v.searchTerm;
  return panelPayload(snapshot);
}
export function changePage(userId,drawer,direction){
  const v=stateFor(userId);
  if(v.drawer!==drawer && !(v.drawer==='queue'&&drawer==='reorder'))throw Error('That private menu has changed. Reopen it from the player.');
  const key={queue:'queuePage',reorder:'reorderPage',top20:'topPage',charts:'topPage'}[drawer];
  if(!key)throw Error('Unknown private page.');
  v[key]=Math.max(0,v[key]+(direction==='next'?1:direction==='prev'?-1:0));
  return v;
}
