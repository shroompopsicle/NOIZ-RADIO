/** Discord Activity backend: verified OAuth identify + per-user short lived sessions.
 * The client cannot select another Discord user ID or get admin permissions without guild verification.
 */
import crypto from 'node:crypto';
import { publicLiveState } from './live-state.mjs';
import { actionQueue } from './queue-actions.mjs';
const MAX_SESSIONS=500, TTL=4*60*60*1000;
function cleanError(e){return String(e?.message||e||'Request failed').slice(0,200);}
export class ActivityAccess {
  constructor(getStation,{clientId=process.env.DISCORD_CLIENT_ID||process.env.GUILD_APPLICATION_ID,clientSecret=process.env.DISCORD_CLIENT_SECRET,guildId=process.env.GUILD_ID,fetcher=globalThis.fetch,now=()=>Date.now()}={}){
    this.getStation=getStation;this.clientId=clientId;this.clientSecret=clientSecret;this.guildId=guildId;this.fetcher=fetcher;this.now=now;this.sessions=new Map();this.lastAction=new Map();
  }
  isConfigured(){return Boolean(/^\d{15,25}$/.test(this.clientId||'')&&this.clientSecret&&/^\d{15,25}$/.test(this.guildId||''));}
  gc(){const t=this.now();for(const [token,s] of this.sessions)if(s.exp<=t)this.sessions.delete(token);while(this.sessions.size>MAX_SESSIONS)this.sessions.delete(this.sessions.keys().next().value);}
  session(req){const raw=String(req.headers.authorization||'');if(!raw.startsWith('Bearer '))return null;const token=raw.slice(7);if(!/^[A-Za-z0-9_-]{40,100}$/.test(token))return null;const s=this.sessions.get(token);if(!s||s.exp<=this.now()){this.sessions.delete(token);return null;}return s;}
  async exchange({code,guildId}){
    if(!this.isConfigured())throw Error('Discord Activity is not configured. Set DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET.');
    if(guildId!==this.guildId)throw Error('Open this Activity from THE NOISE ORGY Discord server.');
    if(typeof code!=='string'||code.length<5||code.length>1000)throw Error('Missing Discord authorization code.');
    const station=this.getStation();if(!station?.guild)throw Error('Radio is starting.');
    const reply=await this.fetcher('https://discord.com/api/v10/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:this.clientId,client_secret:this.clientSecret,grant_type:'authorization_code',code}),signal:AbortSignal.timeout(12000)});
    if(!reply.ok)throw Error('Discord authorization was not accepted. Close and reopen the Activity.');
    const credentials=await reply.json();if(!credentials.access_token)throw Error('Discord did not return a usable login.');
    const userReply=await this.fetcher('https://discord.com/api/v10/users/@me',{headers:{authorization:`Bearer ${credentials.access_token}`},signal:AbortSignal.timeout(12000)});
    if(!userReply.ok)throw Error('Discord identity verification failed.');
    const user=await userReply.json();if(!/^\d{15,25}$/.test(user.id||''))throw Error('Invalid Discord user identity.');
    let member;try{member=await station.guild.members.fetch(user.id);}catch{throw Error('You must be a member of the radio server.');}
    const moderator=Boolean(member.permissions?.has?.('ManageGuild')||member.permissions?.has?.('Administrator'));
    this.gc();const token=crypto.randomBytes(32).toString('base64url');const session={id:user.id,name:String(user.global_name||user.username||'Listener').slice(0,50),moderator,exp:this.now()+TTL};this.sessions.set(token,session);
    return {access_token:credentials.access_token,session_token:token,name:session.name,moderator};
  }
  state(session){const s=this.getStation();if(!s)throw Error('Radio is starting.');return {...publicLiveState(s.publicSnapshot?.()||s.snapshot()),you:{name:session.name,moderator:session.moderator,queued:s.queue.queuedBy(session.id),limit:2}};}
  async action(session,payload={}){
    const s=this.getStation();if(!s)throw Error('Radio is starting.');
    if(s.fightClub?.active)throw Error('Fight Club is live; normal radio controls are locked.');
    const action=payload.action;const now=this.now();const key=`${session.id}:${action}`;
    if(now-(this.lastAction.get(key)||0)<(action==='add'?4000:650))throw Error('Please allow a moment between controls.');
    let result;
    switch(action){
      case 'add':{
        if(typeof payload.url!=='string'||payload.url.length>500)throw Error('Paste one valid Suno song link.');
        s.queue.assertCanAdd(session.id);
        const channelId=String(payload.channelId||'');let channel=null;
        if(!s.connection&&/^\d{15,25}$/.test(channelId)){
          const voice=s.guild.voiceStates?.cache?.get(session.id)?.channelId;
          if(voice!==channelId)throw Error('Join the intended Discord voice channel first.');
          const found=await s.guild.channels.fetch(channelId);
          if(found?.isVoiceBased?.())channel=found;
        }
        const submitted=await s.submit(payload.url,session.id,channel,s.textChannelId);result={queued:Boolean(submitted?.ready),position:Number(submitted?.position)||0,title:String(submitted?.ready?.title||'Song').slice(0,110),remaining:s.queue.slotsLeft(session.id)};break;
      }
      case 'vote':throw Error('Queue voting is disabled.');
      case 'like':result=s.like(session.id);break;
      case 'remove':result=actionQueue(s,{action:'remove',id:Number(payload.id)},session.id,false);break;
      case 'move':throw Error('Queue reordering is disabled for everyone.');
      case 'pause':case 'resume':case 'skip':case 'shuffle':case 'auto':case 'alwayson':{
        if(action==='shuffle')throw Error('Queue order is locked.');
        if(action==='skip'){result=s.skipFor(session.id,session.moderator);break;}
        if(!session.moderator)throw Error('Only server managers may control this playback setting.');
        if(action==='auto')result=s.setAuto(Boolean(payload.value));
        else if(action==='alwayson')result=s.setAlwaysOn(Boolean(payload.value));
        else result=s[action]();break;
      }
      default:throw Error('Unknown Activity action.');
    }
    this.lastAction.set(key,now);if(this.lastAction.size>1200)this.lastAction.clear();
    return result===undefined?null:result;
  }
}
export function safeActivityError(e){return cleanError(e);}
