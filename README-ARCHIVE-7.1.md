# FAKE IT RADIO 7.1 — Industrial Crimson Premium Player + Studio

Everything in 5.2 plus secure browser dashboard, live PCM waveform, clickable seeking timeline, volume, drag-reorder queue, real-time updates, creators, playlists, statistics, theme and audio controls.

# FAKE IT RADIO — full-release deployment guide

These are **complete replacement-source packages**, not patches. The source is based on the provided, working Version 4 codebase. The user's existing Discord bot token, guild ID, and data are NOT embedded in these ZIPs.

## Safest upgrade from V4

1. In Render, note the service's environment variables and persistent data mount (if configured). Do NOT paste secrets into public chat or GitHub.
2. Download this FULL ZIP and extract it on Windows; open the extracted folder. Do not upload the ZIP itself.
3. On GitHub, open your existing `fake-it-radio` repository. Create a backup branch or download an archive of the existing repository before replacing anything.
4. For the easiest **whole-folder replacement**, use the GitHub Desktop application: clone your repo, copy the **contents** of this extracted ZIP into the clone (overwriting matching paths), review the changes, Commit to main, then Push origin. This preserves the `src/` and other directories correctly.
5. Alternatively, in GitHub's web editor you must replace files within their correct paths one directory at a time (top-level files in the root, `.mjs` source in `src/`, and for V6 the `studio/` folder). GitHub's browser upload is **not** a reliable one-click ZIP replacement.
6. In Render, watch the deployment logs. If Auto-Deploy is disabled, manually deploy the latest commit. **Never run two bot services simultaneously with the same Discord token.**
7. After deployment, join voice and use `/play link:` with a song you have permission to play, then test the new commands. Check `/failures` for errors.

### Existing data and tokens

- `DISCORD_TOKEN` and `GUILD_ID` stay in Render Environment, **never in GitHub**. There is no need to rotate them just because you update code.
- Data is stored in `DATA_DIR` (default `/data`). The JSON persistence file is `station-<guild-id>.json`, and registered audio is stored under this data directory. Upgrading does not intentionally delete it.
- **Important:** On Render, the ordinary filesystem may be ephemeral across redeploys. A persistent disk or other durable storage is necessary to guarantee that favourites, library, playlists and registered audio survive redeployments. A persistent disk may require a paid plan.
- Back up your actual persisted data directory separately before a major version change if you need those records retained. Never commit `data/` or `.env`.

### Version compatibility

The newest version is **cumulative**. You can upgrade directly from Version 4 or 6.x to Version 7.1; you do not need to deploy 5.0, 5.1, 5.2 or 6.x in sequence. The four ZIPs are milestones so you can choose your preferred release. Do not combine source files from different versions.

### Test scope

Source syntax and automated suites have been run, including a synthetic-media FFmpeg crossfade test. Live Suno access, actual Discord voice playback and deployment on YOUR Render service have not been exercised here. Provider playback could change and should be verified with your own permitted song.

## This release: 7.1 — Three requests per listener

Each Discord listener may have **up to 3 upcoming songs** in the queue. Pending URL lookups reserve a slot immediately. Currently playing music is excluded, so a slot becomes free when a request begins playback; removing a queued request (or a failed link) also frees a slot. The same rule applies to `/play`, the public Add modal and `/lists play`. The password-protected Studio dashboard currently submits requests under one shared administrator identity, so its requests share a three-track budget until per-listener login is implemented.

When the limit is reached, requesters get a private error: “You may only have up to 3 songs in the queue at any given time. Wait until one of your songs starts playing or remove one before adding another.”

See `RELEASE-NOTES-7.1.md` and `INSTALL-7.1.txt`.

## Previous release: 7.0

Industrial Crimson Minimal-by-default public player; two rows of controls, larger native artwork in Expanded mode, fine progress, private secondary controls, and a Components V2 artwork queue manager. **All existing Version 6.2.1 radio, Suno and Studio capabilities remain.** See `RELEASE-NOTES-7.0.md` and `INSTALL-7.0.txt`. Open `PREVIEW-PLAYER.html` locally for a static illustration of the intended hierarchy.

## Studio setup (V6+ only)

The dashboard is **served by this same Node.js bot** when `STUDIO_ENABLED=true`. It needs a publicly reachable **HTTPS Render Web Service**, not just a Render **Background Worker**. A background worker has no public inbound web endpoint. This code does NOT include a separate deployable Cloudflare Pages frontend; the browser UI and API are deliberately same-origin for session security.

