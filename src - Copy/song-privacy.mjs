/** Hide public song/share links for tracks added through the Private player button.
 * Song-level privacy persists across requests, rankings, Auto DJ replay and restarts.
 * This is link hiding, not access control for anyone already holding a Suno URL.
 */
export function isPrivateSong(station, track) {
  if (!track) return false;
  const url = typeof track === 'string' ? track : track.url;
  return Boolean((typeof track === 'object' && track.private === true) ||
    (url && (station?.privateSongUrls?.has?.(url) || station?.library?.tracks?.[url]?.private === true || station?.likedTracks?.[url]?.private === true)));
}
/** Snapshot metadata for dashboards: preserve titles/artwork, suppress the song URL. */
export function displayTrack(station, track) {
  if (!track) return null;
  const privateSong = isPrivateSong(station,track);
  return {...track, private:privateSong, ...(privateSong?{url:null,videoUrl:null,coverAnimationUrl:null,mediaUrl:null,streamUrl:null}: {})};
}
export function publicSongUrl(station, track) {
  return isPrivateSong(station,track) ? null : track?.url || null;
}

/** Prevent a malicious title containing Markdown or a naked URL from becoming a link,
 * without adding visible backslashes before normal song-name brackets.
 */
export function nonClickableText(value){
  return String(value??'').replace(/https?:\/\/[^\s<>)]*/gi,'[link hidden]').replace(/\]\(/g,']\u200b(');
}
