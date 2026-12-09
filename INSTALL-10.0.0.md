# NOIZ MACHINE 10.0.0 — BROADCAST NETWORK
## Installation, configuration and host operations

**Upgrade path:** supplied 9.0.0 Fight Club base, previous 9.1.0 Live Studio upgrade, and the supplied Media Studio hotfix have been merged. The full archive is suitable for replacing the source tree; the upgrade archive contains all files changed or added relative to the supplied 9.0.0 base and can also be overlaid on the corresponding 9.1.0 build. The ZIPs contain source files at the repository root, not a nested project directory. Install only one archive.

## 1. Before installing

- Make a backup of the currently deployed commit and the Render persistent disk (or export existing state securely). The disk contains the queue/library, likes, private flags, registrations, Fight Club configuration, results, and custom assets. Never wipe it during a source upgrade.
- Keep your existing Discord application/token, guild ID, environment variables, repository, Render service and branch. Do not run two bot instances with the same token.
- Do not upload `.env`, bot tokens, API keys, passwords, disk data, `node_modules`, or the optional aligner's secret to GitHub.
- For the easiest rollback, note your current commit ID before making changes. If needed, revert the release commit in GitHub Desktop and redeploy the reverted branch; do not delete the persistent disk.

## 2. Install with GitHub Desktop (recommended, no 100-file browser limit)

GitHub's web uploader accepts up to 100 files per upload. GitHub Desktop uses Git and avoids that limit. Source: https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository

1. Download GitHub Desktop from https://desktop.github.com/ and sign in with your existing GitHub account.
2. Select **File → Clone repository**. In the URL tab paste `https://github.com/shroompopsicle/fake-it-radio` (or the actual repository already linked to your Render service). Select a local folder and click **Clone**. If already cloned, select that repository and **Fetch origin / Pull origin** first. Do not create a second repository.
3. Check the current branch; use the branch Render deploys. Save a backup branch or note its current commit.
4. Extract your chosen 10.0.0 ZIP into a temporary folder using Windows **Extract All**. Do not upload the ZIP itself.
5. Copy the contents of the extracted folder into the cloned repository folder. In GitHub Desktop, **Repository → Show in Explorer** opens the correct destination. Replace matching files. Never delete the hidden `.git` directory; preserve local ignored data and any independent custom files. If you have local code modifications, review the diffs before replacing them.
6. In GitHub Desktop select **Changes**. Verify `package.json` now says `10.0.0`; `src/fight-club.mjs`, `src/broadcast-network.mjs`, `live-studio/` and `lyric-aligner/` should be at the root-level locations. Check that no secrets or data files are being committed.
7. Enter summary: `Upgrade NOIZ MACHINE to 10.0.0 Broadcast Network`. Click **Commit to main** (or your actual branch), then **Push origin**. If branch protection requires a pull request, open and merge it through your normal workflow.
8. In Render, confirm the correct repository and branch and check the new deploy. If auto-deploy is disabled, use **Manual Deploy → Deploy latest commit**. The health endpoint is `/healthz`.

Official GitHub Desktop guide: https://docs.github.com/en/desktop/adding-and-cloning-repositories/cloning-and-forking-repositories-from-github-desktop

### Browser-only alternative

If the repository is already the supplied 9.0.0 or matching 9.1.0 version, use the smaller upgrade ZIP. Extract it first, then upload folders/files while preserving relative paths. The upgrade contains fewer than 100 files, but Windows browser folder selection can flatten paths: do not put `src/*.mjs` in the repository root. GitHub Desktop is more reliable. Avoid making partial deployments: temporarily disable Render auto-deploy if using multiple browser commits, then deploy once all files are present.

## 3. Discord permissions

Open https://discord.com/developers/applications → your existing NOIZ application → Bot → Privileged Gateway Intents. Enable **Message Content Intent**, save, then enable `LIVE_CHAT_REQUESTS` in Render. Leave other existing intent settings unchanged. If Discord rejects the connection with error 4014, turn off `LIVE_CHAT_REQUESTS` until the intent is available/approved.

Create an optional trusted Discord role `NOIZ LIVE HOST`. Copy its role ID (enable Discord Developer Mode first). Configure it in `LIVE_HOST_ROLE_IDS`. The server owner, administrators and existing authorized radio staff also qualify. Do not give broad administrative permissions just to host a show. Only trusted hosts should have this role because they can alter the radio queue and shared broadcast assets.

