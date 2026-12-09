/** FAKE IT RADIO Studio: password-protected same-origin dashboard and SSE API.
 * Serve through HTTPS. Never expose Discord tokens or Suno playback keys.
 * Web UI is for trusted station administrators only.
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { liveStudioEnabled } from './live-studio.mjs';
import { publicLiveState } from './live-state.mjs';
import { displayTrack } from './song-privacy.mjs';
import { ActivityAccess, safeActivityError } from './activity-auth.mjs';
import { fileURLToPath } from 'node:url';
const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const root=path.join(base,'studio');
const files=new Map([['/','studio/index.html'],['/studio.js','studio/studio.js'],['/styles.css','studio/styles.css'],['/favicon.svg','studio/favicon.svg'],['/live','live/index.html'],['/live/','live/index.html'],['/live/live.js','live/live.js'],['/live/live.css','live/live.css'],['/activity','activity/index.html'],['/activity/','activity/index.html'],['/activity/activity.css','activity/activity.css'],['/activity/activity.bundle.js','activity/activity.bundle.js'],['/broadcast','broadcast/index.html'],['/broadcast/','broadcast/index.html'],['/broadcast/broadcast.css','broadcast/broadcast.css'],['/broadcast/broadcast.js','broadcast/broadcast.js']]);
const liveStudioFiles=new Map([['/host','live-studio/host.html'],['/host/','live-studio/host.html'],['/live-studio','live-studio/index.html'],['/live-studio/','live-studio/index.html'],['/live-studio/ui.css','live-studio/ui.css'],['/live-studio/host.js','live-studio/host.js'],['/live-studio/show.js','live-studio/show.js'],['/live-studio/common.js','live-studio/common.js'],['/live-studio/logo.webp','live-studio/logo.webp'],['/live-studio/background.webp','live-studio/background.webp'],['/live-studio/heart.webp','live-studio/heart.webp'],['/live-studio/intro.webp','live-studio/intro.webp']]);
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp'};
function urlSafeActivity(path){return String(path||'').split('?')[0].startsWith('/activity');}
function originAllowed(req){const origin=req.headers.origin;if(!origin)return true;try{const u=new URL(origin);const h=u.hostname.toLowerCase();return u.protocol==='https:'&&(h===String(req.headers.host||'').split(':')[0].toLowerCase()||h.endsWith('.discordsays.com'));}catch{return false;}}
const maxAge=60*60*12;
const LIVE_MAX_CLIENTS=60;
const sha=txt=>crypto.createHash('sha256').update(String(txt)).digest();
const timingMatch=(a,b)=>crypto.timingSafeEqual(sha(a),sha(b));
const sign=(secret,payload)=>crypto.createHmac('sha256',secret).update(payload).digest('base64url');
function cookie(req,name){return (req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||'';}
function json(res,status,data,headers={}){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff',...headers});res.end(JSON.stringify(data));}
function readBody(req,max=8192){return new Promise((resolve,reject)=>{let n=0,b=[];req.on('data',x=>{n+=x.length;if(n>max){reject(Error('Request too large.'));req.destroy();return;}b.push(x);});req.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(b).toString('utf8')||'{}'));}catch{reject(Error('Malformed JSON'));}});req.on('error',reject);});}
export function createStudioServer(getStation,{password=process.env.STUDIO_ADMIN_PASSWORD,secureCookie=true}={}){
  if(typeof password!=='string'||password.length<16)throw Error('Set STUDIO_ADMIN_PASSWORD to at least 16 characters.');
  const sessionKey=crypto.randomBytes(32),failures=new Map();let liveClients=0;
  const activity=new ActivityAccess(getStation);
  function signedSession(){const payload=`${crypto.randomBytes(16).toString('hex')}.${Date.now()+maxAge*1000}`;return `${payload}.${sign(sessionKey,payload)}`;}
  function authenticated(req){const value=cookie(req,'radio_session');const sections=value.split('.');if(sections.length!==3)return false;const payload=`${sections[0]}.${sections[1]}`;if(!/^\d+$/.test(sections[1])||Number(sections[1])<Date.now())return false;const expected=sign(sessionKey,payload);return timingMatch(sections[2],expected);}
  function sameOrigin(req){const origin=req.headers.origin;if(!origin)return false;try{return new URL(origin).host===req.headers.host&&['http:','https:'].includes(new URL(origin).protocol);}catch{return false;}}
  const server=http.createServer(async(req,res)=>{
    res.setHeader('x-content-type-options','nosniff');res.setHeader('referrer-policy','no-referrer');const embedded=urlSafeActivity(req.url);
    res.setHeader('x-frame-options', embedded?'SAMEORIGIN':'DENY');res.setHeader('content-security-policy',"default-src 'self'; img-src 'self' https: data:; connect-src 'self'; script-src 'self'; style-src 'self'; media-src 'self' https://*.suno.ai; base-uri 'none'; frame-ancestors 'none'");
    const url=new URL(req.url,'http://localhost');
    if(embedded){res.removeHeader('x-frame-options');res.setHeader('content-security-policy',"default-src 'self'; img-src 'self' https: data:; connect-src 'self'; script-src 'self'; style-src 'self'; media-src 'self' https://*.suno.ai; base-uri 'none'; frame-ancestors https://discord.com https://*.discord.com https://*.discordsays.com");}
    if(liveStudioFiles.has(url.pathname)&&req.method==='GET'){
      if(!liveStudioEnabled())return json(res,404,{error:'Live Studio disabled'});
      const file=liveStudioFiles.get(url.pathname);try{const body=await fs.readFile(path.join(base,file));res.writeHead(200,{'content-type':MIME[path.extname(file)],'cache-control':file.endsWith('.html')?'no-store':'public,max-age=300'});res.end(body);}catch{return json(res,404,{error:'Missing Live Studio asset'});}return;
    }
    if(url.pathname.startsWith('/api/live-studio/')){
      if(!liveStudioEnabled())return json(res,404,{error:'Live Studio disabled'});
      const ls=getStation()?.liveStudio;if(!ls)return json(res,503,{error:'Station starting'});
      const route=url.pathname.slice('/api/live-studio/'.length);
      if(req.method==='POST'&&(!sameOrigin(req)||!req.headers['content-type']?.startsWith('application/json')))return json(res,403,{error:'Same-origin JSON required'});
      if(route==='login'&&req.method==='POST'){
        try{const token=ls.exchange((await readBody(req,1000)).code);return json(res,200,{ok:true},{'set-cookie':`noiz_host=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secureCookie?'; Secure':''}`});}catch{return json(res,401,{error:'Invalid or expired host code. Run /livehost start again.'});}
      }
      if(!ls.authorized(cookie(req,'noiz_host')))return json(res,401,{error:'Host session ended. Log in at /host/.'});
      try{
        if(req.method==='GET'&&route.startsWith('media/')){if(ls.fightLocked())return json(res,403,{error:'Fight Club active'});const asset=ls.store.media(route.slice(6));if(!asset)return json(res,404,{error:'Media missing'});const bytes=await fs.readFile(asset.file);res.writeHead(200,{'content-type':asset.type,'cache-control':'private, max-age=60','x-content-type-options':'nosniff'});return res.end(bytes);}
        if(req.method==='GET'&&route==='state')return json(res,200,ls.state(false));
        if(req.method==='GET'&&route==='host')return json(res,200,ls.state(true));
        if(req.method==='POST'&&['action','upload'].includes(route)){const body=await readBody(req,route==='upload'?12*1024*1024:80000);if(route==='upload'&&body.action!=='asset-upload'||route==='action'&&body.action==='asset-upload')return json(res,400,{error:'Wrong action route'});if(!ls.authorized(cookie(req,'noiz_host')))return json(res,401,{error:'Host session ended.'});return json(res,200,{ok:true,result:await ls.action(body)});}
      }catch(e){return json(res,400,{error:String(e.message||e).slice(0,200)});}
      return json(res,404,{error:'Unknown Live Studio route'});
    }
    if(req.method==='GET'&&files.has(url.pathname)){
      const file=files.get(url.pathname);if(file.startsWith('live/')&&process.env.LIVE_VIEW_ENABLED!=='true')return json(res,404,{error:'Live view disabled'});if(file.startsWith('activity/')&&process.env.ACTIVITY_ENABLED!=='true')return json(res,404,{error:'Activity disabled'});if(file.startsWith('broadcast/')&&(process.env.BROADCAST_ENABLED!=='true'||process.env.LIVE_VIEW_ENABLED!=='true'))return json(res,404,{error:'Broadcast requires LIVE_VIEW_ENABLED and BROADCAST_ENABLED'});try{const body=await fs.readFile(path.join(base,file));res.writeHead(200,{'content-type':MIME[path.extname(file)],'cache-control':file.endsWith('index.html')?'no-store':'public,max-age=300'});res.end(body);}catch{res.writeHead(404);res.end('Missing Studio asset');}return;
    }
    if(url.pathname==='/healthz'&&req.method==='GET'){return json(res,200,{ok:true,service:'fake-it-radio-studio'});}
    if(process.env.ACTIVITY_ENABLED==='true'&&url.pathname==='/api/activity/config'&&req.method==='GET')return json(res,200,{clientId:activity.clientId||null,guildId:activity.guildId||null});
    if(process.env.ACTIVITY_ENABLED==='true'&&url.pathname==='/api/activity/session'&&req.method==='POST'){
      if(!originAllowed(req))return json(res,403,{error:'Unexpected request origin.'});
      if(!req.headers['content-type']?.startsWith('application/json'))return json(res,415,{error:'JSON required'});
      try{const auth=await activity.exchange(await readBody(req,3000));return json(res,200,auth);}catch(e){return json(res,401,{error:safeActivityError(e)});}
    }
    if(process.env.ACTIVITY_ENABLED==='true'&&url.pathname.startsWith('/api/activity/')&&['state','action'].includes(url.pathname.split('/').at(-1))){
      const user=activity.session(req);if(!user)return json(res,401,{error:'Activity session expired. Close and reopen it.'});
      try{if(req.method==='GET'&&url.pathname==='/api/activity/state')return json(res,200,activity.state(user));
        if(req.method==='POST'&&url.pathname==='/api/activity/action'){
          if(!originAllowed(req))return json(res,403,{error:'Unexpected request origin.'});
          if(!req.headers['content-type']?.startsWith('application/json'))return json(res,415,{error:'JSON required'});
          return json(res,200,{ok:true,result:await activity.action(user,await readBody(req,3000))});
        }
      }catch(e){return json(res,400,{error:safeActivityError(e)});}
      return json(res,405,{error:'Unsupported Activity method'});
    }

    if(process.env.LIVE_VIEW_ENABLED==='true'&&req.method==='GET'&&url.pathname==='/api/live'){const s=getStation();return s?json(res,200,publicLiveState(s.publicSnapshot?.()||s.snapshot())):json(res,503,{error:'Station starting'});}
    if(process.env.LIVE_VIEW_ENABLED==='true'&&req.method==='GET'&&url.pathname==='/api/live/events'){
      if(liveClients>=LIVE_MAX_CLIENTS)return json(res,429,{error:'Live audience is full'});liveClients++;let closed=false;
      res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-cache, no-transform','connection':'keep-alive','x-accel-buffering':'no'});
      const send=()=>{if(res.destroyed||res.writableNeedDrain)return;const station=getStation();if(station)res.write(`data: ${JSON.stringify(publicLiveState(station.publicSnapshot?.()||station.snapshot()))}\n\n`);};
      const timer=setInterval(send,1500);send();req.on('close',()=>{if(!closed){closed=true;liveClients--;}clearInterval(timer);});return;
    }
    if(url.pathname==='/api/login'&&req.method==='POST'){
      if(!sameOrigin(req))return json(res,403,{error:'Invalid origin'});
      if(!req.headers['content-type']?.startsWith('application/json'))return json(res,415,{error:'JSON required'});
      const address=req.socket.remoteAddress||'unknown',before=failures.get(address)||{count:0,until:0};
      if(before.count>=5&&before.until>Date.now())return json(res,429,{error:'Too many attempts. Try again later.'});
      try{const body=await readBody(req);if(!timingMatch(body.password,password)){
        failures.set(address,{count:before.count+1,until:Date.now()+15*60000});return json(res,401,{error:'Incorrect password'});
      }
      failures.delete(address);
      const token=signedSession();const attrs=`Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secureCookie?'; Secure':''}`;
      return json(res,200,{ok:true},{'set-cookie':`radio_session=${token}; ${attrs}`});
      }catch(e){return json(res,400,{error:e.message});}
    }
    if(!url.pathname.startsWith('/api/')){res.writeHead(404);res.end('Not found');return;}
    if(!authenticated(req))return json(res,401,{error:'Log in to control FAKE IT RADIO'});
    if(url.pathname==='/api/logout'&&req.method==='POST'){
      if(!sameOrigin(req))return json(res,403,{error:'Invalid origin'});
      return json(res,200,{ok:true},{'set-cookie':`radio_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secureCookie?'; Secure':''}`});
    }
    const station=getStation();if(!station)return json(res,503,{error:'Radio is initializing'});
    if(url.pathname==='/api/state'&&req.method==='GET')return json(res,200,station.snapshot());
    if(url.pathname==='/api/events'&&req.method==='GET'){
      res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-cache, no-transform',connection:'keep-alive','x-accel-buffering':'no'});
      const tick=()=>{if(res.destroyed||res.writableNeedDrain)return;try{res.write(`data: ${JSON.stringify(station.snapshot())}\n\n`);}catch{clearInterval(timer);}};
      const timer=setInterval(tick,850);tick();req.on('close',()=>clearInterval(timer));return;
    }
    if(url.pathname==='/api/action'&&req.method==='POST'){
      if(station.fightClub?.active)return json(res,409,{error:'Fight Club is live; normal radio controls are locked.'});
      if(!sameOrigin(req))return json(res,403,{error:'Invalid origin'});
      if(!req.headers['content-type']?.startsWith('application/json'))return json(res,415,{error:'JSON required'});
      try{
        const {action,value,id,url:trackUrl,index}=await readBody(req);
        let result=null;
        switch(action){
          case 'pause':station.pause();break;
          case 'resume':station.resume();break;
          case 'skip':station.skip();break;
          case 'shuffle':throw Error('Queue order is locked.');
          case 'auto':station.setAuto(Boolean(value));break;
          case 'autoMode':result=station.setAutoMode(value);break;
          case 'loop':result=station.toggleLoop();break;
          case 'volume':result=station.setVolume(value);break;
          case 'seek':result=await station.seek(Number(value));break;
          case 'layout':result=station.setLayout(value);break;
          case 'theme':result=station.setTheme(value);break;
          case 'audio':result=station.setAudioSettings(value);break;
          case 'preset':result=station.setAudioPreset(value);break;
          case 'remove':result=station.queue.remove(Number(id),'999999999999999999',false).title;break;
          case 'move':throw Error('Queue order is locked.');
          case 'vote':throw Error('Queue voting is disabled.');
          case 'favorite':result=station.library.favorite('999999999999999999',trackUrl);station.changed();break;
          case 'playlistCreate':result=station.library.create(value);station.changed();break;
          case 'playlistAdd':result=station.library.add(value,trackUrl);station.changed();break;
          case 'playlistRemove':result=station.library.remove(value,trackUrl);station.changed();break;
          case 'playlistPlay':{
            if(!station.connection)throw Error('Join voice and start the radio in Discord first.');
            const tracks=station.library.getPlaylist(value).slice(0,10);
            const studioRequester='999999999999999999';
            station.queue.assertCanAdd(studioRequester);
            let count=0,failed=0;
            for(const track of tracks.slice(0,station.queue.slotsLeft(studioRequester))){
              try{await station.submit(track.url,studioRequester,null,station.textChannelId);count++;}
              catch(e){failed++;console.warn('[STUDIO PLAYLIST]',e.message);}
            }
            result={queued:count,total:tracks.length,failed,queuedByRequester:station.queue.queuedBy(studioRequester),limit:2};break;
          }
          case 'add':{
            if(typeof trackUrl!=='string'||trackUrl.length>500)throw Error('Invalid song link.');
            if(!station.connection)throw Error('Join voice and start the radio in Discord first.');
            const submitted=await station.submit(trackUrl,'999999999999999999',null,station.textChannelId);
            result={...submitted,ready:displayTrack(station,submitted.ready)};break;
          }
          default:throw Error('Unknown control');
        }
        return json(res,200,{ok:true,result:result===undefined?null:result});
      }catch(e){return json(res,400,{error:String(e.message||e).slice(0,200)});}
    }
    return json(res,404,{error:'Not found'});
  });
  return server;
}
export function startStudioServer(getStation){
  if(process.env.STUDIO_ENABLED!=='true')return null;
  const srv=createStudioServer(getStation);
  const port=Number(process.env.PORT||10000);
  srv.listen(port,'0.0.0.0',()=>console.log(`[STUDIO] Dashboard listening on port ${port}`));
  return srv;
}
