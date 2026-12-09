import { parseSunoUrl, resolveSuno } from './suno.mjs';
import { parseYouTubeUrl, resolveYouTube } from './youtube.mjs';
export function parseTrackUrl(raw) {
  try { return { url: parseSunoUrl(raw), provider: 'suno' }; } catch (sunoError) {
    try { return { url: parseYouTubeUrl(raw), provider: 'youtube' }; } catch { throw Error('Please submit a Suno song link or a single YouTube video URL.'); }
  }
}
/** Public song requests accept Suno only; experimental YouTube diagnostics remain separate. */
export function parseSunoRequestUrl(raw) {
  try { return parseSunoUrl(raw); }
  catch { throw Error('Only Suno song links are supported. Paste a valid Suno song or share URL.'); }
}

export async function resolveTrack(raw, opts = {}) {
  const { url, provider } = parseTrackUrl(raw);
  return provider === 'youtube' ? resolveYouTube(url, opts.youtube || {}) : { ...(await resolveSuno(url, opts.suno || {})), provider: 'suno' };
}

/** Only Suno songs can be registered as creator-supplied audio. A YouTube link
 * must never pass through RegisteredTracks.get(), which validates Suno hosts. */
export function lookupRegisteredSong(registered, raw) {
  const parsed = parseTrackUrl(raw);
  return parsed.provider === 'suno' ? registered.get(parsed.url) : null;
}