Bot in the radio VC: View Channel, Connect, Speak, Send Messages, Read Message History, Embed Links (and existing permissions). Hosts: View Channel, Connect, Speak, Video/Stream, Send Messages, Read Message History, Use Application Commands. Members: View Channel, Connect, Send Messages and Use Application Commands as appropriate. Chat submission detection uses the **embedded text chat of that specific voice channel**, not a different text channel.

## 4. Render environment

Use the existing Docker Web Service (not a background worker). Keep all existing variables. Verify or add:

```dotenv
STUDIO_ENABLED=true
LIVE_STUDIO_ENABLED=true
LIVE_CHAT_REQUESTS=true
STUDIO_ADMIN_PASSWORD=YOUR_PRIVATE_PASSWORD_AT_LEAST_16_CHARACTERS
LIVE_HOST_ROLE_IDS=YOUR_DISCORD_ROLE_ID
LIVE_STUDIO_URL=https://YOUR-SERVICE.onrender.com
```

Do not use the sample values literally; `LIVE_HOST_ROLE_IDS` is optional and can contain comma-separated IDs. Set the admin password privately in Render, not GitHub. Existing host code authentication is separate from the Studio admin password. `LIVE_CHAT_REQUESTS=false` disables chat intake and the chat vibe/dedication commands, not the web broadcast itself. Legacy `LIVE_VIEW_ENABLED`, `BROADCAST_ENABLED` and `ACTIVITY_ENABLED` can remain as currently configured; they are not required for the new authenticated pages. Old public endpoints should be disabled unless you deliberately use them. Set `DATA_DIR=/data` if this is the mount path of your existing persistent disk. A disk is required to retain uploaded media, presets and lyrics across Render deploys. Do not create a new empty disk when upgrading.

The Dockerfile still uses the base player's Node 24 image and pinned yt-dlp install. Preserve your known working Render build configuration; the inherited external yt-dlp source/dependencies need network access at build time. The optional Python alignment service is not built into the radio container.

After deployment, look for `FAKE IT RADIO 10.0.0 online`, successful guild command registration, Studio startup, and a healthy `/healthz`. Test ordinary `/play`, queue controls, sound, private links, Auto DJ and Fight Club before hosting.

## 5. Start a broadcast

1. Join the same radio VC as NOIZ MACHINE and start a track. Run `/livehost start` (optional `title`). The bot returns a private single-use code, valid for five minutes.
2. Visit `https://YOUR-SERVICE.onrender.com/host/` and enter the code. If you need a replacement, run `/livehost start` again. The old session token is invalidated.
3. Click **Open broadcast window** to open `/live-studio/` in a separate browser window. Keep the control room private. Both pages share the same browser session cookie; do not use a separate incognito profile for the broadcast.
4. In Discord click **Share Your Screen / Go Live**, select just the broadcast window. Disable shared application audio; the bot already supplies the music. Fullscreen is optional. The host starts/stops Go Live manually.
5. Select a scene, visualizer and request mode. End via `/livehost stop` or **End show**, then stop Go Live separately. Radio continues. Host disconnect, permission revocation, expiry (8 hours), or a change of voice channel ends the host session; a new show can be started after regular radio resumes.

URLs: `/host/` control room; `/live-studio/` audience visuals; `/` existing administrator Studio; `/healthz` health. Do not publicly share the host code or control room. The broadcast is streamed by the host, not a public authenticated URL for every audience member.

## 6. Production controls

Nine scenes: Main Stage, Lyrics, Immersion, Host, Intermission, Starting Soon, End Credits, Artist Spotlight, Music Video. End Credits lists creators whose non-private tracks played. Music Video shows available explicitly exposed Suno CDN MP4 artwork; if no suitable video exists it falls back to song artwork. Video elements are muted. The host may add artist spotlight text; creator biographies/portraits are not automatically collected. Starting Soon supports a configurable countdown.

Six visualizers: legacy amplitude bars, waveform, pulse ring, true 64-band frequency spectrum, perspective particles, perspective tunnel. Particles/tunnel are Canvas-rendered 3D-style perspective effects, not a full WebGL scene editor. The browser animates locally from FFT samples; actual synchronization is affected by PCM prebuffer and Discord streaming delay. NOIZ, Ice, Ultraviolet and Crimson palettes plus intensity control. Default supplied branding uses neon cyan, magenta, purple, black and the actual NOIZ logo, heart and background. The base Discord player theme remains unchanged unless selected by the owner.

