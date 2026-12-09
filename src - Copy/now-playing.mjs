/** FAKE IT RADIO 8.7 — one read-only Discord announcement per actual track start. */
import { FLAG_COMPONENTS_V2, clock, publicThumbnail, safeText } from './view.mjs';
import { THEMES } from './themes.mjs';
import { nonClickableText } from './song-privacy.mjs';
import { songFingerprint } from './song-likes.mjs';

export const VIEW_PLAYER_BUTTON_ID = 'v87:viewPlayer';
export const NOW_PLAYING_LIKE_PREFIX = 'v895:nowLike:';
export const nowPlayingLikeButtonId = track => `${NOW_PLAYING_LIKE_PREFIX}${songFingerprint(track?.url)}`;

const safeSongLink = raw => {
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:' && ['suno.com', 'www.suno.com'].includes(url.hostname)) return url.href;
  } catch { /* A title without a link is fine. */ }
  return null;
};

/** A fresh, independent notification, not a copy of the interactive player. */
export function nowPlayingMessage(track, theme = 'crimson', artwork=null) {
  if (!track) throw new Error('A song is required for the Now Playing announcement.');
  const plain = safeText(track.title || 'Untitled song', 95);
  const name = track.private === true ? nonClickableText(plain) : plain.replace(/([\[\]\\])/g,'\\$1');
  const link = track.private === true ? null : safeSongLink(track.url);
  const title = link ? `[${name}](${link})` : name;
  const artist = safeText(track.artist || 'Unknown creator', 65);
  const provider = track.provider === 'youtube' ? 'YOUTUBE' : 'SUNO';
  const requestedBy = track.auto ? 'AUTO DJ' : /^\d{15,25}$/.test(String(track.requestedBy || ''))
    ? `<@${track.requestedBy}>` : 'Community';
  const length = Number.isFinite(track.duration) && track.duration > 0 ? ` · ${clock(track.duration)}` : '';
  const details = `**${title}**\n${artist} · ${provider}${length}\nRequested by ${requestedBy}`;
  const cover = artwork?`attachment://${artwork.name}`:publicThumbnail(track.coverUrl);
  const body = [
    { type: 10, content: '### 🎵 NOW PLAYING' },
    { type: 14, divider: true, spacing: 1 },
    cover ? { type: 9, components: [{ type: 10, content: details }], accessory: { type: 11, media: { url: cover } } }
      : { type: 10, content: details },
    { type: 1, components: [
      { type: 2, style: 1, custom_id: VIEW_PLAYER_BUTTON_ID, label: 'View Player' },
      // Discord public messages cannot show user-specific button states. This
      // stays outlined for everyone; the clicked user gets a private filled-heart
      // confirmation, including on later plays of this same track.
      { type: 2, style: 2, custom_id: nowPlayingLikeButtonId(track), label: 'Like', emoji: { name: '🤍' } },
    ] }
  ];
  const accent = THEMES[theme] || THEMES.crimson;
  return {
    ...(artwork?{files:[{attachment:artwork.buffer,name:artwork.name}]}:{}),
    flags: FLAG_COMPONENTS_V2,
    components: [{ type: 17, accent_color: parseInt(accent.hot.slice(1), 16), components: body }],
    allowedMentions: { parse: [] }
  };
}

/**
 * Serializes Discord announcements in the order tracks start. A seek to another
 * point in the very same track object is not a new song. A fresh loop/replay is.
 */
export class NowPlayingNotifier {
  constructor(send, onError = () => {}) {
    this.send = send;
    this.onError = onError;
    this.lastTrack = null;
    this.pending = Promise.resolve();
  }
  announce(track) {
    if (!track || track === this.lastTrack) return this.pending;
    this.lastTrack = track;
    this.pending = this.pending.then(() => this.send(track)).catch(error => { this.onError(error); });
    return this.pending;
  }
}
