/** Persistent community Suno library. Stores metadata and track links, never audio rights. */
import { parseTrackUrl } from './links.mjs';
const cap=(a,n)=>a.slice(-n);
const clean=s=>String(s||'').replace(/[\r\n\t]/g,' ').trim();
export const RADIO_MOODS=Object.freeze(['all','heavy','industrial','melodic','chill']);
export function playlistName(name){const n=clean(name).slice(0,38);if(!/^[\p{L}\p{N} _.-]{1,38}$/u.test(n))throw Error('Use 1–38 letters, numbers, spaces, dashes or dots in playlist names.');return n;}
export class MusicLibrary {
  constructor(saved={}, legacyHistory=[]) {
    this.tracks=(saved.tracks&&typeof saved.tracks==='object'&&!Array.isArray(saved.tracks))?saved.tracks:{};
    this.playlists=(saved.playlists&&typeof saved.playlists==='object'&&!Array.isArray(saved.playlists))?saved.playlists:{};
    this.favorites=(saved.favorites&&typeof saved.favorites==='object'&&!Array.isArray(saved.favorites))?saved.favorites:{};
    for(const track of legacyHistory)if(track?.url&&!this.tracks[track.url])this.remember(track);
  }
  remember(t){
    if(!t?.url||!['suno','youtube'].includes(t.provider))return;
    const url=parseTrackUrl(t.url).url;
    if(!this.tracks[url]&&Object.keys(this.tracks).length>=1200){
      const oldest=Object.entries(this.tracks).sort((a,b)=>(a[1].addedAt||0)-(b[1].addedAt||0))[0]?.[0];if(oldest)delete this.tracks[oldest];
    }
    const existing=this.tracks[url]||{};
    this.tracks[url]={...existing,url,private:!!(existing.private||t.private),provider:t.provider,title:clean(t.title).slice(0,95)||'Unknown song',artist:clean(t.artist).slice(0,75)||'Suno creator',coverUrl:t.coverUrl||existing.coverUrl||null,duration:Number.isFinite(t.duration)?t.duration:null,addedAt:existing.addedAt||Date.now(),plays:existing.plays||0,lastPlayed:existing.lastPlayed||0,tags:Array.isArray(existing.tags)?existing.tags.filter(x=>RADIO_MOODS.includes(x)&&x!=='all').slice(0,4):[]};
    return this.tracks[url];
  }
  played(t){const saved=this.remember(t);if(saved){saved.plays=(saved.plays||0)+1;saved.lastPlayed=Date.now();}}
  find(term='',limit=20){const q=clean(term).toLowerCase();return Object.values(this.tracks).filter(t=>!q||`${t.title} ${t.artist} ${(t.tags||[]).join(' ')}`.toLowerCase().includes(q)).sort((a,b)=>(b.lastPlayed||b.addedAt||0)-(a.lastPlayed||a.addedAt||0)).slice(0,Math.min(limit,50));}
  creators(limit=15){const c=new Map();for(const t of Object.values(this.tracks)){const name=t.artist||'Unknown';const row=c.get(name)||{name,tracks:0,plays:0};row.tracks++;row.plays+=t.plays||0;c.set(name,row);}return [...c.values()].sort((a,b)=>b.tracks-a.tracks||b.plays-a.plays).slice(0,limit);}
  playlistNames(){return Object.keys(this.playlists).sort();}
  create(name){const n=playlistName(name);if(this.playlists[n])throw Error('That playlist already exists.');if(Object.keys(this.playlists).length>=30)throw Error('Maximum 30 playlists.');this.playlists[n]=[];return n;}
  add(name,url){const n=playlistName(name),list=this.playlists[n];if(!list)throw Error('Playlist not found. Create it first with /lists create.');const target=parseTrackUrl(url).url;if(!this.tracks[target])throw Error('Add this song to the music library with /play or /favorite first.');if(list.includes(target))return false;if(list.length>=100)throw Error('Playlist is full (100 songs).');list.push(target);return true;}
  remove(name,url){const n=playlistName(name),list=this.playlists[n];if(!list)throw Error('Playlist not found.');const target=parseTrackUrl(url).url;const index=list.indexOf(target);if(index<0)throw Error('Song is not in that playlist.');list.splice(index,1);return true;}
  getPlaylist(name){const n=playlistName(name);if(!this.playlists[n])throw Error('Playlist not found.');return this.playlists[n].map(u=>this.tracks[u]).filter(Boolean);}
  favorite(user,url){if(!/^\d{15,25}$/.test(String(user)))throw Error('Invalid listener.');const id=String(user),target=parseTrackUrl(url).url;if(!this.tracks[target])throw Error('The song must be in the music library first.');const list=this.favorites[id]||[];if(list.includes(target)){this.favorites[id]=list.filter(x=>x!==target);return false;}this.favorites[id]=cap([...list,target],150);if(Object.keys(this.favorites).length>350)delete this.favorites[Object.keys(this.favorites)[0]];return true;}
  userFavorites(user){return (this.favorites[String(user)]||[]).map(u=>this.tracks[u]).filter(Boolean);}
  favoriteCount(url){return Object.values(this.favorites).reduce((n,list)=>n+(list.includes(url)?1:0),0);}
  tag(url,mood,enabled=true){
    if(!RADIO_MOODS.includes(mood)||mood==='all')throw Error('Choose a valid mood: heavy, industrial, melodic or chill.');
    const target=parseTrackUrl(url).url,track=this.tracks[target];
    if(!track)throw Error('Play or register this song before tagging it.');
    const existing=new Set(track.tags||[]);
    if(enabled)existing.add(mood);else existing.delete(mood);
    track.tags=[...existing].filter(x=>RADIO_MOODS.includes(x)&&x!=='all').slice(0,4);
    return track.tags;
  }
  discover(mode='trending',limit=8){
    const songs=Object.values(this.tracks).filter(t=>t.provider==='suno');
    const sorted=[...songs];
    if(mode==='new')sorted.sort((a,b)=>(b.addedAt||0)-(a.addedAt||0));
    else if(mode==='underrated')sorted.sort((a,b)=>(a.plays||0)-(b.plays||0)||(a.lastPlayed||0)-(b.lastPlayed||0));
    else sorted.sort((a,b)=>(b.plays||0)-(a.plays||0)||(b.lastPlayed||0)-(a.lastPlayed||0));
    return sorted.slice(0,Math.max(1,Math.min(20,limit)));
  }
  pick(mode='smart',{blocked=new Set(),recent=[],likes={},mood='all',random=Math.random}={}){
    let all=Object.values(this.tracks).filter(t=>(t.provider==='suno'||(t.provider==='youtube'&&process.env.YOUTUBE_ENABLED==='true'))&&!blocked.has(t.url));
    if(!all.length)return null;
    // An untagged library must remain playable; mood filtering applies when tagged matches exist.
    if(mood!=='all'&&RADIO_MOODS.includes(mood)){
      const tagged=all.filter(t=>(t.tags||[]).includes(mood));
      if(tagged.length)all=tagged;
    }
    const recentUrls=new Set(recent.slice(0,12).map(t=>t.url));
    if(all.some(t=>!recentUrls.has(t.url)))all=all.filter(t=>!recentUrls.has(t.url));
    const lastArtists=new Set(recent.slice(0,3).map(t=>clean(t.artist).toLowerCase()).filter(Boolean));
    // Avoid the previous three creators only when a different creator is available.
    if(all.some(t=>!lastArtists.has(clean(t.artist).toLowerCase())))all=all.filter(t=>!lastArtists.has(clean(t.artist).toLowerCase()));
    const roll=()=>Math.min(.999999999999,Math.max(0,Number(random())||0));
    if(mode==='random')return all[Math.floor(roll()*all.length)];
    if(mode==='discover'){
      // Rotate into the least-played material; ties rotate randomly rather than always selecting the same URL.
      const least=Math.min(...all.map(t=>Number(t.plays)||0));
      const shortlist=all.filter(t=>(Number(t.plays)||0)===least);
      return shortlist[Math.floor(roll()*shortlist.length)];
    }
    // SMART radio reserves a modest discovery share for less-played eligible
    // tracks. Existing mood, recent-song and recent-artist exclusions apply first.
    if(mode==='smart'&&all.length>1&&roll()<0.15){
      const least=Math.min(...all.map(t=>Number(t.plays)||0));
      const underplayed=all.filter(t=>(Number(t.plays)||0)<=least+1);
      return underplayed[Math.floor(roll()*underplayed.length)];
    }
    if(mode==='favorites'){
      const favs=all.filter(t=>(likes[t.url]?.length||0)>0);
      if(favs.length)all=favs;
    }
    const weighted=all.map(t=>{
      const popularity=(likes[t.url]?.length||0); // Community popularity comes from one-per-listener hearts, not private bookmarks.
      const playPenalty=Math.log2((t.plays||0)+1);
      const recencyPenalty=t.lastPlayed?Math.max(0,1-(Date.now()-t.lastPlayed)/86400000):0;
      return {track:t,weight:Math.max(.35,1+Math.min(12,popularity)*1.5-playPenalty-recencyPenalty)};
    });
    const total=weighted.reduce((sum,x)=>sum+x.weight,0);let sample=roll()*total;
    for(const x of weighted){sample-=x.weight;if(sample<=0)return x.track;}
    return weighted.at(-1).track;
  }
  snapshot(){return {tracks:this.tracks,playlists:this.playlists,favorites:this.favorites};}
}