Host controls: pause, resume, skip, Auto DJ and talk-over (temporary music gain capped at 18%, automatically restored on end/lockout). The host speaks through Discord, not the browser. A station cue can be queued using a non-private authorized Suno library link of 2–45 seconds; this follows normal queue order and host quota. For uploaded audio use the existing authorized player registration workflow, or Fight Club audio media slots for tournament cues. The Live Studio asset panel does not directly inject uploaded arbitrary audio into the voice stream.

Branding Studio: choose logo, background, host portrait, transition, intro or outro; upload an authorized image/GIF/WebP or supported muted MP4/WebM (8 MiB maximum each; logo/host image only). Preview and reset. Files persist under the existing DATA_DIR. Browser codec support varies; no automatic video transcoding. Presets save show title, scene, visualizer, palette, intensity, announcement and spotlight text, up to 30 named presets. Media slots are shared station defaults, not per-preset copies. Only trusted hosts should modify them.

## 7. Audience requests and reactions

Members connected to the same VC paste a single Suno song/share URL, e.g. `https://suno.com/s/EXAMPLE`, into its embedded text chat. Moderated mode sends it to the host inbox; Automatic queues immediately; Closed refuses new requests. Approve/Decline keeps original requester attribution, the existing two-song queue cap, and queue priority rules. Pending approvals count against chat intake quota; approvals recheck the actual queue. The player still accepts normal Discord controls. A five-second chat cooldown applies. Do not paste private links into chat; use the normal Private control. Requests are temporarily suspended during Fight Club.

Examples:

```
!vibe fire
!vibe guitar
!vibe dance
!vibe wow
!vibe heart
!dedicate https://suno.com/s/EXAMPLE To all the NOIZ listeners!
```

Vibes are integrated with the existing player Vibe system and appear as tallies/animated reactions in the broadcast. Vibes toggle as in the regular player. Dedications require moderated request mode; the host previews the text and must approve. Accepted requests update the broadcast ticker. The host dashboard shows the top ten tracks by new existing-player likes during the show (ties by play count), credits and up to ten recent archived shows; export JSON via the host dashboard. Storage retains up to fifty completed shows and up to 500 track entries per show; show history is saved on normal end/disconnect/expiry and may not include an interrupted show if the process crashes before it ends. Private songs are omitted from lyrics, videos, dedications and show history. Pending requests and current show settings are in-memory and reset on restart; approved tracks use existing station persistence.

## 8. Lyric Sync Engine

Use only lyrics/audio you have permission to display/process. Three ways to create or correct timing:

- **Fetch Suno lyrics**: the bot uses the existing public Suno metadata domain and resolves exposed plain or supported timed metadata. If timed metadata is not exposed, it estimates line timing from duration. Estimated lyrics are clearly labelled APPROXIMATE. Suno's API is not a guaranteed stable public lyric API, and some links have no accessible lyrics.
- **Estimate timing**: paste plain authorized lyrics, check the rights box, then click Estimate timing. Bracketed performance directions are removed; timing is only approximate.
- **Manual LRC / tap timing**: paste LRC such as `[00:12.50]First line`, or paste plain lines, start tap timing, press Mark next line as each line starts, save tapped LRC. Blank timestamped lines create instrumental gaps. The lyrics sync offset can be set from -20 to +20 seconds; positive values advance the display. Offset resets at a track change. Cached lyrics are per canonical stored song URL, and replay restores them. Clear cache removes timing for the current track. The cache retains up to 500 entries, requiring persistent disk for restart survival.
- **Align via provider**: paste authorized plain lyrics and click the button. If a provider is configured, it returns line/word timestamps. Word highlighting appears only when word timings are supplied; otherwise line highlighting is used. See section 9.

For a show consisting entirely of creator-authorized songs, check the show-wide rights box and enable **Automatic lyrics**. Each newly playing non-private Suno song gets a one-time retrieval attempt if not cached; exposed timing is preferred, then the configured aligner, then estimate if duration is known. Disable automatic fetching before accepting songs whose lyric rights are not cleared. Previously cached authorized lyrics are available automatically. The service never makes a private player's lyrics or direct media links available to the audience. Instrumentals/unavailable lyrics remain visualizer-only. If live alignment finishes after the track changes, the result is discarded to prevent incorrect lyrics. No guaranteed word-level synchronization across all songs/languages.

## 9. Optional self-hosted AI alignment service

