/** Persistent positive community votes. A song is liked once per Discord user,
 * even when it returns to AUTO DJ later; unlike private favorites, likes never toggle off.
 */
import { parseTrackUrl } from './links.mjs';
import { createHash } from 'node:crypto';
export function songFingerprint(url){return createHash('sha256').update(String(url||'')).digest('hex').slice(0,12);}
export function addSongLike(likes,userId,rawUrl,activeSongs=[]){
  if(!/^\d{15,25}$/.test(String(userId)))throw Error('Invalid Discord listener.');
  if(!rawUrl)throw Error('Choose a song in Queue or start playback first.');
  const url=parseTrackUrl(rawUrl).url;
  if(!activeSongs.some(t=>t&&t.url===url&&t.state!=='pending'))throw Error('That song is no longer playing or waiting in the queue.');
  const current=Array.isArray(likes[url])?[...new Set(likes[url].map(String))]:[];
  if(current.includes(String(userId)))return {count:current.length,added:false,url};
  likes[url]=[...current,String(userId)];
  return {count:likes[url].length,added:true,url};
}
export function hasSongLike(likes,userId,rawUrl){
  if(!rawUrl)return false;
  try{return Array.isArray(likes[parseTrackUrl(rawUrl).url])&&likes[parseTrackUrl(rawUrl).url].includes(String(userId));}catch{return false;}
}
