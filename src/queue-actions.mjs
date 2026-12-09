/** Permission-checked live queue manipulation (no Discord dependencies). */
const cap = (x,n) => String(x || 'Unknown').replace(/[\r\n\t]/g,' ').slice(0,n);
const allowed = (song,userId) => Boolean(song && !song.auto && song.requestedBy === userId);
export function actionPolicy(song,userId,isMod) {return {move:false,remove:allowed(song,userId),replace:allowed(song,userId)};}
export function actionQueue(s, {action,id,position}, userId, isMod) {
  const rows=s.queue.snapshot();const ix=rows.findIndex(x=>x.id===id);
  if(ix<0)throw Error('This track has already left the queue. Refresh to select another.');
  const item=rows[ix];
  if(action==='remove') {
    if(!allowed(item,userId))throw Error('You can only remove your own queued song.');
    const removed=s.queue.remove(id,userId,false);
    s.invalidatePrefetch?.();
    return `Removed ${cap(removed.title,65)}.`;
  }
  throw Error('Queue order is locked. You may only remove or replace your own songs.');
}
