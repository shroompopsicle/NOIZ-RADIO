import crypto from 'node:crypto';
import {NetworkStore,estimateLyrics,alignLyrics,paletteNames,songKey,resolvePublicLyrics} from './broadcast-network.mjs';
import {coverAnimationUrl} from './panel-video.mjs';
import {vibeTally} from './song-vibes.mjs';
import { parseSunoRequestUrl } from './links.mjs';
import { publicLiveState } from './live-state.mjs';
import { isRadioStaff } from './staff-permissions.mjs';
export const liveStudioEnabled=()=>process.env.STUDIO_ENABLED==='true'&&process.env.LIVE_STUDIO_ENABLED==='true';
export const chatRequestsEnabled=()=>liveStudioEnabled()&&process.env.LIVE_CHAT_REQUESTS==='true';
const clean=(v,n)=>String(v??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n);
const id=()=>crypto.randomBytes(24).toString('base64url');
const scenes=['stage','lyrics','immersion','host','intermission','intro','outro','spotlight','video'];
const visuals=['bars','wave','ring','spectrum','particles','tunnel'];
const modes=['moderated','automatic','closed'];
const roles=()=>[process.env.RADIO_STAFF_ROLE_IDS,process.env.LIVE_HOST_ROLE_IDS].filter(Boolean).join(',').split(',').map(x=>x.trim()).filter(Boolean);
export function canHost(member,guild){return Boolean(member&&isRadioStaff({userId:member.id,ownerId:guild?.ownerId,permissions:member.permissions?.bitfield,roleIds:member.roles?.cache?.map(r=>r.id)||[],staffRoleIds:roles()}));}
export function parseChatLink(content){
 const v=String(content??'').trim();const raw=v.match(/^<?(https:\/\/[^\s<>]+)>?$/i)?.[1];if(!raw)return null;
 try{return parseSunoRequestUrl(raw);}catch{return null;}
}
export function parseLrc(text){
 if(typeof text!=='string'||text.length>16000)throw Error('LRC must be at most 16,000 characters.');
 const rows=[];for(const line of text.split(/\r?\n/)){
  const times=[...line.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];if(!times.length)continue;
  const words=clean(line.replace(/\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]/g,''),400);
  for(const t of times){if(Number(t[2])>=60)continue;rows.push({at:Number(t[1])*60+Number(t[2])+Number('0.'+(t[3]||'0')),text:words});}
 }
 if(rows.length>500)throw Error('Maximum 500 timed lyric lines.');
 if(text.trim()&&!rows.length)throw Error('Use LRC timestamps such as [00:12.50]Your lyric line.');
 return rows.sort((a,b)=>a.at-b.at);
}
export class LiveStudio{
 constructor(station,{now=()=>Date.now(),fetchLyrics=resolvePublicLyrics,align=alignLyrics}={}){this.s=station;this.now=now;this.fetchLyrics=fetchLyrics;this.align=align;this.show=null;this.pending=new Map();this.cooldown=new Map();this.code=null;this.token=null;this.lyrics=null;this.trackRef=null;this.trackToken=null;this.store=new NetworkStore(station.dataFile);this.dedications=new Map();this.history=[];this.lastTrack=null;this.showTracks=new Map();this.autoJob=null;this.lyricError='';this.talkVolume=null;this.latestRequest='';}
 get voiceId(){return this.s.connection?.joinConfig?.channelId||null;}
 member(user){return this.s.guild.members.cache.get(user);}
 inVoice(user){return Boolean(this.voiceId&&this.member(user)?.voice?.channelId===this.voiceId);}
 valid(){if(!this.show)return false;if(this.show.expires<=this.now()||this.show.channelId!==this.voiceId||!this.inVoice(this.show.hostId)||!canHost(this.member(this.show.hostId),this.s.guild)){this.stop();return false;}return true;}
 stop(){this.restoreTalk();this.autoJob=null;this.lyricError='';this.latestRequest='';if(this.show){try{this.store.archive({title:this.show.title,host:this.show.hostName,started:this.show.started,ended:this.now(),tracks:this.history.filter(r=>!this.s.isPrivateSong(this.showTracks.get(r.key))).map(({key,...r})=>r)});}catch(e){console.warn('[LIVE HISTORY]',e.message);}}this.history=[];this.lastTrack=null;this.showTracks.clear();this.dedications.clear();this.show=null;this.pending.clear();this.cooldown.clear();this.code=null;this.token=null;this.lyrics=null;this.trackRef=null;this.trackToken=null;}
 start(member,title){if(!canHost(member,this.s.guild))throw Error('Live Studio is restricted to staff and configured hosts.');if(this.s.fightClub?.active)throw Error('Fight Club is active.');if(!this.inVoice(member.id))throw Error('Join the connected NOIZ MACHINE voice channel first.');if(this.valid()&&this.show.hostId!==member.id)throw Error('A host is already running a show. Staff can stop it first.');
  if(!this.show)this.show={hostId:member.id,hostName:clean(member.displayName||member.user?.username,80),channelId:this.voiceId,expires:this.now()+8*3600000,title:clean(title,100)||'NOIZ LIVE',started:this.now(),scene:'stage',visual:'spectrum',palette:'noiz',intensity:70,autoLyrics:false,countdown:0,spotlight:'',mode:chatRequestsEnabled()?'moderated':'closed',announcement:'',offset:0};
  if(this.s.current&&this.s.player.state.status==='playing')this.onTrack(this.s.current);this.code={value:id(),expires:this.now()+5*60000};this.token=null;return this.code.value;
 }
 exchange(code){if(!this.valid()||!this.code||this.code.expires<this.now()||typeof code!=='string'||code!==this.code.value)throw Error('Invalid or expired code. Run /livehost start again.');this.code=null;this.token=id();return this.token;}
 authorized(token){return this.valid()&&typeof token==='string'&&Boolean(this.token)&&token===this.token;}
 fightLocked(){if(this.s.fightClub?.active){this.restoreTalk();this.pending.clear();return true;}return false;}
 restoreTalk(){if(this.talkVolume!==null){try{this.s.setLiveTalk?.(false);}catch(e){console.warn('[LIVE TALK]',e.message);}this.talkVolume=null;}}
 onTrack(t){if(!this.show||this.s.fightClub?.active||!t||t===this.lastTrack)return;this.lastTrack=t;if(this.s.isPrivateSong(t))return;this.showTracks.set(songKey(t),t);this.history.push({title:clean(t.title,110),artist:clean(t.artist,85),at:this.now(),key:songKey(t)});if(this.history.length>500)this.history.shift();if(this.show.autoLyrics){this.trackKey();void this.autoLyrics();}}
 trackKey(){const t=this.s.current;if(t!==this.trackRef){this.trackRef=t;this.trackToken=t?id():null;const saved=t&&!this.s.isPrivateSong(t)?this.store.lyric(t):null;this.lyrics=saved?{key:this.trackToken,...saved}:null;this.show.offset=0;this.lyricError='';}return this.trackToken;}
 async autoLyrics(){if(!this.valid()||this.fightLocked()||!this.show.autoLyrics||this.s.player.state.status!=='playing')return;const token=this.trackKey(),t=this.s.current,show=this.show;if(!token||this.s.isPrivateSong(t)||t.provider==='youtube'||this.lyrics?.rows?.length||this.autoJob===token)return;this.autoJob=token;try{const fetched=await this.fetchLyrics(t.url);let rows=fetched.rows,source='suno-timed';if(!rows&&process.env.LIVE_LYRIC_ALIGN_URL){try{rows=await this.align(t,fetched.text);source='aligned';}catch{}}if(!rows){rows=estimateLyrics(fetched.text,t.duration);source='estimated';}if(this.valid()&&this.show===show&&show.autoLyrics&&!this.fightLocked()&&this.trackKey()===token&&!this.lyrics?.rows?.length){this.store.setLyric(t,rows,source);this.lyrics={key:token,rows,source};}}catch(e){if(this.show===show&&this.trackToken===token)this.lyricError=clean(e.message,180);}}
 state(host=false){if(!this.valid())throw Error('Show ended.');const show=this.show;const locked=this.fightLocked();const playback=locked?publicLiveState({fightClubActive:true}):publicLiveState({version:'10.0.1',connected:Boolean(this.s.connection),status:this.s.current?(this.s.player.state.status==='playing'?'playing':'paused'):'standby',current:this.s.current,queue:this.s.queue.snapshot().slice(0,20),progress:this.s.progress(true),autoEnabled:this.s.autoEnabled,waveform:this.s.waveform});
  const trackToken=locked?null:this.trackKey();if(!locked&&show.autoLyrics)void this.autoLyrics();const lyric=(!locked&&this.lyrics?.key===trackToken&&this.lyrics&&!this.s.isPrivateSong(this.s.current))?this.lyrics.rows:[];
  const {hostId,channelId,expires,...settings}=show;const t=this.s.current;const safeTrack=!locked&&t&&!this.s.isPrivateSong(t);let videoUrl=null;if(safeTrack&&t.coverAnimationUrl){const cover=coverAnimationUrl(t.coverAnimationUrl);if(cover&&new URL(cover).pathname.toLowerCase().endsWith('.mp4'))videoUrl=cover;}const tally=safeTrack?vibeTally(this.s.vibeReactions,t.url):{};const visibleHistory=this.history.filter(r=>!this.s.isPrivateSong(this.showTracks.get(r.key)));const board=new Map();const events=this.s.likeEvents||[];const marker=events.at(-1);if(this.likeMarker!==marker||this.likeShow!==show){this.showLikes=new Map();for(let i=events.length-1;i>=0;i--){const e=events[i];if(e.at<show.started)break;this.showLikes.set(e.url,(this.showLikes.get(e.url)||0)+1);}this.likeMarker=marker;this.likeShow=show;}for(const r of visibleHistory){const song=this.showTracks.get(r.key);const row=board.get(r.key)||{name:r.artist+' — '+r.title,plays:0,likes:(this.showLikes?.get(song?.url)||0)};row.plays++;board.set(r.key,row);}const leaderboard=[...board.values()].sort((a,b)=>b.likes-a.likes||b.plays-a.plays).slice(0,10);const assets=Object.fromEntries(Object.entries(this.store.data.assets).map(([slot,a])=>[slot,{type:a.type,url:'/api/live-studio/media/'+slot+'?v='+a.rev}]));
  return {show:settings,now:this.now(),locked,playback,talk:Boolean(this.talkVolume),latestRequest:locked?'':this.latestRequest,spectrum:locked?[]:(this.s.spectrum||[]),assets:locked?{}:assets,videoUrl,lyricSource:lyric.length?this.lyrics.source||'manual':null,tally, dedication:safeTrack?this.dedications.get(t.id)||'':'',leaderboard:locked?[]:leaderboard,credits:locked?[]:[...new Set(visibleHistory.map(r=>r.artist))].slice(0,100),...(host?{lyricError:this.lyricError,presets:Object.keys(this.store.data.presets),history:this.store.data.history.slice(0,10).map(h=>({...h,tracks:h.tracks.slice(0,500).map(({key,...r})=>r)}))}:{}),queueCount:locked?0:this.s.queue.length,trackToken,lyrics:lyric,chatEnabled:chatRequestsEnabled(),...(host?{requests:locked?[]:[...this.pending.values()].map(({id,url,name,busy,dedication})=>({id,url,name,busy,dedication}))}: {})};
 }
 async receive(message){
  if(!chatRequestsEnabled()||!this.valid()||message.author?.bot||message.webhookId||message.guildId!==this.s.guild.id||message.channelId!==this.show.channelId||!this.inVoice(message.author?.id))return null;
  if(this.fightLocked())return null;
  const content=String(message.content||'').trim();const reaction=content.match(/^!vibe (fire|guitar|dance|wow|heart)$/i);if(reaction&&this.s.current&&!this.s.isPrivateSong(this.s.current)){const k='vibe:'+message.author.id;const now=this.now();if(this.cooldown.has(k)&&now-this.cooldown.get(k)<5000)return null;this.cooldown.set(k,now);if(this.cooldown.size>1000)this.cooldown.delete(this.cooldown.keys().next().value);this.s.react(message.author.id,this.s.current.url,reaction[1].toLowerCase());return 'Vibe registered.';}
  const dedicated=content.match(/^!dedicate\s+(https:\/\/[^\s]+)\s+(.{1,120})$/i);const url=parseChatLink(dedicated?dedicated[1]:content);if(!url)return null;const dedication=dedicated?clean(dedicated[2],120).replace(/https?:\/\/\S+/gi,'[link hidden]'):'';
  const userId=message.author.id;const now=this.now();if(this.cooldown.has(userId)&&now-this.cooldown.get(userId)<5000)return null;
  this.cooldown.set(userId,now);if(this.cooldown.size>1000)this.cooldown.delete(this.cooldown.keys().next().value);
  if(dedication&&this.show.mode==='automatic')return 'Dedications require moderated mode; submit the song link on its own.';
  if(this.show.mode==='closed')return 'Live show chat requests are closed.';
  if(this.s.isPrivateSong(url))return 'That track is marked private. Use the normal Private player controls instead.';
  const own=[...this.pending.values()].filter(r=>r.userId===userId&&!r.busy);
  if(own.some(r=>r.url===url)||[...this.pending.values()].some(r=>r.userId===userId&&r.url===url))return 'That request is already awaiting the host.';
  if(this.s.queue.slotsLeft(userId)<=own.length)return 'You have reached the two-song request limit (including pending approvals).';
  if(this.show.mode==='automatic'){
   try{const {ready}=await this.s.submit(url,userId,null,this.s.textChannelId||message.channelId);if(ready&&!this.s.isPrivateSong(ready))this.latestRequest=clean(ready.title,100);return ready?'✅ Live request accepted into NOIZ MACHINE.':'Request was removed before playback.';}catch{return 'Could not add this track. Check that your Suno link is accessible and you have a queue slot.';}
  }
  if(this.pending.size>=100)return 'The host request inbox is full. Try again later.';
  const row={id:id(),url,userId,name:clean(message.member?.displayName||message.author.username,80),channelId:message.channelId,messageId:message.id,dedication,busy:false};this.pending.set(row.id,row);return '🎙️ Request received — awaiting host approval.';
 }
 async notify(row,text){try{const channel=this.s.guild.channels.cache.get(row.channelId);const message=await channel?.messages?.fetch(row.messageId);await message?.reply({content:text,allowedMentions:{parse:[],repliedUser:false}});}catch{/* request remains recorded in host response */}}
 async action(body){
  if(!this.valid())throw Error('Show ended.');if(!body||typeof body!=='object')throw Error('Invalid action.');const {action,value,id:requestId}=body;
  if(action==='stop'){this.stop();return 'Show ended; regular radio continues.';}
  if(this.fightLocked())throw Error('Fight Club is active; Live Studio controls are suspended.');
  const show=this.show;
  switch(action){
   case 'mode':if(!modes.includes(value)||(!chatRequestsEnabled()&&value!=='closed'))throw Error('Invalid or disabled request mode.');show.mode=value;return;
   case 'scene':if(!scenes.includes(value))throw Error('Unknown scene.');show.scene=value;return;
   case 'visual':if(!visuals.includes(value))throw Error('Unknown visualizer.');show.visual=value;return;
   case 'title':show.title=clean(value,100)||'NOIZ LIVE';return;
   case 'announcement':show.announcement=clean(value,240);return;
   case 'offset':if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>20)throw Error('Offset must be between -20 and +20 seconds.');show.offset=value;return;
   case 'auto-lyrics':if(typeof value!=='boolean'||(value&&body.rights!==true))throw Error('Confirm lyric display rights for every song in this show.');show.autoLyrics=value;if(value){this.autoJob=null;void this.autoLyrics();}return;
   case 'talk':if(typeof value!=='boolean')throw Error('Invalid talk mode.');if(value&&!this.talkVolume){if(typeof this.s.setLiveTalk!=='function')throw Error('Volume control unavailable.');this.s.setLiveTalk(true);this.talkVolume=true;}else if(!value)this.restoreTalk();return;
   case 'cue':{if(body.rights!==true)throw Error('Confirm permission to play the cue.');const url=parseChatLink(value);if(!url||this.s.isPrivateSong(url))throw Error('Use an authorized public Suno link.');const track=this.s.library?.tracks?.[url];if(!track||!Number.isFinite(track.duration)||track.duration>45||track.duration<2)throw Error('Cue must already be in the library and last 2–45 seconds.');const {ready}=await this.s.submit(url,show.hostId,null,this.s.textChannelId||show.channelId);if(!ready)throw Error('Cue not queued.');return 'Cue queued using normal radio rules.';}
   case 'palette':if(!paletteNames.includes(value))throw Error('Unknown palette.');show.palette=value;return;
   case 'intensity':if(!Number.isFinite(value)||value<0||value>100)throw Error('Invalid intensity.');show.intensity=value;return;
   case 'spotlight':show.spotlight=clean(value,160);return;
   case 'countdown':if(!Number.isFinite(value)||value<0||value>3600)throw Error('Countdown must be 0–3600 seconds.');show.countdown=value?this.now()+value*1000:0;return;
   case 'preset-save':this.store.preset(value,Object.fromEntries(['title','scene','visual','palette','intensity','announcement','spotlight'].map(k=>[k,show[k]])));return 'Preset saved.';
   case 'preset-load':if(!Object.hasOwn(this.store.data.presets,value))throw Error('Preset not found.');Object.assign(show,this.store.data.presets[value]);return 'Preset loaded.';
   case 'asset-upload':if(body.rights!==true)throw Error('Confirm media rights.');this.store.upload(body.slot,value);return 'Media saved.';
   case 'asset-clear':this.store.clear(value);return 'Media reset.';
   case 'lyric-fetch':case 'lyric-estimate':case 'lyric-align':{const token=this.trackKey(),t=this.s.current;if(!token||this.s.isPrivateSong(t)||body.trackId!==token||body.rights!==true)throw Error('Select the current non-private track and confirm lyric rights.');const fetched=action==='lyric-fetch'?await this.fetchLyrics(t.url):null;const plain=fetched?.text??value;const rows=fetched?.rows??(action==='lyric-align'?await this.align(t,plain):estimateLyrics(plain,t.duration));if(!this.valid()||this.fightLocked()||this.trackKey()!==token)throw Error('Track changed; retry.');const source=fetched?.rows?'suno-timed':action==='lyric-align'?'aligned':'estimated';this.store.setLyric(t,rows,source);this.lyrics={key:token,rows,source};return source==='estimated'?'Approximate lyrics saved. Refine with LRC or alignment.':'Timed lyrics saved.';}
   case 'lyrics':{if(!this.trackKey()||this.s.isPrivateSong(this.s.current))throw Error('Select a non-private playing track.');if(body.trackId!==this.trackKey())throw Error('Track changed; refresh before saving lyrics.');if(value!==''&&body.rights!==true)throw Error('Confirm permission to display lyrics.');const rows=parseLrc(value);this.store.setLyric(this.s.current,rows,'manual');this.lyrics={key:this.trackKey(),rows,source:'manual'};return;}
   case 'pause':this.s.pause();return;
   case 'resume':this.s.resume();return;
   case 'skip':this.s.skip();return;
   case 'auto':if(typeof value!=='boolean')throw Error('Invalid Auto DJ setting.');this.s.setAuto(value);return;
   case 'reject':case 'approve':{
    const row=this.pending.get(requestId);if(!row||row.busy)throw Error('Request is no longer available.');
    if(action==='reject'){this.pending.delete(row.id);void this.notify(row,'Your live request was declined by the host.');return 'Request declined.';}
    if(show.mode==='closed')throw Error('Open requests before approving.');
    if(!this.inVoice(row.userId)||this.s.isPrivateSong(row.url)){this.pending.delete(row.id);throw Error('Requester left the voice channel or track is private.');}
    row.busy=true;try{const {ready}=await this.s.submit(row.url,row.userId,null,this.s.textChannelId||row.channelId);this.pending.delete(row.id);if(!ready)throw Error('Request was removed during lookup.');if(!this.s.isPrivateSong(ready)){if(row.dedication){this.dedications.set(ready.id,row.dedication);if(this.dedications.size>500)this.dedications.delete(this.dedications.keys().next().value);}this.latestRequest=clean(ready.title,100);}void this.notify(row,'✅ Your live request was approved and added to NOIZ MACHINE.');return 'Request approved.';}catch{this.pending.delete(row.id);void this.notify(row,'The live request could not be queued. You can try again.');throw Error('Could not queue this request; check listener quota and track availability.');}
   }
   default:throw Error('Unknown Live Studio control.');
  }
 }
}
