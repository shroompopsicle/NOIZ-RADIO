/** Safe public metadata for FAKE IT RADIO web visuals.
 * Deliberately excludes Suno share URLs, user IDs, permissions, secrets, registered audio and the full library.
 */
const txt=(v,n)=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,n);
function image(url){
  if(typeof url!=='string'||url.length>1200)return null;
  try{const u=new URL(url);if(u.protocol!=='https:')return null;
    const host=u.hostname.toLowerCase();
    if(host==='i.ytimg.com'||host==='img.youtube.com'||host==='cdn.discordapp.com'||host==='cdn1.suno.ai'||host==='cdn2.suno.ai'||host==='cdn3.suno.ai'||host==='cdn4.suno.ai'||host.endsWith('.suno.ai')||host==='images.suno.ai')return u.href;
  }catch{}return null;
}
function track(t){if(!t)return null;return {id:Number(t.id)||0,title:txt(t.title,110),artist:txt(t.artist,85),coverUrl:image(t.coverUrl),duration:Number.isFinite(t.duration)?t.duration:null,provider:t.provider==='youtube'?'youtube':'suno',votes:Math.max(0,Number(t.votes)||0),pending:t.state==='pending',auto:Boolean(t.auto)};}
export function publicLiveState(snapshot){
  const src=snapshot||{};
  return {version:txt(src.version,30),fightClubActive:Boolean(src.fightClubActive),connected:Boolean(src.connected),status:['playing','paused','standby','offline'].includes(src.status)?src.status:'offline',current:track(src.current),queue:Array.isArray(src.queue)?src.queue.slice(0,150).map(track):[],progress:Math.max(0,Number(src.progress)||0),autoEnabled:Boolean(src.autoEnabled),alwaysOn:Boolean(src.alwaysOn),loopTrack:Boolean(src.loopTrack),stats:{tracks:Math.max(0,Number(src.stats?.tracks)||0),seconds:Math.max(0,Number(src.stats?.seconds)||0)},waveform:Array.from({length:64},(_,i)=>Math.max(0,Math.min(100,Math.round(Number(src.waveform?.[i])||0)))),serverTime:Date.now()};
}
