import test from 'node:test';
import assert from 'node:assert/strict';
import {ArtworkCache,artworkCandidates,downloadArtwork,sunoArtworkUrl} from '../src/artwork.mjs';
import {resolveSuno} from '../src/suno.mjs';
import {MusicLibrary} from '../src/library.mjs';
import {panelMediaPayload,needsPanelVideoUpload} from '../src/panel-media-payload.mjs';
import {nowPlayingMessage} from '../src/now-playing.mjs';
const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const songUrl=`https://suno.com/song/${id}`;
const a='https://cdn1.suno.ai/one.jpeg',b='https://images.suno.ai/two.png';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jM5sAAAAASUVORK5CYII=','base64');
const ok=()=>new Response(png,{headers:{'content-type':'image/png'}});
const track={id:1,url:songUrl,provider:'suno',title:'Track',artist:'Artist',duration:120,coverUrl:a,state:'ready'};
const station=()=>({current:{...track},coverMode:'thumbnail',queue:{snapshot:()=>[],length:0},settings:{},player:{state:{status:'playing'}},theme:'crimson',progress:()=>1});
test('bad API URL cannot mask valid OG or alternate cover, and image hosts are constrained',()=>{
 assert.deepEqual(artworkCandidates({image_url:'https://evil.example/img.jpg',imageLargeUrl:b},{'og:image':a},{},id).slice(0,2),[b,a]);
 for(const v of ['http://cdn1.suno.ai/a','https://cdn1.suno.ai.evil.example/a','https://foo:bar@cdn1.suno.ai/a','https://cdn1.suno.ai:8000/a'])assert.equal(sunoArtworkUrl(v),null);
});
test('resolver returns alternate art and no duplicate public playback resolution hint',async()=>{
 const fetchFn=async url=>url.includes('/api/clip/')?Response.json({id,title:'Song',image_url:'https://wrong.example/cover',image_large_url:b,audio_url:`https://cdn1.suno.ai/${id}.mp3`}):new Response(`<meta property="og:image" content="${a}">`);
 const resolved=await resolveSuno(songUrl,{fetchFn,probe:false});assert.equal(resolved.coverUrl,b);assert.ok(resolved.coverCandidates.includes(a));assert.equal(resolved.playback,'public');assert.equal(resolved.clipId,id);
});
test('failed or HTML cover falls through to valid image and success is cached',async()=>{
 const seen=[];const cache=new ArtworkCache({fetchFn:async url=>{seen.push(url);return url===a?new Response('<html>error</html>'):ok();}});
 const cover=await cache.resolve([a,b]);assert.equal(cover.url,b);assert.match(cover.name,/\.png$/);assert.deepEqual(cover.buffer,png);
 await cache.resolve([b]);assert.deepEqual(seen,[a,b]);
});
test('failed image is not permanently cached; oversized or non-image data rejected',async()=>{
 let attempts=0;const cache=new ArtworkCache({fetchFn:async()=>++attempts===1?new Response('',{status:404}):ok()});assert.equal(await cache.resolve([a]),null);assert.ok(await cache.resolve([a]));
 assert.equal(await downloadArtwork(a,{fetchFn:async()=>new Response(png,{headers:{'content-length':String(3*1024*1024)}})}),null);
 assert.equal(await downloadArtwork(a,{fetchFn:async()=>new Response('not an image')}),null);
});
test('cache has byte bound and expiry',async()=>{
 let time=0,count=0;const cache=new ArtworkCache({fetchFn:async()=>{count++;return ok();},ttlMs:5,maxBytes:png.length,now:()=>time});await cache.resolve([a]);await cache.resolve([b]);assert.equal(cache.entries.size,1);time=6;await cache.resolve([b]);assert.equal(count,3);
});
test('library keeps old cover on incomplete metadata refresh',()=>{const library=new MusicLibrary();library.remember(track);library.remember({...track,coverUrl:null});assert.equal(library.tracks[songUrl].coverUrl,a);});
test('attachment is uploaded once, retained during edit, and uploaded anew when moved',()=>{
 const s=station();s.panelArtwork={track:s.current,asset:{name:'noiz-cover-test.png',url:a,buffer:png}};
 const first=panelMediaPayload(s);assert.equal(first.files.length,1);assert.match(JSON.stringify(first.components),/attachment:\/\/noiz-cover-test.png/);
 const old={attachments:[{name:'noiz-cover-test.png',id:'42'}]};const edit=panelMediaPayload(s,old);assert.equal(edit.files,undefined);assert.deepEqual(edit.attachments,[{id:'42'}]);
 assert.equal(panelMediaPayload(s,old,{move:true}).files.length,1);assert.equal(needsPanelVideoUpload(s,old),false);
});
test('interaction never references a file not yet uploaded; old-track artwork cannot leak into new track',()=>{
 const s=station();s.panelArtwork={track:s.current,asset:{name:'noiz-cover-test.png',url:a,buffer:png}};
 const interaction=panelMediaPayload(s,{attachments:[]},{interaction:true});assert.equal(interaction.files,undefined);assert.doesNotMatch(JSON.stringify(interaction.components),/attachment:\/\//);assert.equal(needsPanelVideoUpload(s,{attachments:[]}),true);
 s.current={...track,id:2};assert.equal(panelMediaPayload(s).files,undefined);
});
test('artwork off, drawer, and Fight Club do not trigger new file uploads',()=>{
 const s=station();s.panelArtwork={track:s.current,asset:{name:'noiz-cover-test.png',url:a,buffer:png}};
 s.coverMode='off';assert.equal(panelMediaPayload(s).files,undefined);s.coverMode='thumbnail';s.panelDrawer='settings';assert.equal(panelMediaPayload(s).files,undefined);s.panelDrawer='closed';s.fightClub={active:true};assert.equal(panelMediaPayload(s).files,undefined);
});
test('Now Playing uses own attachment; private share link stays hidden',()=>{
 const m=nowPlayingMessage({...track,private:true},'crimson',{name:'noiz-cover-test.png',buffer:png});assert.equal(m.files.length,1);assert.match(JSON.stringify(m.components),/attachment:\/\/noiz-cover-test.png/);assert.ok(!JSON.stringify(m.components).includes(songUrl));
});
test('explicit public audio is preferred to a full-song MP4',async()=>{
 const audio=`https://cdn1.suno.ai/${id}.mp3`,video=`https://cdn1.suno.ai/${id}.mp4`;
 const fetchFn=async url=>url.includes('/api/clip/')?Response.json({id,title:'Song',video_url:video,audio_url:audio}):new Response('song page');
 const resolved=await resolveSuno(songUrl,{fetchFn,probe:false});assert.equal(resolved.mediaUrl,audio);assert.equal(resolved.videoUrl,video);
});
