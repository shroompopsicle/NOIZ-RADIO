import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {VISUALS,CUES} from './fight-core.mjs';
const exec=promisify(execFile), base=fileURLToPath(new URL('../fight-assets/',import.meta.url));
const LIMIT=8*1024*1024, QUOTA=400*1024*1024;
const imageExt=new Set(['.png','.jpg','.jpeg','.gif','.webp','.mp4','.webm']), audioExt=new Set(['.mp3','.wav','.m4a','.aac','.ogg','.flac']);
export function assetPath(core,slot,scope='effective'){const item=scope==='global'?core.data.media[slot]:core.asset(slot);if(item&&/^[a-f0-9-]{36}\.(png|jpg|jpeg|gif|webp|mp4|webm|mp3|wav|m4a|aac|ogg|flac)$/.test(item.file)){const file=path.join(core.dir,'media',item.file);if(fs.existsSync(file))return file;}for(const ext of ['.png','.gif']){const file=path.join(base,slot+ext);if(fs.existsSync(file))return file;}return null;}
export async function storeMedia(core,slot,attachment,{fetchFn=fetch}={}){
 const ext=path.extname(String(attachment?.name||'')).toLowerCase(), audio=Object.hasOwn(CUES,slot);
 if(!audio&&!Object.hasOwn(VISUALS,slot))throw Error('Unknown media slot.');
 if(!(audio?audioExt:imageExt).has(ext)||!Number.isSafeInteger(attachment?.size)||attachment.size<1||attachment.size>LIMIT)throw Error('Upload a supported file up to 8 MiB.');
 const url=new URL(attachment.url);if(url.protocol!=='https:'||url.port||url.username||url.password||!['cdn.discordapp.com','media.discordapp.net'].includes(url.hostname))throw Error('Use a Discord file attachment.');
 const dir=path.join(core.dir,'media');await fsp.mkdir(dir,{recursive:true,mode:0o700});
 const existing=await fsp.readdir(dir);let total=0;for(const f of existing)total+=(await fsp.stat(path.join(dir,f))).size;if(total+attachment.size>QUOTA)throw Error('Fight Club media storage is full (400 MiB). Ask the owner to archive and clean unused files.');
 const name=randomUUID()+ext,file=path.join(dir,name);try{
 const r=await fetchFn(url,{redirect:'error',signal:AbortSignal.timeout(25000)});if(!r.ok||!r.body)throw Error('Discord attachment download failed.');let n=0;const chunks=[];for await(const chunk of r.body){n+=chunk.length;if(n>LIMIT||n>attachment.size)throw Error('Attachment exceeds upload limit.');chunks.push(Buffer.from(chunk));}if(n!==attachment.size)throw Error('Incomplete attachment.');const bytes=Buffer.concat(chunks);
 const signature=ext==='.png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):ext==='.gif'?/^GIF8[79]a$/.test(bytes.toString('ascii',0,6)):['.jpg','.jpeg'].includes(ext)?bytes[0]===255&&bytes[1]===216:ext==='.webp'?bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP':true;if(!signature)throw Error('Image format does not match the file extension.');
 await fsp.writeFile(file,bytes,{mode:0o600,flag:'wx'});
 // Restrict protocol and demuxers: reject playlist/remote-reference media.
 const fmt={'.png':'png_pipe','.jpg':'jpeg_pipe','.jpeg':'jpeg_pipe','.gif':'gif','.webp':'webp_pipe','.mp4':'mov','.webm':'matroska','.mp3':'mp3','.wav':'wav','.m4a':'mov','.aac':'aac','.ogg':'ogg','.flac':'flac'}[ext];
 const {stdout}=await exec('ffprobe',['-v','error','-protocol_whitelist','file,pipe','-f',fmt,'-show_entries','format=duration:stream=codec_type,width,height','-of','json',file],{timeout:12000,maxBuffer:100000});const meta=JSON.parse(stdout), streams=meta.streams||[],duration=Number(meta.format?.duration);
 if(audio?(!streams.some(s=>s.codec_type==='audio')||!Number.isFinite(duration)||duration<0.2||duration>180):!streams.some(s=>s.codec_type==='video'&&s.width>0&&s.height>0&&s.width<=4096&&s.height<=4096))throw Error(audio?'Cue must be playable audio, 0.2–180 seconds.':'Upload an image or animation up to 4096 pixels.');
 if(!audio&&['.mp4','.webm'].includes(ext)&&(!Number.isFinite(duration)||duration>120))throw Error('Video must be at most 120 seconds.');
 return {file:name,name:String(attachment.name).slice(0,100),bytes:n,at:Date.now()};
 }catch(e){await fsp.rm(file,{force:true});throw Error('Media upload rejected: '+String(e.message).slice(0,150));}
}
export function mediaPayload(core,slot,scope='effective'){const file=assetPath(core,slot,scope);if(!file)return {files:[],image:null};const ext=path.extname(file),name=slot+ext;return {files:[{attachment:file,name}],image:['.png','.jpg','.jpeg','.gif','.webp'].includes(ext)?`attachment://${name}`:null};}
