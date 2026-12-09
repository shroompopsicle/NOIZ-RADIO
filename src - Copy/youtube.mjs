/**
 * Best-effort YouTube support for FAKE IT RADIO 8.6.
 * No browser cookies, OAuth credentials, proxies, DRM bypass, or separate servers.
 * Public video access is subject to YouTube availability and applicable policies.
 */
import { spawn } from 'node:child_process';

const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
const SAFE_HTTP_HEADERS = new Set(['user-agent', 'referer', 'origin', 'accept', 'accept-language']);

export function parseYouTubeUrl(input) {
  let u; try { u = new URL(String(input).trim()); } catch { throw Error('Please paste a complete YouTube URL.'); }
  if (u.protocol !== 'https:' || !HOSTS.has(u.hostname.toLowerCase()) || u.port || u.username || u.password)
    throw Error('Only HTTPS YouTube video links are supported.');
  let id;
  if (u.hostname.toLowerCase() === 'youtu.be') id = u.pathname.slice(1);
  else if (u.pathname === '/watch') id = u.searchParams.get('v');
  else if (/^\/(?:shorts|live)\/[-\w]{11}\/?$/.test(u.pathname)) id = u.pathname.split('/')[2];
  if (!/^[A-Za-z0-9_-]{11}$/.test(id || '')) throw Error('Use a YouTube video link, not a playlist, channel or search page.');
  return `https://www.youtube.com/watch?v=${id}`;
}

export function redactProviderError(message) {
  return String(message || '')
    .replace(/https?:\/\/[^\s\]})>"']+/gi, '[media URL omitted]')
    .replace(/(?:authorization|cookie|po[_ -]?token)\s*[:=]\s*\S+/gi, '[credential omitted]')
    .replace(/[\r\n\t]/g, ' ').slice(0, 600);
}
export function classifyYouTubeFailure(message) {
  const value = String(message || '');
  if (/sign in to confirm you.re not a bot|confirm you.re not a bot|human verification|automated requests|captcha/i.test(value))
    return 'YouTube requires human verification for this hosting connection. This Render IP may not be permitted to fetch the video. Do not supply personal browser cookies or account tokens.';
  if (/HTTP (?:Error|status) 403|server returned 403|forbidden|403 Forbidden/i.test(value))
    return 'YouTube denied the media request (HTTP 403). The video or server connection may require verification; another extractor attempt cannot guarantee playback.';
  if (/HTTP (?:Error|status) 429|too many requests|rate.?limit/i.test(value))
    return 'YouTube is rate-limiting this connection (HTTP 429). Try later rather than repeatedly retrying.';
  if (/video unavailable|private video|this video is unavailable/i.test(value))
    return 'This video is unavailable, private, or restricted. Try a different public video.';
  if (/timed out|timeout/i.test(value))
    return 'YouTube media lookup timed out on this connection.';
  return 'YouTube lookup or media decode failed. Check /failures and Render logs for the stage that failed.';
}

export function runYtdlp(args, {timeoutMs = 45000, executable = process.env.YTDLP_BIN || 'yt-dlp', spawnFn = spawn} = {}) {
  return new Promise((resolve, reject) => {
    // Node.js 24 is installed in the existing Render container and solves
    // supported EJS challenges using the yt-dlp[default] companion scripts.
    const proc = spawnFn(executable, [
      '--no-playlist', '--no-warnings', '--no-config', '--no-progress',
      '--socket-timeout', '12', '--js-runtimes', 'node', ...args
    ], {stdio:['ignore','pipe','pipe'],windowsHide:true});
    let stdout='', stderr='', done=false;
    const timer=setTimeout(()=>{proc.kill?.('SIGKILL');complete(Error('YouTube lookup timed out.'));},timeoutMs);
    timer.unref?.();
    function complete(error,result){if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve(result);}
    proc.stdout.on('data',c=>{
      stdout+=c.toString();
      if(stdout.length>4000000){proc.kill?.('SIGKILL');complete(Error('YouTube returned too much data.'));}
    });
    proc.stderr.on('data',c=>{stderr=(stderr+c.toString()).slice(-6000);});
    proc.once('error',e=>complete(Error(`YouTube media helper unavailable: ${e.message}`)));
    proc.once('close',code=>code===0?complete(null,stdout.trim()):complete(Error(`YouTube lookup failed: ${redactProviderError(stderr).slice(-500)||`exit ${code}`}`)));
  });
}

/** Default November 14 extractor clients first. Never retry human-verification or
 * rate-limit failures. Only one alternate public client for an ordinary 403. */
export async function runYtdlpPublic(args, options={}) {
  try { return await runYtdlp(args,options); }
  catch(error) {
    const msg=String(error?.message||'');
    if (/sign in to confirm|not a bot|human verification|captcha/i.test(msg)) throw Error(classifyYouTubeFailure(msg));
    if (/429|rate.?limit/i.test(msg)) throw Error(classifyYouTubeFailure(msg));
    if (!/403|forbidden/i.test(msg)) throw error;
    // The November fix explicitly deprioritized web_embedded; don't force it.
    // A single alternative public client may work for a subset of public videos.
    try { return await runYtdlp(['--extractor-args','youtube:player_client=web_safari',...args],options); }
    catch(next) { throw Error(classifyYouTubeFailure(next?.message)); }
  }
}

