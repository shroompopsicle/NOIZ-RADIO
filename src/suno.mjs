/** Resolve Suno share links, including anonymous web-player-authorized Link Only audio. */
import { artworkCandidates } from './artwork.mjs';
import {coverAnimationFromClip} from './panel-video.mjs';
import { selectEncryptedAudio, SUNO_API } from './suno-authorized.mjs';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const SUNO_HOSTS = new Set(['suno.com', 'www.suno.com']);
const API_HOST = SUNO_API;
const DEFAULT_HEADERS = { accept: 'text/html,application/json;q=0.8', 'user-agent': 'FAKE-IT-RADIO/3.0 (+Discord community bot)' };

export function parseSunoUrl(input) {
  let u;
  try { u = new URL(String(input).trim()); } catch { throw Error('Please paste a complete Suno song link (https://suno.com/…).'); }
  if (u.protocol !== 'https:' || !SUNO_HOSTS.has(u.hostname.toLowerCase()) || u.username || u.password || u.port) {
    throw Error('Only HTTPS links on suno.com are supported.');
  }
  if (!/^\/(?:song|s)\/[A-Za-z0-9_-]+\/?$/.test(u.pathname)) {
    throw Error('Please use a single Suno song or share link, not a profile or playlist.');
  }
  u.search = ''; u.hash = ''; return u.toString();
}
export function validateMediaUrl(input) {
  let u;
  try { u = new URL(input); } catch { throw Error('Suno did not provide a valid public MP4 source.'); }
  if (u.protocol !== 'https:' || u.username || u.password || u.port ||
      !/^cdn\d*\.suno\.ai$/i.test(u.hostname) || !u.pathname.toLowerCase().endsWith('.mp4')) {
    throw Error('Suno did not provide an accessible public MP4 source.');
  }
  return u.toString();
}
function unescapeMeta(str) {
  return String(str || '').replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'")
    .replaceAll('&#x27;', "'").replaceAll('&#x2F;', '/').replaceAll('\\/', '/');
}
function metaTags(html) {
  const out = {};
  for (const match of html.matchAll(/<meta\s+[^>]{1,3000}>/gi)) {
    const props = {};
    for (const a of match[0].matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)) props[a[1].toLowerCase()] = unescapeMeta(a[3]);
    const name = props.property || props.name; if (name && props.content) out[name.toLowerCase()] = props.content;
  }
  return out;
}
function embeddedField(html, name) {
  const match = html.match(new RegExp('"' + name + '"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"', 'i'));
  if (!match) return null;
  try { return unescapeMeta(JSON.parse('"' + match[1] + '"')); } catch { return null; }
}
function textValue(value, limit = 95) {
  return String(value || '').replace(/[\r\n\t@`<>]/g, ' ').trim().slice(0, limit);
}
async function readPage(url, fetchFn) {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(current);
    if (u.protocol !== 'https:' || !SUNO_HOSTS.has(u.hostname) || u.port) throw Error('Suno redirected to an unexpected domain.');
    const res = await fetchFn(current, { method: 'GET', redirect: 'manual', headers: DEFAULT_HEADERS, signal: AbortSignal.timeout(12000) });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const loc = res.headers.get('location'); if (!loc) throw Error('Suno redirect was missing a destination.');
      await res.body?.cancel(); current = new URL(loc, current).toString(); continue;
    }
    if (!res.ok) throw Error(`Suno did not make this link available (HTTP ${res.status}).`);
    if (Number(res.headers.get('content-length') || 0) > 3000000) throw Error('Unexpected Suno page size.');
    const html = await res.text();
    if (html.length > 3000000) throw Error('Unexpected Suno page size.');
    return { url: current, html };
  }
  throw Error('Too many Suno redirects.');
}
async function readClip(id, fetchFn) {
  try {
    const res = await fetchFn(`${API_HOST}/api/clip/${id}`, { redirect: 'error', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    if (!res.ok || Number(res.headers.get('content-length') || 0) > 400000) {await res.body?.cancel();return {};}
    const raw = await res.text(); const data = raw.length < 400000 ? JSON.parse(raw) : {}; return data?.clip || data;
  } catch { return {}; }
}
/** Accept explicitly exposed, unencrypted public CDN audio; never guess private URLs. */
export function validatePublicAudioUrl(input) {
  let u;try {u=new URL(input);}catch {throw Error('Suno did not expose a valid public audio URL.');}
  if(u.protocol!=='https:'||u.username||u.password||u.port||!/^cdn\d*\.suno\.ai$/i.test(u.hostname)|| !/\.(?:mp3|wav|m4a|aac)$/i.test(u.pathname))throw Error('Suno did not expose an accessible public audio URL.');
  return u.toString();
}
/** Check headers without retrieving the full recording. An allowed CDN may reject
 * HEAD or ranged GET while allowing ordinary streaming GET. Only inspect headers,
 * then cancel the response body immediately. All requests use the validated host. */
export async function probePublicMedia(url, fetchFn, kind='video') {
  const attempts = [
    { method: 'HEAD' },
    { method: 'GET', headers: { Range: 'bytes=0-0' } },
    { method: 'GET' }
  ];
  let status = 0;
  for (let i=0; i<attempts.length; i++) {
    let response;
    try {
      response = await fetchFn(url, { ...attempts[i], redirect: 'error', signal: AbortSignal.timeout(12000) });
      status = response.status;
      if (status === 200 || status === 206) {
        const type = String(response.headers.get('content-type') || '').toLowerCase();
        await response.body?.cancel();
        if (type && !type.includes(`${kind}/`) && !type.includes('octet-stream'))
          throw Error(`Suno supplied ${type} instead of playable ${kind}.`);
        return;
      }
      await response.body?.cancel();
    } catch(e) {
      // If an HTTP request is technically blocked, try the other safe probe
      // methods. Content-type mismatches are not network errors.
      if (/instead of playable/.test(e.message)) throw e;
      if (i === attempts.length-1) throw Error(`Suno public ${kind} probe failed: ${e.message}`);
      continue;
    }
    // Known unavailable files are not rescued by another request method.
    if (status === 404 || status === 410 || status === 451) break;
    // A rejected HEAD, range, or ordinary GET may still permit the next method.
    if (![403, 405, 416, 429, 501].includes(status)) break;
  }
  throw Error(`Suno ${kind} is unavailable (HTTP ${status}).`);
}

function distinct(values) {
  return [...new Set(values.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()))];
}

/** A Link Only share permits *viewing* the song, but may not expose a standalone
 * playable media file. Explicit public video/audio metadata is preferred; the
 * conventional MP4 convention remains a last resort for older published songs.
 * Never derive audio URLs or obtain credentials from the user's session. */
export async function resolveSuno(url, { fetchFn = fetch, probe = true } = {}) {
  const link = parseSunoUrl(url);
  const page = await readPage(link, fetchFn);
  const tags = metaTags(page.html);
  const id = page.url.match(UUID)?.[0] || page.html.match(/(?:suno\.com\/song\/|"id"\s*:\s*")([0-9a-f-]{36})/i)?.[1] || null;
  const clip = id ? await readClip(id, fetchFn) : {};
  const covers = artworkCandidates(clip,tags,Object.fromEntries(['image_url','image_large_url','imageUrl','imageLargeUrl'].map(key=>[key,embeddedField(page.html,key)])),id);
  const videoUrl = distinct([clip.video_url,clip.videoUrl,tags['og:video:secure_url'],tags['og:video:url'],tags['og:video'],embeddedField(page.html,'video_url')]).map(value=>{try{return validateMediaUrl(value);}catch{return null;}}).find(Boolean)||null;
  const coverAnimationUrl = coverAnimationFromClip(clip);
  // Suno's current Link Only player exposes a grantable encrypted M4A stream.
  // Prefer this explicit API media entry over old MP3 and conventional MP4 guesses.
  if (id && clip.status === 'complete' && selectEncryptedAudio(clip)) {
    return {
      provider: 'suno', url: link, playback: 'mango',
      title: textValue(clip.title || tags['og:title'] || `Suno song ${id.slice(0,8)}`),
      artist: textValue(clip.display_name || clip.user?.display_name || clip.user?.username || 'Suno creator', 65),
      coverUrl: covers[0]||null, coverCandidates:covers, coverAnimationUrl, videoUrl, clipId:id?.toLowerCase()||null,
      duration: Number.isFinite(Number(clip.metadata?.duration || clip.duration)) && Number(clip.metadata?.duration || clip.duration) > 0 && Number(clip.metadata?.duration || clip.duration) <= 7200
        ? Math.ceil(Number(clip.metadata?.duration || clip.duration)) : null
    };
  }
  const videos = distinct([
    clip.video_url, clip.videoUrl,
    tags['og:video:secure_url'], tags['og:video:url'], tags['og:video'],
    tags['twitter:player:stream'],
    embeddedField(page.html, 'video_url'), embeddedField(page.html, 'videoUrl')
  ]);
  const audios = distinct([
    clip.audio_url, clip.audioUrl,
    tags['og:audio:secure_url'], tags['og:audio:url'], tags['og:audio'],
    embeddedField(page.html, 'audio_url'), embeddedField(page.html, 'audioUrl')
  ]);
  // Prefer expressly advertised audio to save bandwidth; video remains a fallback.
  const candidates = [
    ...audios.map(value => ({ value, kind: 'audio', declared: true })),
    ...videos.map(value => ({ value, kind: 'video', declared: true })),
    ...(id ? [{ value: `https://cdn1.suno.ai/${id}.mp4`, kind: 'video', declared: false }] : [])
  ];
  let mediaUrl = null;
  const failures = [];
  const seen = new Set();
  for (const candidate of candidates) {
    if (seen.has(candidate.value)) continue;
    seen.add(candidate.value);
    try {
      const checked = candidate.kind === 'audio' ? validatePublicAudioUrl(candidate.value) : validateMediaUrl(candidate.value);
      if (probe) await probePublicMedia(checked, fetchFn, candidate.kind);
      mediaUrl = checked;
      break;
    } catch(e) {
      failures.push(`${candidate.kind}: ${e.message}`);
    }
  }
  if (!mediaUrl) {
    const reason = failures.length ? ` Last access check: ${failures[failures.length-1]}` : '';
    throw Error(`Suno shared the song page but did not expose an accessible public audio/video file.${reason} Link Only sharing does not guarantee external audio streaming.`);
  }
  return {
    provider: 'suno',
    url: link,
    mediaUrl, playback:'public',
    title: textValue(clip.title || tags['og:title'] || tags['twitter:title'] || `Suno song ${id?.slice(0, 8) || ''}`),
    artist: textValue(clip.display_name || clip.user?.display_name || clip.user?.username || 'Suno creator', 65),
    coverUrl: covers[0]||null, coverCandidates:covers, coverAnimationUrl, videoUrl, clipId:id?.toLowerCase()||null,
    duration: Number.isFinite(Number(clip.metadata?.duration || clip.duration)) && Number(clip.metadata?.duration || clip.duration) > 0 && Number(clip.metadata?.duration || clip.duration) <= 7200 ? Math.ceil(Number(clip.metadata?.duration || clip.duration)) : null
  };
}
