import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {coverAnimationFromClip,coverAnimationUrl,downloadAnimatedCover,AnimatedCoverCache,encodeCoverGif,MAX_COVER_SOURCE_BYTES} from '../src/panel-video.mjs';
import {resolveSuno} from '../src/suno.mjs';
import {panelMediaPayload,needsPanelVideoUpload} from '../src/panel-media-payload.mjs';
import {nowPlayingMessage} from '../src/now-playing.mjs';
import {findSunoAnimation} from '../src/suno-animation.mjs';
const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',url=`https://suno.com/song/${id}`,cover='https://cdn1.suno.ai/creator-cover.mp4',full='https://cdn1.suno.ai/lyrics.mp4',still='https://cdn1.suno.ai/cover.jpeg';
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7','base64');
const fakeMp4=Buffer.from('0000ftyp0000000000000000');
const track={id:1,url,provider:'suno',title:'Track',artist:'Artist',duration:120,coverUrl:still,coverAnimationUrl:cover,videoUrl:full};
const station=()=>({current:{...track},coverMode:'thumbnail',queue:{snapshot:()=>[],length:0},settings:{},player:{state:{status:'playing'}},theme:'crimson',progress:()=>1});
test('only explicitly named video cover fields are accepted; full song video and hostile hosts are ignored',()=>{
 assert.equal(coverAnimationFromClip({video_url:full}),null);assert.equal(coverAnimationFromClip({video_url:full,video_cover_url:full}),null);assert.equal(coverAnimationFromClip({video_url:full,video_cover_url:cover}),cover);
 assert.equal(coverAnimationFromClip({videoCoverUrl:cover}),cover);assert.equal(coverAnimationUrl('https://evil.example/video.mp4'),null);assert.equal(coverAnimationUrl('https://cdn1.suno.ai.evil.example/video.mp4'),null);
});
test('Suno resolves distinct audio, cover animation and full video without fetching video bytes',async()=>{
 const calls=[];const fetchFn=async u=>{calls.push(u);return u.includes('/api/clip/')?Response.json({id,audio_url:`https://cdn1.suno.ai/${id}.mp3`,video_url:full,video_cover_url:cover}):new Response('song');};
 const resolved=await resolveSuno(url,{fetchFn,probe:false});assert.equal(resolved.coverAnimationUrl,cover);assert.equal(resolved.videoUrl,full);assert.match(resolved.mediaUrl,/\.mp3$/);assert.equal(calls.length,2);
 assert.equal(await findSunoAnimation(url,{fetchFn}),cover);
 const lyricOnly=async u=>u.includes('/api/clip/')?Response.json({id,audio_url:`https://cdn1.suno.ai/${id}.mp3`,video_url:full}):new Response(`<meta property="og:video" content="${full}">`);
 assert.equal((await resolveSuno(url,{fetchFn:lyricOnly,probe:false})).coverAnimationUrl,null);assert.equal(await findSunoAnimation(url,{fetchFn:lyricOnly}),null);
});
test('oversized, corrupt, and cancelled source falls back without encoding',async()=>{
 let count=0;const encode=async()=>{count++;return gif;};
 assert.equal(await downloadAnimatedCover(cover,{fetchFn:async()=>new Response(fakeMp4,{headers:{'content-length':String(MAX_COVER_SOURCE_BYTES+1)}}),encode}),null);
 assert.equal(await downloadAnimatedCover(cover,{fetchFn:async()=>new Response('HTML error'),encode}),null);
 const c=new AbortController();c.abort();assert.equal(await downloadAnimatedCover(cover,{fetchFn:async()=>new Response(fakeMp4),signal:c.signal,encode}),null);assert.equal(count,0);
});
test('converted image cached on replay and byte cap applies',async()=>{
 let downloads=0,encodes=0;const cache=new AnimatedCoverCache({fetchFn:async()=>{downloads++;return new Response(fakeMp4);},encode:async()=>{encodes++;return gif;}});
 const a=await cache.resolve(cover),b=await cache.resolve(cover);assert.match(a.name,/\.gif$/);assert.equal(a,b);assert.equal(downloads,1);assert.equal(encodes,1);
});
test('animated image uses the original artwork slot and stays attached; static fallback and no lyric video links',()=>{
 const s=station();s.panelArtwork={track:s.current,asset:{name:'still.jpg',buffer:gif}};s.panelAnimation={track:s.current,asset:{name:'motion.gif',buffer:gif}};
 const first=panelMediaPayload(s);assert.equal(first.files[0].name,'motion.gif');assert.match(JSON.stringify(first.components),/attachment:\/\/motion.gif/);assert.doesNotMatch(JSON.stringify(first.components),/lyrics\.mp4|Watch Animation/);
 const old={attachments:[{name:'motion.gif',id:'7'}]};const edit=panelMediaPayload(s,old);assert.equal(edit.files,undefined);assert.deepEqual(edit.attachments,[{id:'7'}]);assert.equal(needsPanelVideoUpload(s,old),false);
 const interaction=panelMediaPayload(s,{attachments:[{name:'still.jpg',id:'8'}]},{interaction:true});assert.match(JSON.stringify(interaction.components),/attachment:\/\/still.jpg/);assert.deepEqual(interaction.attachments,[{id:'8'}]);
 s.coverMode='large';assert.match(JSON.stringify(panelMediaPayload(s).components),/attachment:\/\/motion.gif/);s.panelAnimation.uploadFailed=true;assert.equal(panelMediaPayload(s).files[0].name,'still.jpg');s.current={...track,id:2};assert.equal(panelMediaPayload(s).files,undefined);
 assert.doesNotMatch(JSON.stringify(nowPlayingMessage(track).components),/lyrics\.mp4|Watch Animation/);
});
test('real ffmpeg conversion produces a looping GIF and rejects a long MP4',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'noiz-fixture-'));
 try{
  const file=join(dir,'cover.mp4');const make=duration=>{execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=size=96x96:rate=8','-t',String(duration),'-c:v','libx264','-threads','1','-pix_fmt','yuv420p',file]);return readFileSync(file);};
  const result=await encodeCoverGif(make(1));assert.ok(result);assert.match(result.toString('ascii',0,6),/^GIF8[79]a$/);assert.ok(result.includes(Buffer.from('NETSCAPE2.0')));assert.equal(await encodeCoverGif(make(16)),null);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