1. Deploy a Render **Web Service** from this repo, using the Dockerfile. Set an HTTPS Render URL and make sure the service provides a public `https://...onrender.com` address.
2. In Render → Environment, provide `DISCORD_TOKEN`, `GUILD_ID`, `STUDIO_ENABLED=true`, and a unique **strong** `STUDIO_ADMIN_PASSWORD` of at least 16 characters. Add `DATA_DIR=/data` and a durable mounted disk if your plan provides it.
3. Do NOT keep the old background worker and the new Web Service logged into Discord simultaneously using the same Discord token; turn off the old service during the switch, and plan for data migration separately.
4. Deploy and open `https://YOUR-RENDER-WEB-SERVICE.onrender.com/`. Sign in using **only** your Studio password (NOT your Discord token). The `/healthz` endpoint can be checked without login.
5. First join a Discord voice channel and `/play` one song; Studio controls that same existing station. Use the live waveform, transport, queue, song search, creator discovery and settings from the browser.
6. The Discord queue and dashboard controls are administrator-level from the dashboard. Only share the Studio password with people you fully trust. Rotate it if disclosed; restart the service to revoke existing browser sessions.
7. Free Render Web Services may spin down on inactivity; persistent disks/always-on behaviour can carry costs. A sleeping bot cannot behave as 24/7 radio. Check the current Render plan before moving your working bot.

**Security:** HTTPS, HttpOnly SameSite=Strict cookie, short-lived HMAC-signed session, origin checks, rate-limited password logins and no publicly accessible control API. There is no Discord OAuth login in this build. Do not expose Studio with a weak password.

**Playback limitations:** Crossfade requires two READY songs with known durations. Seeking during an active crossfade pair is intentionally rejected; ordinary songs can seek and will prepare the source again. Some platforms and song links may refuse external playback; the bot should skip denied sources rather than bypass access restrictions.

## How to use

See `RELEASE-NOTES.md` for newly added commands and behaviour.

## Private Discord Queue Manager (6.1)

Select **♫ Queue** on the public radio panel or run `/queue`. Discord sends an **ephemeral** queue-management message visible only to you. Every page displays up to five songs with their cover-art thumbnail when Suno provides a recognised cover URL, plus a dropdown for selecting a song. The dropdown itself cannot show image thumbnails, only emoji and text. Use **Previous/Next page** to see the entire queue.

For each selected track: **Up**, **Down**, **Play Next**, **Position** (opens a number-entry Discord modal) and **Remove**. Reordering requires the Discord `Manage Server` permission or `Administrator`; removing requires being the requester or a server manager. A selected track may have moved or started playing since the menu was opened; if so, refresh the menu.

**AUTO & 24/7:** Managers can change these settings even when they are not in the radio voice channel. Other listeners must be in the same radio voice channel. Pressing either button shows a private acknowledgement with its *new* state. AUTO OFF stops queuing future AUTO songs; it does not interrupt the current song. 24/7 OFF permits an idle disconnect only if AUTO is also OFF and the queue and current song are empty. Use `/alwayson enabled:false` and `/auto enabled:false` to verify both switches independently.

For security and fairness, ordinary users cannot reorder everyone else's requests. The private manager is not an arbitrary floating Java/browser window; Discord only allows native interactions. For a full draggable manager, use the separate Studio website.

## Current limitations and deployment verification

Native Discord components have fixed button heights. The v7 public player uses exactly two rows; it cannot be styled with CSS or show images inside dropdown options. This source release was validated locally and has not been deployed to your actual Discord server, so validate commands and panels on Render. If a button replies with an error, examine Render logs for `[INTERACTION]` or `[PANEL]`.

## YouTube compatibility (6.2 test release)

The older 6.1 code had a **specific routing bug**: a YouTube link passed validation but was then passed to `RegisteredTracks.get`, a Suno-only registration lookup. This produced `Only HTTPS links on suno.com are supported.` before YouTube extraction began. Both affected call sites now guard registered lookups by provider, so YouTube requests reach the existing YouTube resolver. Suno published, Link Only and manually registered source handling are unchanged.

The Docker image now installs **yt-dlp 2026.10.26**, which requires Python 3.11+ and retains the existing Node.js challenge-support runtime. This release includes the 26 October maintenance/security update, **not a confirmed YouTube bot-challenge bypass**. Video metadata, signed media URL availability and actual FFmpeg playback are separate tests.

`YOUTUBE_ENABLED=true` is the **Docker image default for this explicitly requested compatibility test**, but Render Environment values override it. If you previously set `YOUTUBE_ENABLED=false` in Render, switch it to `true` and redeploy. To disable this optional feature, set `YOUTUBE_ENABLED=false`. There are no YouTube cookies, personal accounts or PO-token providers bundled.

After deployment, use `/ytcheck link:<youtube-url>` (server managers) to test the yt-dlp version, metadata lookup and media URL retrieval **without printing signed media URLs**. Then use `/play link:<youtube-url>` in the bot's voice channel. If music does not play, run `/failures` (server managers) and inspect the Render logs. `/ytcheck` does not verify actual audio bytes or Discord voice playback.

YouTube may still refuse access from Render with bot verification, 403 or Proof-of-Origin requirements. YouTube's policies restrict background playback and extracting audio for a Discord radio bot; this experiment does not confer permission. Prefer the official embedded browser player or appropriately licensed audio for reliable production use. See YOUTUBE-STATUS.md.