The basic bot and all non-AI features run on the existing Render service. AI alignment is CPU/RAM intensive and optional. The included `lyric-aligner/` contains a separate Python service using faster-whisper and lyric/transcript matching. It only processes explicitly public, unencrypted Suno CDN audio and creator-authorized supplied lyrics. It refuses low matching confidence, unavailable audio and songs longer than ten minutes. Do not use it for private audio. No model weights are bundled; first use downloads a Whisper model from its model host. This companion's matching/validation algorithms were tested locally; the speech model and live Suno API were not exercised in this environment. Singing, vocal layering, multilingual songs and music background can reduce accuracy. A separate service with adequate RAM/CPU (or a compatible external provider) is required for real AI alignment.

To deploy the included companion: create a separate Docker Web Service (root directory `lyric-aligner`, Dockerfile `Dockerfile`), not a second Discord bot. Use a strong random private `ALIGN_TOKEN` of at least 32 characters; optional `WHISPER_MODEL=small`, `WHISPER_THREADS=2`. HTTPS must be supplied by the host. The companion listens on the provided `PORT` and exposes `/healthz` and `POST /align`. Choose compute with enough RAM and time for model loading and speech recognition; cold starts may exceed the radio timeout. In your main radio Render service add:

```dotenv
LIVE_LYRIC_ALIGN_URL=https://YOUR-ALIGNER-SERVICE.onrender.com/align
LIVE_LYRIC_ALIGN_TOKEN=THE_SAME_PRIVATE_ALIGN_TOKEN
LIVE_LYRIC_ALIGN_TIMEOUT_MS=90000
```

The endpoint is a server-side setting, not a host input. A compatible third-party endpoint must accept POST JSON `{song,lyrics,duration}` with optional Bearer authentication and return `{lines:[{at:12.5,text:"line",words:[{at:12.5,text:"word"}]}]}`. Times are absolute seconds from the start of the track. The main server sends only the public song link and authorized lyrics. Never include any private token in source control or share the alignment endpoint publicly without auth. If it fails, manual LRC and estimate still work; auto mode falls back to estimated timing. Keep the optional provider disabled until you have tested it with one of your own published songs.

## 10. Fight Club Media Studio hotfix and smoke test

The supplied hotfix `src/fight-club.mjs` has been merged verbatim. Its distinct `mediaScope` and `mediaKind` component custom IDs address the reported `COMPONENT_CUSTOM_ID_DUPLICATED` error. The new regression test checks all four combinations (global/battle, visual/audio). Open `/fightclub host` → **Media studio** → Server defaults → Graphics / Music / cues → slot. For **This battle**, first create a tournament and close registrations. Test a small image upload/preview/reset and one audio cue; do not test with private participant submissions during a public show. The existing competition engine and anonymity remain intact. Live Studio locks its regular controls and suppresses its regular radio visuals while Fight Club is active; it does not stream the anonymous battle itself as a new TV production.

## 11. First live acceptance checklist

- `/play` a published track and a previously working link-only track; check audio/queue, private URL hiding, Auto DJ and limits.
- `/livehost start`, login, open broadcast, play a song; verify pause/resume, track change, actual audio alignment and visualizer. Confirm only one music audio feed.
- Try a second listener's request, approve/reject, two-slot limit and a moderated dedication. Check vibe animations and existing likes.
- Verify all nine scenes, six visualizers, countdown, host portrait/logo upload, reset, preset reload, tap LRC, and clear cache. Try one Suno metadata fetch on your own authorized track and optional alignment only after provider setup.
- End the show; start a new one and check history/preset/cache retention. Re-deploy and check persistent media and history again.
- Open Fight Club Media Studio and switch both tabs. Confirm the duplicate component error is gone. Start an arena session and verify normal radio requests/live metadata are locked.
- If issues arise, retain Render logs (redact tokens/URLs), note the exact command/browser action and revert release if needed. Never clear DATA_DIR just to fix a code problem.

## 12. Verification status

Local JavaScript syntax check and 250 automated Node tests passed (including 239 retained tests). Three Python alignment algorithm tests passed. Browser DOM smoke tests used the actual packaged HTML/CSS/JS with simulated API data, not a real Discord stream. Full browser navigation was blocked by the test environment. Docker build, actual Render/Discord deployment, live Suno lyric availability, AI model downloading/inference and real audio/stream latency remain to be verified. Version 10 is a source release, not a claim of successful production deployment.
