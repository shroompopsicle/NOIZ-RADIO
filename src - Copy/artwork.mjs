/** Bounded, independent Suno cover recovery. No credentials, no arbitrary hosts. */
import { createHash } from 'node:crypto';
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export function sunoArtworkUrl(raw){
  if(typeof raw!=='string'||raw.length>2048)return null;
  try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^(?:cdn\d*|images)\.suno\.ai$/i.test(u.hostname)?u.href:null;}catch{return null;}
}
export function artworkCandidates(clip={},tags={},embedded={},id=null){
  const values=[clip.image_url,clip.imageUrl,clip.image_large_url,clip.imageLargeUrl,clip.cover_url,clip.coverUrl, tags['og:image:secure_url'],tags['og:image'],tags['og:image:url'],tags['twitter:image'],tags['twitter:image:src'],embedded.image_url,embedded.image_large_url,embedded.imageUrl,embedded.imageLargeUrl];
  // Conventional image paths are only candidates; the downloader verifies actual image bytes.
  if(UUID.test(id||''))values.push(`https://cdn1.suno.ai/image_${id.toLowerCase()}.jpeg`,`https://cdn2.suno.ai/image_large_${id.toLowerCase()}.jpeg`);
  return [...new Set(values.map(sunoArtworkUrl).filter(Boolean))];
}
const MAX_BYTES=2*1024*1024;
function extension(b){
  if(b.length<12)return null;
  if(b[0]===0xff&&b[1]===0xd8&&b[2]===0xff)return 'jpg';
  if(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
  if(b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP')return 'webp';
  if(/^GIF8[79]a$/.test(b.toString('ascii',0,6)))return 'gif';
  return null;
}
export async function downloadArtwork(raw,{fetchFn=fetch,signal}={}){
  const url=sunoArtworkUrl(raw);if(!url)return null;
  let response,reader;
  try{
    const timeout=AbortSignal.timeout(3500);
    response=await fetchFn(url,{redirect:'error',headers:{accept:'image/*'},signal:signal?AbortSignal.any([signal,timeout]):timeout});
    if(!response.ok||Number(response.headers.get('content-length')||0)>MAX_BYTES)return null;
    if(!response.body)return null;
    reader=response.body.getReader();const chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)return null;chunks.push(Buffer.from(value));}
    const buffer=Buffer.concat(chunks,size),ext=extension(buffer);if(!ext)return null;
    return {url,buffer,name:`noiz-cover-${createHash('sha256').update(buffer).digest('hex').slice(0,16)}.${ext}`};
  }catch{return null;}finally{try{if(reader)await reader.cancel();else await response?.body?.cancel();}catch{}}
}
export class ArtworkCache{
  constructor({fetchFn=fetch,ttlMs=30*60*1000,maxBytes=12*1024*1024,now=Date.now}={}){Object.assign(this,{fetchFn,ttlMs,maxBytes,now});this.entries=new Map();this.bytes=0;}
  async resolve(candidates,{signal}={}){
    const deadline=AbortSignal.timeout(8500);const combined=signal?AbortSignal.any([signal,deadline]):deadline;
    for(const url of [...new Set(candidates.map(sunoArtworkUrl).filter(Boolean))].slice(0,8)){
      if(combined.aborted)return null;
      const old=this.entries.get(url);
      if(old){this.entries.delete(url);this.bytes-=old.asset.buffer.length;if(old.until>this.now()){this.entries.set(url,old);this.bytes+=old.asset.buffer.length;return old.asset;}}
      const asset=await downloadArtwork(url,{fetchFn:this.fetchFn,signal:combined});if(!asset||combined.aborted)continue;
      const previous=this.entries.get(url);if(previous)this.bytes-=previous.asset.buffer.length;
      this.entries.delete(url);this.entries.set(url,{asset,until:this.now()+this.ttlMs});this.bytes+=asset.buffer.length;
      while(this.bytes>this.maxBytes||this.entries.size>64){const [key,value]=this.entries.entries().next().value;this.entries.delete(key);this.bytes-=value.asset.buffer.length;}
      return asset;
    }return null;
  }
}
