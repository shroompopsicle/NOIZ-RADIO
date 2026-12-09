# NOIZ MACHINE 10.0.1 — artwork & playback reliability

## Upgrade your existing 10.0.0 GitHub / Render installation

1. Back up the existing GitHub branch (or download its ZIP). If possible, back up the Render persistent disk `/data` before deployment. Do not delete the disk, reset the station, or change the service type.
2. Extract `NOIZ_MACHINE_10.0.1_PATCH.zip` locally. Copy its files into the root of the existing bot repository, keeping the `src/` and `test/` folders in their original positions. Overwrite matching files. The patch is intended for the exact 10.0.0 source archive supplied; if the repository has other changes, review the diff first.
3. Commit the changes to the same branch Render deploys. GitHub's browser uploader can handle this patch in one batch (fewer than 100 files). Do not upload the ZIP itself. Keep all other repository files and assets.
4. In Render, open the existing service > Environment. Set `PANEL_INLINE_VIDEO=false` (optional; false is already the default). Keep all existing environment variables and credentials, including `DISCORD_TOKEN`, `GUILD_ID`, and `DATA_DIR`. Do not replace actual environment values with `.env.example`.
5. Deploy the latest commit (automatically if enabled, otherwise Manual Deploy > Deploy latest commit). Confirm logs show `FAKE IT RADIO 10.0.1 online` and normal voice connection. No new service, database, dependency, or paid hosting is needed for this patch.
6. In Discord, Settings > Appearance: select Small thumbnail or Large artwork, and ensure queue thumbnails are enabled if desired. Play a published song, a Link Only song that already works, and an older library song. Verify the Now Playing announcement, main player and queue thumbnails. Let at least two songs advance naturally, and try skip, player move and opening/closing the settings drawer. Confirm cover art changes with the correct song. Artwork attachment permissions (`Attach Files`) are needed for the bot in the player channel; keep Send Messages and Embed Links too.
7. Run `/audiohealth` as an administrator before and after the upgrade under similar load. Compare source startup, PCM wait, event-loop p99 and missed frames, and Render CPU/memory. Test first with normal playback, then with Live Studio if used. If stutter remains, temporarily use the Flat EQ preset, 96 kbps (or channel cap), 750 ms reserve, prefetch on, leveling off and crossfade 0. Change one setting at a time. These are troubleshooting settings, not forced migration defaults.

## What changed

- `artwork.mjs` checks independent API/HTML artwork candidates rather than choosing a single unvalidated string. Known Suno CDN image conventions are tried as a fallback for known clip IDs and only attached when fetched bytes have a supported image signature. Allowed HTTPS hosts only, no redirects, per-request timeout 3.5 s, overall lookup budget 8.5 s, 2 MiB per image, 12 MiB/64 entries successful artwork cache (30 minute TTL). Failed candidates are not permanently cached. Cache is in memory and resets on service restart.
- The library retains old artwork on empty metadata updates. Fresh clip metadata from the existing authorized playback path supplies additional image candidates without a separate animation request. The track-start artwork job is independent of audio and canceled when playback changes. Main player and announcement use a Discord-native attachment when available, remote artwork otherwise. Existing attachment IDs are retained on normal edits; stale track jobs are ignored. Announcements may wait for artwork recovery (up to 8.5 seconds for the lookup itself), without delaying audio.
- Full original inline MP4 uploads are opt-in via `PANEL_INLINE_VIDEO=true`. The Watch Animation link remains available when metadata explicitly supplies a supported video and the song is not private. This preserves the video feature while making the default lightweight. Existing thumbnail/large/off settings remain supported. Queue thumbnails still use remote URLs and may fail when Suno's CDN or Discord image proxy is unavailable.
- Explicit public audio sources are preferred over full video. Removed redundant animation metadata fetch and repeated resolution for newly resolved public tracks. The authorized audio rights workflow itself is unchanged, including fresh rights requests and temporary audio cleanup.
- Prefetch ownership transfers correctly to active playback, including in-flight downloads. Pending jobs are canceled when queue head changes, and late songs cannot mutate a replaced queue item. Crossfade checks next-song identity before consuming it. Prefetch cleanup is guarded on skip/disconnect.
- Avoid unused FFT spectrum calculation when no Live Studio show exists. Public web views no longer compute full administrative library and playlist snapshots for every listener; SSE ticks skip backpressured connections. Periodic Discord edits skip paused/hidden progress; ordinary edit failures no longer replace the entire panel except for a missing message. All other modes remain present.

## Logs / troubleshooting

- `[ARTWORK] Verified cover ready`: image bytes verified and available for Discord upload.
- `[ARTWORK] No verified cover`: all tried candidates failed or timed out; remote metadata remains as fallback. Check whether the song has visible artwork at Suno and supply examples of links you have permission to share.
- `[PANEL MEDIA] Discord attachment rejected`: check attachment permissions and upload limits. The bot falls back to the remote URL.
- `[AUDIO START]`: records source preparation and PCM buffer latency. `/audiohealth` also reports missed frames and event-loop latency.
- A patch cannot restore art removed by Suno, force Discord's external proxy to load art, or recover from a service outage. No account tokens, private playback keys or cookies are added.

## Verification and limitations

Local Node 22.16.0: `npm run check` passed; `npm test` passed 33/33 (18 inherited, 15 added). Tests use mocked HTTP responses and Discord payloads; they are not a live Suno/Discord connection. No Render service logs, production data, account credentials or live voice connection were provided. Native Opus/Discord runtime dependencies and Docker build were not installed/tested here; production Docker continues to use the existing Node 24 image and dependency pins. No live latency or CPU improvement is claimed until measured. Original state schema and persistent disk paths are unchanged. Review deployment logs and rollback if necessary.

## Rollback

Revert the upgrade commit in GitHub and redeploy the prior working commit in Render. Keep the existing `/data` disk. If another commit has changed the state format, review compatibility before reverting. Do not uninstall the bot or clear its library. `PANEL_INLINE_VIDEO=true` alone restores opt-in native video uploads without rolling back the artwork fixes.
