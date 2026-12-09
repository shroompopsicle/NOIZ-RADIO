/** Short creator-assigned cover only. Never fetch a full-song video for artwork. */
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sunoArtworkUrl,downloadArtwork} from './artwork.mjs';
export const MAX_COVER_SOURCE_BYTES=3*1024*1024;
export const MAX_ANIMATED_COVER_BYTES=2*1024*1024;
export function coverAnimationUrl(raw){
 const url=sunoArtworkUrl(raw);if(!url)return null;
 return /\.(?:mp4|gif|webp)$/i.test(new URL(url).pathname)?url:null;
}
export function coverAnimationFromClip(clip={}){
 // These explicitly designate cover art, unlike video_url or og:video.
 const full=new Set([clip.video_url,clip.videoUrl].map(coverAnimationUrl).filter(Boolean));
 return [clip.video_cover_url,clip.videoCoverUrl].map(coverAnimationUrl).find(url=>url&&!full.has(url))||null;
}
async function boundedGet(url,fetchFn,signal){
 let res,reader;
 try{
  res=await fetchFn(url,{redirect:'error',headers:{accept:'video/mp4, image/gif, image/webp'},signal});
  if(!res.ok||Number(res.headers.get('content-length')||0)>MAX_COVER_SOURCE_BYTES||!res.body)return null;
  reader=res.body.getReader();const chunks=[];let bytes=0;
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>MAX_COVER_SOURCE_BYTES)return null;chunks.push(Buffer.from(value));}
  return Buffer.concat(chunks,bytes);
 }finally{try{if(reader)await reader.cancel();else await res?.body?.cancel();}catch{}}
}
function run(bin,args,{signal,maxBytes}){
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(Error('Cover job cancelled'));return;}
  const proc=spawn(bin,args,{stdio:['ignore','pipe','ignore'],signal,killSignal:'SIGKILL'});const chunks=[];let n=0,over=false;
  proc.stdout.on('data',chunk=>{n+=chunk.length;if(n>maxBytes){over=true;proc.kill('SIGKILL');return;}if(!over)chunks.push(chunk);});
  proc.once('error',reject);proc.once('close',code=>code===0&&!over&&!signal.aborted?resolve(Buffer.concat(chunks,n)):reject(Error('Cover processing failed or exceeded limits')));
 });
}
export async function encodeCoverGif(source,{signal}={}){
 const deadline=AbortSignal.timeout(9000);signal=signal?AbortSignal.any([signal,deadline]):deadline;
 const dir=await mkdtemp(join(tmpdir(),'noiz-cover-'));
 try{
  const file=join(dir,'cover.mp4');await writeFile(file,source);
  const probe=await run('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-show_entries','format=duration:stream=codec_type,width,height','-of','json',file],{signal,maxBytes:8192});
  const data=JSON.parse(probe),duration=Number(data.format?.duration),video=data.streams?.find(s=>s.codec_type==='video');
  if(!video||!Number.isFinite(duration)||duration<=0||duration>15||video.width<1||video.height<1||video.width>1920||video.height>1920)return null;
  // A 256px, 8 fps loop with a global palette; single-threaded.
  return await run('ffmpeg',['-nostdin','-v','error','-protocol_whitelist','file,pipe','-threads','1','-filter_complex_threads','1','-i',file,'-t','10','-an','-sn','-dn','-filter_complex','[0:v:0]fps=8,scale=256:256:force_original_aspect_ratio=decrease:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer','-loop','0','-f','gif','pipe:1'],{signal,maxBytes:MAX_ANIMATED_COVER_BYTES});
 }catch{return null;}finally{await rm(dir,{recursive:true,force:true}).catch(()=>{});}
}
export async function downloadAnimatedCover(raw,{fetchFn=fetch,signal,encode=encodeCoverGif}={}){
 const url=coverAnimationUrl(raw);if(!url)return null;
 const deadline=AbortSignal.timeout(15000);const combined=signal?AbortSignal.any([signal,deadline]):deadline;
 try{
  if(/\.(gif|webp)$/i.test(new URL(url).pathname))return await downloadArtwork(url,{fetchFn,signal:combined});
  const source=await boundedGet(url,fetchFn,combined);
  if(!source||source.length<16||source.toString('ascii',4,8)!=='ftyp'||combined.aborted)return null;
  const buffer=await encode(source,{signal:combined});
  if(!Buffer.isBuffer(buffer)||buffer.length<13||buffer.length>MAX_ANIMATED_COVER_BYTES||!/^GIF8[79]a$/.test(buffer.toString('ascii',0,6))||combined.aborted)return null;
  return {url,buffer,name:`noiz-motion-${createHash('sha256').update(buffer).digest('hex').slice(0,16)}.gif`};
 }catch{return null;}
}
export class AnimatedCoverCache{
 constructor({fetchFn=fetch,encode=encodeCoverGif,now=Date.now,ttlMs=30*60*1000,maxBytes=12*1024*1024}={}){Object.assign(this,{fetchFn,encode,now,ttlMs,maxBytes});this.entries=new Map();this.bytes=0;}
 async resolve(raw,{signal}={}){
  const url=coverAnimationUrl(raw);if(!url||signal?.aborted)return null;
  const old=this.entries.get(url);if(old){this.entries.delete(url);this.bytes-=old.asset?.buffer.length||0;if(old.until>this.now()){this.entries.set(url,old);this.bytes+=old.asset?.buffer.length||0;return old.asset;}}
  const asset=await downloadAnimatedCover(url,{fetchFn:this.fetchFn,signal,encode:this.encode});if(signal?.aborted)return null;
  const previous=this.entries.get(url);if(previous)this.bytes-=previous.asset?.buffer.length||0;
  this.entries.delete(url);this.entries.set(url,{asset,until:this.now()+(asset?this.ttlMs:60000)});this.bytes+=asset?.buffer.length||0;
  while(this.bytes>this.maxBytes||this.entries.size>64){const [key,value]=this.entries.entries().next().value;this.entries.delete(key);this.bytes-=value.asset?.buffer.length||0;}
  return asset;
 }
}
