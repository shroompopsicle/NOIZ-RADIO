/** Permanent one-like-per-listener song rankings and per-creator totals. */
export function topLikedTracks(station, limit=20) {
  const known={...(station?.likedTracks||{}), ...(station?.library?.tracks||{})};
  return Object.values(known).filter(t=>t?.provider==='suno' && t.url).map(t=>({
    track:t,
    count:new Set(Array.isArray(station?.likes?.[t.url]) ? station.likes[t.url].map(String) : []).size,
  })).filter(x=>x.count>0).sort((a,b)=>b.count-a.count ||
    (Number(b.track.lastPlayed)||0)-(Number(a.track.lastPlayed)||0) ||
    String(a.track.title||'').localeCompare(String(b.track.title||'')))
    .slice(0,Math.min(20,Math.max(1,Math.floor(Number(limit)||20))));
}
/** Sum song-like counts, not distinct listeners across a creator's catalog. */
export function topLikedArtists(station, limit=20){
  const known={...(station?.likedTracks||{}), ...(station?.library?.tracks||{})};
  const totals=new Map();
  for(const t of Object.values(known)){
    if(t?.provider!=='suno'||!t.url)continue;
    const count=new Set(Array.isArray(station?.likes?.[t.url])?station.likes[t.url].map(String):[]).size;
    if(!count)continue;
    const name=String(t.artist||'Unknown creator').trim()||'Unknown creator';
    const key=name.toLocaleLowerCase('en');
    const previous=totals.get(key);
    if(previous)previous.count+=count;
    else totals.set(key,{artist:name,count});
  }
  return [...totals.values()].sort((a,b)=>b.count-a.count||a.artist.localeCompare(b.artist))
    .slice(0,Math.min(20,Math.max(1,Math.floor(Number(limit)||20))));
}
