/** Self-service, permission-confirmed audio registrations for Suno share URLs.
 * No DJ gate; the creator supplies their own licensed audio via a Discord attachment.
 * Source uploads are bounded and verified with ffprobe before being made playable.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseSunoUrl } from './suno.mjs';

const execFileAsync = promisify(execFile);
const MIME = /^(audio\/[a-z0-9.+-]+|application\/(octet-stream|ogg|x-m4a))$/i;
const EXT = /\.(mp3|wav|m4a|aac|ogg|flac)$/i;
const CDN = new Set(['cdn.discordapp.com', 'media.discordapp.net']);
const MAX_SECONDS = 60 * 45;
const MAX_PER_USER = 40;
const MAX_ENTRIES = 800;

function text(input, max) {
  const value = String(input || '').replace(/[\r\n\t`<>@]/g, ' ').trim().slice(0, max);
  if (!value) throw Error('Please supply a title and artist name.');
  return value;
}
export function validateAttachment(attachment, limitBytes) {
  if (!attachment || !Number.isSafeInteger(attachment.size) || attachment.size <= 0 || attachment.size > limitBytes)
    throw Error(`Attach one audio file smaller than ${Math.floor(limitBytes / 1024 / 1024)} MB.`);
  const filename = String(attachment.name || '');
  if (!EXT.test(filename) || (attachment.contentType && !MIME.test(attachment.contentType)))
    throw Error('Attach an audio file in MP3, WAV, M4A, AAC, OGG or FLAC format.');
  let url;
  try { url = new URL(attachment.url); } catch { throw Error('Discord did not supply a valid attachment URL.'); }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || !CDN.has(url.hostname.toLowerCase()))
    throw Error('Only audio attachments delivered by Discord are accepted.');
  return url.toString();
}
export function registrationKey(raw) {
  return crypto.createHash('sha256').update(parseSunoUrl(raw)).digest('hex');
}
export async function inspectAudio(file, { execFn = execFileAsync } = {}) {
  const { stdout } = await execFn('ffprobe', [
    '-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file
  ], { timeout: 25000, maxBuffer: 100_000 });
  let meta;
  try { meta = JSON.parse(stdout); } catch { throw Error('FFprobe could not identify an audio recording.'); }
  const duration = Number(meta.format?.duration);
  if (!Array.isArray(meta.streams) || !meta.streams.some(s => s.codec_type === 'audio') ||
      !Number.isFinite(duration) || duration < 1 || duration > MAX_SECONDS)
    throw Error('The attachment is not a supported audio recording (maximum 45 minutes).');
  return duration;
}

export class RegisteredTracks {
  constructor(dataDir, rows = {}, { maxBytes = 20 * 1024 * 1024, maxTotalBytes = 1500 * 1024 * 1024, fetchFn = fetch, inspectFn = inspectAudio } = {}) {
    this.dir = path.join(dataDir, 'registered-audio');
    this.rows = {};
    this.maxBytes = maxBytes;
    this.maxTotalBytes = maxTotalBytes;
    this.fetchFn = fetchFn;
    this.inspectFn = inspectFn;
    this.active = new Set();
    fs.mkdirSync(this.dir, { recursive: true });
    for (const row of Object.values(rows || {})) {
      if (!row || typeof row.url !== 'string') continue;
      try {
        const url = parseSunoUrl(row.url), key = registrationKey(url);
        if (row.key !== key || typeof row.ownerId !== 'string' || !/^\d{15,25}$/.test(row.ownerId)) continue;
        if (!Number.isSafeInteger(row.bytes) || row.bytes <= 0 || row.bytes > maxBytes) continue;
        if (!Number.isFinite(row.duration) || row.duration < 1 || row.duration > MAX_SECONDS) continue;
        if (!fs.existsSync(this.filenameFor(key))) continue;
        this.rows[key] = { key, url, provider: 'suno', ownerId: row.ownerId, title: text(row.title,95), artist:text(row.artist,75), duration:row.duration, bytes:row.bytes, registeredAt:row.registeredAt || null };
      } catch { /* ignore damaged metadata without touching user's disk */ }
    }
  }
  filenameFor(key) { if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid audio ID.'); return path.join(this.dir, `${key}.audio`); }
  get(raw) {
    const key = registrationKey(raw), row = this.rows[key];
    if (!row || !fs.existsSync(this.filenameFor(key))) return null;
    return { url:row.url, provider:'suno', title:row.title, artist:row.artist, duration:row.duration, localPath:this.filenameFor(key), registeredBy:row.ownerId };
  }
  snapshot() { return { ...this.rows }; }
  get size() { return Object.keys(this.rows).length; }
  async register({ url:raw, attachment, title, artist, ownerId, confirmedRights }) {
    if (confirmedRights !== true) throw Error('You must confirm that you own this recording or have permission to rebroadcast it.');
    if (!/^\d{15,25}$/.test(String(ownerId))) throw Error('Invalid Discord member ID.');
    const url = parseSunoUrl(raw), key = registrationKey(url);
    const source = validateAttachment(attachment, this.maxBytes);
    if (this.active.has(key)) throw Error('This link is already being registered. Please retry shortly.');
    if (!this.rows[key] && this.size >= MAX_ENTRIES) throw Error('The radio has reached its registration limit.');
    if (this.rows[key] && this.rows[key].ownerId !== ownerId) throw Error('This link was registered by another member. Ask an administrator to review it.');
    if (!this.rows[key] && Object.values(this.rows).filter(r=>r.ownerId === ownerId).length >= MAX_PER_USER) throw Error('You have reached the maximum of 40 registered tracks.');
    const total = Object.values(this.rows).reduce((sum, row)=>sum + row.bytes, 0) - (this.rows[key]?.bytes || 0);
    if (total + attachment.size > this.maxTotalBytes) throw Error('The radio storage quota is full. Contact a server administrator.');
    const cleanedTitle = text(title,95), cleanedArtist = text(artist,75);
    this.active.add(key);
    const tmp = path.join(this.dir, `upload-${crypto.randomUUID()}.part`);
    try {
      let link = source, res;
      for (let redirectCount = 0; redirectCount < 4; redirectCount++) {
        res = await this.fetchFn(link, {redirect:'manual', signal:AbortSignal.timeout(90_000)});
        if (![301,302,303,307,308].includes(res.status)) break;
        const location = res.headers.get('location');
        if (!location) throw Error('Discord attachment redirect was incomplete.');
        const next = new URL(location, link);
        if (next.protocol !== 'https:' || next.port || next.username || next.password || !CDN.has(next.hostname.toLowerCase()))
          throw Error('Discord attachment redirected to an untrusted host.');
        link = next.toString();
        await res.body?.cancel();
        if (redirectCount === 3) throw Error('Too many Discord attachment redirects.');
      }
      if (!res.ok || !res.body) throw Error(`Discord audio download failed (HTTP ${res.status}).`);
      const claimed = Number(res.headers.get('content-length') || 0);
      if (claimed > this.maxBytes) throw Error('Discord file exceeds the upload limit.');
      let count = 0;
      const upper = this.maxBytes, expected = attachment.size;
      const limit = new Transform({ transform(chunk, _enc, cb) {
        count += chunk.length;
        cb(count > upper || count > expected ? Error('Audio download exceeded the permitted size.') : null, chunk);
      }});
      await pipeline(Readable.fromWeb(res.body), limit, fs.createWriteStream(tmp, { flags:'wx', mode:0o600 }));
      if (count !== attachment.size) throw Error('Incomplete Discord audio download; please retry.');
      const duration = await this.inspectFn(tmp);
      await fsp.rename(tmp, this.filenameFor(key));
      const row = {key,url,provider:'suno',ownerId,title:cleanedTitle,artist:cleanedArtist,duration,bytes:count,registeredAt:new Date().toISOString()};
      this.rows[key]=row;
      return { ...row, localPath:this.filenameFor(key) };
    } finally { this.active.delete(key); await fsp.rm(tmp, {force:true}).catch(()=>{}); }
  }
  async unregister(raw, actorId, admin = false, inUse = false) {
    const key = registrationKey(raw), row = this.rows[key];
    if (!row) throw Error('That Suno link has not been registered.');
    if (row.ownerId !== actorId && !admin) throw Error('Only the uploader or a server administrator can unregister it.');
    if (inUse) throw Error('This recording is currently playing or queued. Remove it from the queue first.');
    if (this.active.has(key)) throw Error('Registration is still in progress.');
    delete this.rows[key];
    await fsp.rm(this.filenameFor(key), { force:true });
    return row;
  }
}
