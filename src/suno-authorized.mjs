/** Suno Link Only playback through the anonymous rights granted by Suno's web player.
 * The media key lives only in memory; plaintext is stored temporarily for FFmpeg.
 * Based on the user's successfully tested playback probe and the MIT-licensed
 * https://github.com/zarigata/sudodownloader implementation.
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const SUNO_API = 'https://studio-api.prod.suno.com';
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const HEADERS = {
  'user-agent': 'Mozilla/5.0 (compatible; FAKE-IT-RADIO/4.0)',
  accept: 'application/json, text/plain, */*',
  origin: 'https://suno.com',
  referer: 'https://suno.com/'
};

export function isSunoMediaHost(url) {
  try {
    const u = new URL(url);
    // CloudFront is a media-delivery network used in Suno's own clip metadata.
    // The URL must be explicitly provided by the authenticated Suno API response;
    // NEVER accept a user-provided raw media URL here.
    return u.protocol === 'https:' && !u.username && !u.password && !u.port &&
      (/^d[a-z0-9]{8,32}\.cloudfront\.net$/i.test(u.hostname) || /^cdn\d*\.suno\.ai$/i.test(u.hostname));
  } catch { return false; }
}

export function selectEncryptedAudio(clip) {
  const media = Array.isArray(clip?.media_urls) ? clip.media_urls : [];
  return media.find(x => x && typeof x.url === 'string' && isSunoMediaHost(x.url) &&
    (!x.delivery || x.delivery === 'progressive') &&
    !String(x.content_type || '').toLowerCase().startsWith('video') &&
    !['mp4', 'video/mp4'].includes(String(x.content_type || '').toLowerCase()) &&
    (String(x.content_type || '').toLowerCase().includes('opus') ||
     String(x.content_type || '').toLowerCase().includes('audio') ||
     String(x.content_type || '').toLowerCase().includes('m4a')));
}

async function requestJson(url, options, fetchFn) {
  const res = await fetchFn(url, { ...options, redirect: 'error', headers: { ...HEADERS, ...(options?.headers || {}) }, signal: options?.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(25000)]) : AbortSignal.timeout(25000) });
  if ([401, 403, 429].includes(res.status)) throw Error(`Suno denied playback authorization (HTTP ${res.status}); not retrying.`);
  if (!res.ok) throw Error(`Suno request failed (HTTP ${res.status}).`);
  if (Number(res.headers.get('content-length') || 0) > 500000) throw Error('Unexpectedly large Suno API response.');
  const raw = await res.text();
  if (raw.length > 500000) throw Error('Unexpectedly large Suno API response.');
  return JSON.parse(raw);
}

export async function fetchSunoClip(clipId, { fetchFn = fetch, signal } = {}) {
  if (!UUID.test(clipId)) throw Error('Invalid Suno clip ID.');
  const result = await requestJson(`${SUNO_API}/api/clip/${clipId}`, { signal }, fetchFn);
  const clip = result?.clip && typeof result.clip === 'object' ? result.clip : result;
  if (!clip || String(clip.id).toLowerCase() !== clipId.toLowerCase()) throw Error('Suno clip metadata ID mismatch.');
  return clip;
}

function unwrapRights(wrapped, clipId, wrappingKey) {
  if (typeof wrapped !== 'string' || wrapped.length > 3000) throw Error('Invalid rights payload.');
  const bytes = Buffer.from(wrapped, 'base64');
  if (bytes.length < 29) throw Error('Incomplete encrypted rights payload.');
  const nonce = bytes.subarray(0, 12);
  const ciphertext = bytes.subarray(12, -16);
  const tag = bytes.subarray(-16);
  const decryptor = crypto.createDecipheriv('aes-256-gcm', wrappingKey, nonce);
  decryptor.setAAD(Buffer.from(clipId, 'utf8'));
  decryptor.setAuthTag(tag);
  return Buffer.concat([decryptor.update(ciphertext), decryptor.final()]);
}

