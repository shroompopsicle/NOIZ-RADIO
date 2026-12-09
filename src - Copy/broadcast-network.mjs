import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseSunoUrl} from './suno.mjs';
export const networkVersion='10.0.0';
export const assetSlots=['logo','background','host','transition','intro','outro'];
export const paletteNames=['noiz','ice','violet','crimson'];
export const cleanText=(v,n=160)=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
export const songKey=t=>t?.url?crypto.createHash('sha256').update(t.url).digest('hex'):null;
export function plainLines(value){return String(value??'').slice(0,16000).split(/\r?\n/).map(x=>x.replace(/\[[^\]]*\]/g,'').trim()).filter(Boolean).slice(0,500).map(x=>x.slice(0,400));}
export function estimateLyrics(value,duration){const lines=plainLines(value);if(!lines.length||!Number.isFinite(duration)||duration<1)throw Error('Plain lyrics and a known track duration are required.');const start=Math.min(8,duration*.08),end=duration-Math.min(5,duration*.05);const weights=lines.map(x=>Math.max(3,Array.from(x).length));const total=weights.reduce((a,b)=>a+b,0);let elapsed=0;return lines.map((text,i)=>{const at=start+(end-start)*elapsed/total;elapsed+=weights[i];return {at,text};});}
export function validateTimedRows(rows){if(!Array.isArray(rows)||!rows.length||rows.length>500)throw Error('Expected 1–500 timestamped lines.');return rows.map(r=>{if(!Number.isFinite(r.at)||r.at<0||r.at>7200||typeof r.text!=='string')throw Error('Invalid lyric timestamp.');const row={at:r.at,text:cleanText(r.text,400)};if(Array.isArray(r.words)&&r.words.length<=200)row.words=r.words.map(w=>{if(!Number.isFinite(w.at)||w.at<r.at||w.at>7200||typeof w.text!=='string')throw Error('Invalid word timestamp.');return {at:w.at,text:cleanText(w.text,100)};}).sort((a,b)=>a.at-b.at);return row;}).sort((a,b)=>a.at-b.at);}
export async function alignLyrics(track,lyrics,{fetchFn=fetch}={}){const endpoint=process.env.LIVE_LYRIC_ALIGN_URL;if(!endpoint)throw Error('No alignment provider configured. Use manual timestamps or approximate timing.');const url=new URL(endpoint);if(url.protocol!=='https:'||url.username||url.password)throw Error('Alignment endpoint must use HTTPS.');const song=parseSunoUrl(track.url);const result=await fetchFn(url,{method:'POST',redirect:'error',headers:{'content-type':'application/json',...(process.env.LIVE_LYRIC_ALIGN_TOKEN?{authorization:'Bearer '+process.env.LIVE_LYRIC_ALIGN_TOKEN}:{})},body:JSON.stringify({song,lyrics:plainLines(lyrics).join('\n'),duration:track.duration}),signal:AbortSignal.timeout(Math.max(15000,Math.min(180000,Number(process.env.LIVE_LYRIC_ALIGN_TIMEOUT_MS)||90000)))});if(!result.ok)throw Error('Alignment service failed.');const raw=await result.text();if(raw.length>300000)throw Error('Alignment response too large.');return validateTimedRows(JSON.parse(raw).lines);}
export function mediaType(buf){if(buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';if(buf[0]===255&&buf[1]===216&&buf[2]===255)return 'image/jpeg';if(/^GIF8[79]a$/.test(buf.subarray(0,6).toString()))return 'image/gif';if(buf.subarray(0,4).toString()==='RIFF'&&buf.subarray(8,12).toString()==='WEBP')return 'image/webp';if(buf.subarray(4,8).toString()==='ftyp')return 'video/mp4';if(buf.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3])))return 'video/webm';return null;}
export class NetworkStore{
 constructor(file){this.file=file?path.join(path.dirname(file),'live-network-'+path.basename(file)):null;this.dir=this.file?this.file+'.media':null;this.data={lyrics:{},presets:{},history:[],assets:{}};if(this.file)try{Object.assign(this.data,JSON.parse(fs.readFileSync(this.file,'utf8')));}catch{} }
 save(){if(!this.file)return;fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify(this.data),{mode:0o600});fs.renameSync(this.file+'.tmp',this.file);}
 lyric(t){return this.data.lyrics[songKey(t)]||null;}
 setLyric(t,rows,source){const key=songKey(t);if(!key)throw Error('Track missing.');if(!rows.length)delete this.data.lyrics[key];else this.data.lyrics[key]={rows:validateTimedRows(rows),source};while(Object.keys(this.data.lyrics).length>500)delete this.data.lyrics[Object.keys(this.data.lyrics)[0]];this.save();}
 preset(name,settings){name=cleanText(name,60);if(!name||['__proto__','constructor','prototype'].includes(name))throw Error('Preset name required.');if(!Object.hasOwn(this.data.presets,name)&&Object.keys(this.data.presets).length>=30)throw Error('Maximum 30 presets.');this.data.presets[name]=settings;this.save();}
 archive(show){if(!show?.tracks?.length)return;this.data.history.unshift(show);this.data.history=this.data.history.slice(0,50);this.save();}
 upload(slot,base64){if(!assetSlots.includes(slot)||!this.dir)throw Error('Invalid media slot or persistent storage unavailable.');if(typeof base64!=='string'||base64.length>Math.ceil(8*1024*1024*4/3)+4||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))throw Error('Invalid or oversized media (8 MiB maximum).');const buf=Buffer.from(base64,'base64'),type=mediaType(buf);if(!type||buf.length>8*1024*1024||(['logo','host'].includes(slot)&&!type.startsWith('image/')))throw Error('Use PNG, JPEG, GIF, WebP or a supported muted video for this slot.');fs.mkdirSync(this.dir,{recursive:true});const file=path.join(this.dir,slot);fs.writeFileSync(file+'.tmp',buf,{mode:0o600});fs.renameSync(file+'.tmp',file);this.data.assets[slot]={type,rev:crypto.randomBytes(8).toString('hex')};this.save();}
 clear(slot){if(!assetSlots.includes(slot))throw Error('Invalid slot.');delete this.data.assets[slot];if(this.dir)fs.rmSync(path.join(this.dir,slot),{force:true});this.save();}
 media(slot){if(!assetSlots.includes(slot)||!this.dir||!this.data.assets[slot])return null;return {file:path.join(this.dir,slot),...this.data.assets[slot]};}
}