function validatePublicMediaUrl(raw) {
  let u; try {u=new URL(String(raw||''));}catch{throw Error('YouTube did not return a valid media URL.');}
  if(u.protocol!=='https:'||u.port||u.username||u.password||!/(?:^|\.)googlevideo\.com$/i.test(u.hostname))
    throw Error('YouTube returned an invalid stream URL (not a Googlevideo HTTPS media endpoint).');
  return u.toString();
}
function safeHeaders(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))return {};
  const headers={};
  for(const [key,raw] of Object.entries(value)) {
    if(!SAFE_HTTP_HEADERS.has(key.toLowerCase())||typeof raw!=='string'||raw.length>420||/[\r\n\0]/.test(raw))continue;
    if(!/^[\x20-\x7E]+$/.test(raw))continue;
    // Only the extractor's public HTTP request hints, never credentials.
    const canonical=key.toLowerCase()==='user-agent'?'User-Agent':key.toLowerCase()==='referer'?'Referer':key.toLowerCase()==='origin'?'Origin':key.toLowerCase()==='accept-language'?'Accept-Language':'Accept';
    headers[canonical]=raw;
  }
  return headers;
}

export async function resolveYouTube(raw, options={}) {
  const url=parseYouTubeUrl(raw);
  const json=JSON.parse(await runYtdlpPublic(['-J','--skip-download',url],options));
  if(json.is_live===true||json.live_status==='is_live')throw Error('Live YouTube broadcasts are not supported; use a finished public video.');
  return {
    url,provider:'youtube',
    title:String(json.title||'YouTube video').slice(0,100),
    artist:String(json.uploader||json.channel||'YouTube creator').slice(0,70),
    coverUrl:/^https:\/\//.test(json.thumbnail||'')?json.thumbnail:null,
    duration:Number.isFinite(+json.duration)&&+json.duration>0&&+json.duration<=21600?Math.ceil(+json.duration):null
  };
}

/**
 * Resolve the *selected* format plus yt-dlp's public request headers. Signed
 * Googlevideo URLs often require the original User-Agent/Referer in FFmpeg.
 * Do not cache these short-lived URLs to disk or send them to chat/logs.
 */
export async function getYouTubeStreamAsset(raw,options={}) {
  const url=parseYouTubeUrl(raw);
  const json=JSON.parse(await runYtdlpPublic(['-J','--skip-download','-f','bestaudio/best',url],options));
  if(json.is_live===true||json.live_status==='is_live')throw Error('Live YouTube broadcasts are unsupported.');
  const selected=json.requested_downloads?.[0]||json.requested_formats?.[0]||json;
  let streamUrl=selected.url||json.url;
  if(!streamUrl){
    // Some releases omit URL in -J yet return it with -g.
    const output=await runYtdlpPublic(['-f','bestaudio/best','-g',url],options);
    streamUrl=output.split(/\r?\n/)[0]?.trim();
  }
  return {
    file:validatePublicMediaUrl(streamUrl),
    headers:safeHeaders(selected.http_headers||json.http_headers),
    cleanup:null
  };
}
/** Legacy API retained for older commands and extensions. */
export async function getYouTubeStreamUrl(raw,options={}) {
  const output=await runYtdlpPublic(['-f','bestaudio/best','-g',parseYouTubeUrl(raw)],options);
  return validatePublicMediaUrl(output.split(/\r?\n/)[0]?.trim());
}

/** Insert HTTP headers immediately before the matching FFmpeg -i input.
 * This is deliberately a NO-OP for all Suno and local-file sources. */
export function withYouTubeHttpHeaders(ffmpegArgs,assets=[]) {
  const result=[];let inputIndex=0;
  for(let i=0;i<ffmpegArgs.length;i++){
    const item=ffmpegArgs[i];
    if(item==='-i'&&i+1<ffmpegArgs.length){
      const asset=assets[inputIndex++];
      const headers=safeHeaders(asset?.headers);
      if(Object.keys(headers).length){
        if(headers['User-Agent'])result.push('-user_agent',headers['User-Agent']);
        const lines=Object.entries(headers).filter(([k])=>k!=='User-Agent').map(([k,v])=>`${k}: ${v}\r\n`).join('');
        if(lines)result.push('-headers',lines);
      }
    }
    result.push(item);
  }
  return result;
}

/** Verify decodable PCM, not merely a stream URL. /ytcheck is staff-only
 * and rate-limited upstream, and this probe never writes or keeps media. */
export function probeYouTubeAudio(asset,{timeoutMs=25000,spawnFn=spawn}={}) {
  const safe=validatePublicMediaUrl(asset?.file);
  const pcmArgs=withYouTubeHttpHeaders([
    '-hide_banner','-loglevel','error','-nostdin','-rw_timeout','15000000',
    '-i',safe,'-map','0:a:0','-t','2','-vn','-sn','-dn','-ac','1','-ar','8000','-f','s16le','pipe:1'
  ],[asset]);
  return new Promise((resolve,reject)=>{
    const proc=spawnFn('ffmpeg',pcmArgs,{stdio:['ignore','pipe','pipe'],windowsHide:true});
    let bytes=0,stderr='',done=false;
    const timer=setTimeout(()=>{proc.kill?.('SIGKILL');finish(Error('FFmpeg audio probe timed out.'));},timeoutMs);
    timer.unref?.();
    function finish(error){if(done)return;done=true;clearTimeout(timer);error?reject(error):resolve({pcmBytes:bytes});}
    proc.stdout.on('data',c=>{bytes+=c.length;});
    proc.stderr.on('data',c=>{stderr=(stderr+c.toString()).slice(-3000);});
    proc.once('error',e=>finish(Error(`FFmpeg probe unavailable: ${e.message}`)));
    proc.once('close',code=>{
      if(code===0&&bytes>=4096)return finish(null);
      finish(Error(`FFmpeg could not decode audio${code!==null?` (exit ${code})`:''}: ${redactProviderError(stderr).slice(-220)||'insufficient PCM received'}`));
    });
  });
}
