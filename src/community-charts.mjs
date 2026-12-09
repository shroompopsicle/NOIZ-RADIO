/** NOIZ community charts: old permanent votes remain valid in All Time.
 * Time-based charts start collecting votes only when this release is installed.
 * No synthetic timestamps are assigned to historical likes.
 */

const HOUR=3600000, DAY=24*HOUR, WEEK=7*DAY;
const MAX_EVENTS=100000;
const knownTracks=s=>({...s?.likedTracks,...s?.library?.tracks});
export function chartWeekStart(time=Date.now()){
  const local=new Date(time+2*HOUR); // Monday at 00:00 Africa/Johannesburg (UTC+02, no DST)
  const weekday=(local.getUTCDay()+6)%7;
  return Date.UTC(local.getUTCFullYear(),local.getUTCMonth(),local.getUTCDate()-weekday)-2*HOUR;
}
export function addLikeEvent(events,url,userId,at=Date.now()){
  if(!Array.isArray(events)||!url||!/^\d{15,25}$/.test(String(userId)))throw Error('Invalid community Like event.');
  if(events.some(e=>e?.url===url&&String(e.userId)===String(userId)))return false;
  events.push({url,userId:String(userId),at});
  if(events.length>MAX_EVENTS)events.splice(0,events.length-MAX_EVENTS);
  return true;
}
export function periodLikedTracks(s,from,to=Infinity,limit=20){
  const known=knownTracks(s),totals=new Map();
  for(const event of s?.likeEvents||[]){
    if(!event||!(event.at>=from&&event.at<to)||!known[event.url]||known[event.url]?.provider!=='suno')continue;
    const votes=totals.get(event.url)||new Set();votes.add(String(event.userId));totals.set(event.url,votes);
  }
  return [...totals.entries()].map(([url,voters])=>({track:known[url],count:voters.size}))
    .sort((a,b)=>b.count-a.count||String(a.track.title).localeCompare(String(b.track.title)))
    .slice(0,Math.max(1,Math.min(20,limit)));
}
export function weeklyHot(s,now=Date.now(),limit=20){return periodLikedTracks(s,chartWeekStart(now),now+1,limit);}
export function risingTracks(s,now=Date.now(),limit=20){
  const from=now-7*DAY;
  return periodLikedTracks(s,from,now+1,20).map(x=>{
    const plays=Math.max(0,Number(s?.library?.tracks?.[x.track.url]?.plays)||0);
    return {...x,score:x.count/Math.sqrt(Math.max(1,plays))};
  }).sort((a,b)=>b.score-a.score||b.count-a.count).slice(0,limit);
}
export function uniqueFanArtists(s,limit=20){
  const creators=new Map(),known=knownTracks(s);
  for(const t of Object.values(known)){
    if(t?.provider!=='suno'||!t?.url)continue;
    const voters=s?.likes?.[t.url];if(!Array.isArray(voters))continue;
    const artist=String(t.artist||'Unknown creator').trim()||'Unknown creator',key=artist.toLocaleLowerCase('en');
    const item=creators.get(key)||{artist,fans:new Set(),tracks:new Set()};
    for(const id of voters)item.fans.add(String(id));
    item.tracks.add(t.url);creators.set(key,item);
  }
  return [...creators.values()].filter(x=>x.fans.size).map(x=>({artist:x.artist,count:x.fans.size,tracks:x.tracks.size}))
    .sort((a,b)=>b.count-a.count||a.artist.localeCompare(b.artist)).slice(0,Math.max(1,Math.min(20,limit)));
}
export function underRadar(s,limit=20){
  const known=knownTracks(s);
  return Object.values(known).filter(t=>t?.provider==='suno'&&t.url).map(track=>({track,count:new Set(s?.likes?.[track.url]||[]).size})).map(x=>{
    const plays=Math.max(0,Number(s?.library?.tracks?.[x.track.url]?.plays)||0);
    return {...x,plays,ratio:plays?x.count/plays:0};
  }).filter(x=>x.plays>=3&&x.count>=2)
    .sort((a,b)=>b.ratio-a.ratio||b.count-a.count).slice(0,limit);
}
export function freshTracks(s,now=Date.now(),limit=20){
  return Object.values(s?.library?.tracks||{}).filter(t=>t?.provider==='suno'&&Number(t.addedAt)>now-48*HOUR&&Number(t.addedAt)<=now)
    .sort((a,b)=>Number(b.addedAt)-Number(a.addedAt)).slice(0,Math.max(1,Math.min(20,limit)))
    .map(track=>({track,count:new Set(s?.likes?.[track.url]||[]).size}));
}
export function previousWeekPosition(s,url,now=Date.now()){
  const last=chartWeekStart(now)-WEEK;
  const pos=periodLikedTracks(s,last,last+WEEK,20).findIndex(x=>x.track.url===url);
  return pos<0?null:pos+1;
}
export function weeklyHallOfFame(s,now=Date.now(),weeks=8){
  const start=chartWeekStart(now),winners=[];
  for(let i=1;i<=weeks;i++){
    const from=start-i*WEEK,top=periodLikedTracks(s,from,from+WEEK,1)[0];
    if(top)winners.push({...top,weekStart:from});
  }
  return winners;
}
export function personalLikedTracks(s,userId,limit=20){
  const known=knownTracks(s);
  return Object.values(known).filter(t=>t?.provider==='suno'&&t.url&&Array.isArray(s?.likes?.[t.url])&&s.likes[t.url].includes(String(userId)))
    .map(track=>({track,count:new Set(s.likes[track.url]).size})).sort((a,b)=>b.count-a.count||(Number(b.track.lastPlayed)||0)-(Number(a.track.lastPlayed)||0))
    .slice(0,limit);
}
export function chartMovement(currentPosition,previousPosition){
  if(!previousPosition)return '🆕';
  const delta=previousPosition-currentPosition;
  return delta>0?`⬆️${delta}`:delta<0?`⬇️${Math.abs(delta)}`:'↔️';
}
export function genreTop(s,genre,limit=20){
  if(!['heavy','industrial','melodic','chill'].includes(genre))return [];
  return Object.values(s?.library?.tracks||{}).filter(t=>t?.provider==='suno'&&(t.tags||[]).includes(genre))
    .map(track=>({track,count:new Set(s?.likes?.[track.url]||[]).size})).filter(x=>x.count>0)
    .sort((a,b)=>b.count-a.count||a.track.title.localeCompare(b.track.title)).slice(0,Math.max(1,Math.min(20,limit)));
}
export const CHART_TABS=Object.freeze(['alltime','weekly','rising','artists','fans','underrated','fresh','hall','genre']);