/** Only fetch explicitly exposed metadata via the same trusted Suno API as the player.
 * No authentication cookies, private media URLs, or guessed lyrics. */
export async function resolvePublicLyrics(raw,{fetchFn=fetch}={}){
 const uuid=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
 let link=parseSunoUrl(raw),songId=link.match(uuid)?.[0];
 for(let hop=0;!songId&&hop<5;hop++){
  const res=await fetchFn(link,{redirect:'manual',signal:AbortSignal.timeout(10000),headers:{accept:'text/html'}});
  if([301,302,303,307,308].includes(res.status)){const loc=res.headers.get('location');await res.body?.cancel();if(!loc)break;link=parseSunoUrl(new URL(loc,link).href);songId=link.match(uuid)?.[0];continue;}
  if(!res.ok)break;const html=await res.text();if(html.length>3000000)throw Error('Suno response too large.');songId=html.match(/(?:suno\.com\/song\/|"id"\s*:\s*")([0-9a-f-]{36})/i)?.[1];break;
 }
 if(!songId)throw Error('No Suno song ID. Paste creator-authorized lyrics instead.');
 const res=await fetchFn(`https://studio-api.prod.suno.com/api/clip/${songId}`,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{accept:'application/json'}});
 if(!res.ok)throw Error('Suno lyric metadata is unavailable.');const body=await res.text();if(body.length>400000)throw Error('Suno response too large.');const data=JSON.parse(body),clip=data.clip||data;if(clip.is_public===false||clip.is_private===true)throw Error('No public lyric metadata.');
 const text=clip.metadata?.prompt||clip.lyrics;const timed=clip.metadata?.timed_lyrics||clip.timed_lyrics;let rows=null;try{if(timed)rows=validateTimedRows(timed);}catch{/* unsupported schema: use plain lyric fallback */}
 if(!rows&&(typeof text!=='string'||!text.trim()))throw Error('Suno did not expose lyrics. Paste creator-authorized lyrics instead.');return {text:typeof text==='string'?text.slice(0,16000):'',rows};
}
