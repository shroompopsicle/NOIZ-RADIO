/** Read-only diagnostics. Uses the same permitted media checks as /play.
 * Never prints CDN URLs, tokens, cookies, HTML, account data or authentication headers.
 */
import { parseSunoUrl, resolveSuno } from './suno.mjs';

function bucket(url) {
  try {
    const u = new URL(url);
    if (u.hostname === 'suno.com' || u.hostname === 'www.suno.com') return 'share page';
    if (u.hostname === 'studio-api.prod.suno.com') return 'public clip metadata';
    if (/^cdn\d*\.suno\.ai$/i.test(u.hostname)) {
      return /\.(?:mp3|wav|aac|m4a)$/i.test(u.pathname) ? 'audio CDN' : 'video CDN';
    }
  } catch {}
  return 'other';
}
function classify(message, checks) {
  const statuses = checks.filter(x => x.group.includes('CDN')).map(x => x.status);
  if (statuses.includes(403)) return 'media-denied';
  if (statuses.includes(404) || statuses.includes(410)) return 'media-missing';
  if (statuses.includes(429)) return 'rate-limited';
  if (checks.some(x => x.group === 'share page' && x.status >= 400)) return 'page-unavailable';
  if (/did not expose an accessible/.test(message)) return 'media-not-advertised';
  return 'lookup-error';
}
export function adviceFor(result) {
  if (result.ok && result.mediaKind === 'mango') return 'Suno supplied encrypted audio metadata for this Link Only song. /play requests anonymous playback rights, decrypts the approved stream and starts FFmpeg. This lookup alone does not verify the rights request.';
  if (result.ok) return 'A publicly accessible media candidate was found. This check does not guarantee FFmpeg can play the full stream.';
  if (result.reason === 'media-denied') return 'The share page may be visible, but the CDN returned HTTP 403. Do not assume that link sharing grants direct media access. For your own track, attach an authorized recording with /register or /play audio:.';
  if (result.reason === 'media-missing') return 'The advertised media file was not found. Check the share link; the creator can register an authorized recording.';
  if (result.reason === 'rate-limited') return 'The media service rate-limited requests. Avoid rapid retries; try again later.';
  if (result.reason === 'media-not-advertised') return 'No usable publicly advertised media source was found. For your own track, use /register to associate a permitted recording with the link.';
  if (result.reason === 'page-unavailable') return 'The song share page itself was unavailable to the radio. Confirm the link works in a logged-out browser.';
  return 'The radio could not complete the lookup. Check Render logs if this persists.';
}
export async function diagnoseSuno(raw, { fetchFn = fetch } = {}) {
  const url = parseSunoUrl(raw);
  const checks = [];
  const observedFetch = async (target, opts = {}) => {
    const group = bucket(target);
    try {
      const response = await fetchFn(target, opts);
      checks.push({group, method:opts.method || 'GET', status:response.status});
      return response;
    } catch (error) {
      checks.push({group, method:opts.method || 'GET', status:0});
      throw error;
    }
  };
  try {
    const song = await resolveSuno(url, { fetchFn: observedFetch });
    return { url, ok:true, reason:song.playback === 'mango'?'encrypted-suno-audio':'media-available', title:song.title, mediaKind:song.playback === 'mango'?'mango':/\.(?:mp3|wav|m4a|aac)(?:\?|$)/i.test(song.mediaUrl)?'audio':'video', checks, advice:adviceFor({ok:true,mediaKind:song.playback === 'mango'?'mango':'public'}) };
  } catch (error) {
    const reason = classify(String(error.message), checks);
    const result = {url, ok:false, reason, checks};
    return {...result, advice: adviceFor(result)};
  }
}
export function formatSunoDiagnostic(result, isRegistered = false) {
  const rows = [];
  rows.push(`**Suno check:** ${result.ok ? (result.mediaKind === 'mango' ? '✅ Encrypted Suno audio found' : '✅ Public media detected') : '⚠️ Not directly playable'}`);
  if (isRegistered) rows.push('**Registered audio:** ✅ An authorized local recording is saved, so /play should use that instead.');
  rows.push(`**Reason:** ${result.reason}`);
  const groups = ['share page','public clip metadata','video CDN','audio CDN'];
  for (const group of groups) {
    const items = result.checks.filter(x => x.group === group);
    if (!items.length) continue;
    const detail = items.map(x => `${x.method} ${x.status || 'network error'}`).join(', ');
    rows.push(`**${group}:** ${detail.slice(0, 240)}`);
  }
  rows.push(`**Next step:** ${result.advice}`);
  rows.push('_This checks media metadata, not complete playback. It never signs into Suno._');
  return rows.join('\n').slice(0,1850);
}