export function decryptAuthorizedAudio(encrypted, clipId, rights) {
  if (!UUID.test(clipId)) throw Error('Invalid Suno clip ID.');
  if (!rights || !['key','iv','glt'].every(x => typeof rights[x] === 'string' && rights[x])) throw Error('Suno did not grant complete playback rights.');
  const wrappingKey = crypto.createHash('sha256').update(rights.glt, 'utf8').digest();
  const key = unwrapRights(rights.key, clipId, wrappingKey);
  const iv = unwrapRights(rights.iv, clipId, wrappingKey);
  if (![16, 24, 32].includes(key.length) || iv.length !== 16) throw Error('Suno returned unexpected audio key dimensions.');
  const dec = crypto.createDecipheriv(`aes-${key.length * 8}-ctr`, key, iv);
  const decoded = Buffer.concat([dec.update(encrypted), dec.final()]);
  if (decoded.length < 12 || decoded.toString('ascii', 4, 8) !== 'ftyp') throw Error('Decoded Suno stream was not a valid M4A container.');
  return decoded;
}

async function boundedAudio(response, maxBytes, signal) {
  if ([401, 403, 429].includes(response.status)) throw Error(`Suno denied the media stream (HTTP ${response.status}); not retrying.`);
  if (response.status !== 200) throw Error(`Suno media stream failed (HTTP ${response.status}).`);
  const type = String(response.headers.get('content-type') || '').toLowerCase();
  if (type && !type.includes('audio/') && !type.includes('octet-stream')) throw Error(`Suno returned ${type}, not audio.`);
  if (Number(response.headers.get('content-length') || 0) > maxBytes) throw Error('Suno song exceeds the 50 MB streaming safety limit.');
  let size = 0; const chunks = [];
  for await (const chunk of response.body) {
    if (signal?.aborted) throw Error('Playback was cancelled.');
    size += chunk.length;
    if (size > maxBytes) throw Error('Suno song exceeds the 50 MB streaming safety limit.');
    chunks.push(Buffer.from(chunk));
  }
  if (!size) throw Error('Suno returned an empty audio stream.');
  return Buffer.concat(chunks, size);
}

/** Return a disposable local M4A path. Caller MUST invoke cleanup() on skip/end/error.
 * One metadata/rights/media request per playback; no account cookies, no stored keys.
 */
export async function prepareAuthorizedSuno(clipId, { fetchFn = fetch, signal, temporaryRoot = os.tmpdir() } = {}) {
  const clip = await fetchSunoClip(clipId, { fetchFn, signal });
  if (clip.status !== 'complete') throw Error('The Suno song is not ready to play.');
  const media = selectEncryptedAudio(clip);
  if (!media) throw Error('Suno did not provide a supported encrypted audio stream.');
  const rights = await requestJson(`${SUNO_API}/api/mango/rights`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content_params: { content_id: clipId, content_type: 'clip' } }), signal
  }, fetchFn);
  if (!['key','iv','glt'].every(k => typeof rights?.[k] === 'string' && rights[k])) throw Error('Suno did not grant complete playback rights.');
  // Never follow media redirects to unknown/untrusted origins.
  const response = await fetchFn(media.url, { method: 'GET', headers: HEADERS, redirect: 'error', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000) });
  const ciphertext = await boundedAudio(response, MAX_MEDIA_BYTES, signal);
  const decoded = decryptAuthorizedAudio(ciphertext, clipId, rights);
  if (signal?.aborted) throw Error('Playback was cancelled.');
  const directory = await fs.mkdtemp(path.join(temporaryRoot, 'fake-it-suno-'));
  const file = path.join(directory, 'playback.m4a');
  try { await fs.writeFile(file, decoded, { mode: 0o600 }); }
  catch (error) { await fs.rm(directory, { recursive: true, force: true }); throw error; }
  return {
    file,
    clip,
    cleanup: () => fs.rm(directory, { recursive: true, force: true })
  };
}
