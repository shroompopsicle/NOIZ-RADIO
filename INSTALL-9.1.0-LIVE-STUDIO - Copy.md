# NOIZ MACHINE 9.1.0 — installation and first show

This is an in-place upgrade of your 9.0.0 Fight Club package. Use the full package or the **upgrade-only ZIP** (only if your GitHub repository is already the exact 9.0.0 base). Do not deploy both. Keep your Discord bot token, existing Render service and DATA_DIR/persistent disk. No second bot or separate server is required. Do not upload ZIPs to your GitHub repository as source: extract them first.

## 1. GitHub Desktop (Windows): avoids the 100-file browser limit

1. Backup your current repo and persistent Render disk. In GitHub Desktop, download/install from https://desktop.github.com/ and sign in to your GitHub account.
2. Click **File > Clone repository** and choose your existing `shroompopsicle/fake-it-radio` repo (or the URL of the actual Render-linked repository). Select a new local folder, then Clone. If already cloned, select it and click Fetch origin / Pull origin first.
3. Check **Current branch** matches the branch Render deploys (usually `main`). For a backup, optionally create a branch from the current version, push it, then switch back to the deployment branch. Do not delete the existing repo.
4. Extract the 9.1.0 ZIP to a separate folder. Copy all extracted project files/folders into the cloned repo root (the folder containing `.git`, `package.json`, `Dockerfile` and `src`). Merge folders and replace conflicting files. Ensure hidden `.env.example` is included. Preserve `.git`, your own `.env` (if any), and any unrelated custom files. Do not copy actual secrets, local `data`, `node_modules`, or ZIPs. Do not delete your persistent Render disk.
5. In GitHub Desktop, review Changes, write a summary `Upgrade NOIZ MACHINE to 9.1.0 Live Studio`, click **Commit to [branch]**, then **Push origin**. This uses Git, not the browser upload limit. GitHub's browser uploader accepts at most 100 files at once and 25 MiB per file (https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository).
6. Go to your repository in the browser. Confirm `package.json` says 9.1.0 and folders `src`, `fight-assets`, `broadcast`, and `live-studio` are present at the root. In Render, confirm repository/branch and commit are correct. Auto-deploy may begin immediately. If needed, use Manual Deploy > Deploy latest commit.

Alternative: the upgrade-only ZIP contains fewer than 100 files. It can be uploaded over an exact v9.0.0 base using the web uploader in root and folder-specific batches, with correct paths. Desktop is safer because all paths and updates are committed together. Use the full package if your repo is not the same 9.0.0 source.

## 2. Discord setup (only once)

- Open https://discord.com/developers/applications > existing NOIZ MACHINE application > Bot > Privileged Gateway Intents > turn on **MESSAGE CONTENT INTENT** and save. Do this BEFORE setting LIVE_CHAT_REQUESTS=true. If Discord requires approval, wait for approval or leave chat requests disabled. The visual broadcast does not require the message content intent.
- In the existing NOIZ MACHINE voice channel's permissions, the bot needs View Channel, Send Messages, Read Message History, Connect, Speak, and its existing player permissions. Hosts/members need View Channel, Connect, Send Messages in the voice channel's embedded chat; hosts need Video/Stream permission to share their screen. You do not need a separate chat channel.
- Optional: create a trusted role named `NOIZ LIVE HOST`. Enable Developer Mode under Discord User Settings > Advanced, right-click role in Server Settings > Roles and Copy Role ID. Put it in `LIVE_HOST_ROLE_IDS` in Render (comma-separated for several roles). Owners, existing radio staff, Administrator, Manage Server or Manage Messages are also allowed to host. Do not assign those broader permissions solely for this feature.

## 3. Render settings

In existing Render service > Environment, keep DISCORD_TOKEN, GUILD_ID, DATA_DIR and all previous variables. Live Studio requires a public HTTPS **Web Service** (a Background Worker cannot expose the web UI). If using a worker, migrate carefully to a Web Service using the same repository and disk or a backed-up copy, and stop the old instance before starting the new one; avoid duplicate bot sessions. Render pricing and disk transfer depend on your account.

Set or retain:

```env
STUDIO_ENABLED=true
STUDIO_ADMIN_PASSWORD=<your unique strong password, at least 16 characters>
LIVE_STUDIO_ENABLED=true
LIVE_CHAT_REQUESTS=true
LIVE_HOST_ROLE_IDS=<optional role ID(s)>
LIVE_STUDIO_URL=https://YOUR-RENDER-SERVICE.onrender.com
```

`STUDIO_ADMIN_PASSWORD` is needed by the existing server; don't share it with hosts or paste angle-bracket placeholders as actual passwords. Leave `LIVE_CHAT_REQUESTS=false` if Message Content Intent is not yet enabled. Do not set PORT yourself on Render unless needed; the service uses its provided PORT, or 10000 by default. Use the existing Docker deployment, Health Check Path `/healthz`. For privacy you may leave `LIVE_VIEW_ENABLED=false`, `BROADCAST_ENABLED=false`, `ACTIVITY_ENABLED` unchanged. The new /live-studio/ works independently of the legacy public endpoints. Save/redeploy. Look for `FAKE IT RADIO 9.1.0 online`, registered guild commands, and `[STUDIO] Dashboard listening on port ...` in logs. If you see Disallowed intents / 4014, turn off LIVE_CHAT_REQUESTS until the Discord portal intent is enabled.

## 4. Host a show

1. Join the existing music voice channel. Start a song with NOIZ MACHINE as usual so the bot connects.
2. Run `/livehost start title:FRIDAY NIGHT NOIZ` (title optional). Only authorized hosts in the bot's connected voice channel may start. The reply is private, with a single-use code valid for five minutes.
3. Open `https://YOUR-RENDER-SERVICE.onrender.com/host/` in Chrome or Edge. Paste the code and connect. Never share this code or the control-room window. The session lasts at most eight hours, is tied to that host and VC, and ends when the bot restarts or the host leaves. `/livehost start` again as the same host issues a new code and invalidates the previous browser login. `/livehost stop` ends the session without stopping music. `/livehost status` shows status.
4. Click **Open broadcast window**. Both windows must use the same browser profile so the private session cookie is shared. On the broadcast window use the fullscreen button (or F11). If one monitor, open a separate browser window instead of just another tab, so you can share the correct window.
5. Discord > same VC > Share Your Screen / Go Live > select only the broadcast browser window. Disable application/system audio sharing when available; the bot supplies the music. Keep the control room private. Hosts must start/stop Discord screen sharing manually. A 1080p/30 fps stream is a sensible target if Discord permits it.
6. Select Main Stage, Lyrics, Immersion, Host or Intermission. Switch between bars, waveform and pulse ring. Set show title, audience announcement and request mode. The broadcast updates from the same player; it never creates another audio stream.
7. Members paste exactly one `https://suno.com/s/...` or `https://suno.com/song/...` link per message, without extra commentary, in the **embedded text chat of the bot's voice channel**, while connected to that channel. Only authorized tracks should be submitted. In Moderated, the host sees the link and requester then approves or declines; the track resolves when approved. Automatic queues immediately. Closed refuses new chat requests and approval until reopened. Already pending submissions remain for review when switching modes. Ordinary player controls continue to obey existing rules. Request limits, priority, original requester attribution, and Auto DJ are delegated to the existing queue. Pending approvals count against chat request slots; approval rechecks real queue capacity, so a normal /play can use a slot first. A five-second per-user chat cooldown applies. Use the normal Private button for private tracks; the chat link is public to the channel. Do not paste private links into chat.
8. Optional manually timed lyrics: paste creator-authorized LRC text into the host box, confirm permission, apply to current track. Example:

```
[00:12.50]First line
[00:18.00]Second line
[00:23.00]
```

Blank timed lines mark instrumental gaps. Lyrics are attached to the current playback instance only, not stored permanently, reset on track change, and never automatically fetched from Suno. Positive offset advances visuals (e.g. +1.25 seconds if your lyrics lag audio). Offset resets at track change. Exact synchronization depends on Discord screen sharing and network latency. Without LRC, the show displays the music artwork and visualizer.

9. End show in host dashboard or `/livehost stop`. Stop Discord Go Live separately. Normal queue and playback continue. Fight Club locks ordinary request controls and hides Live Studio metadata; changing to another VC (e.g. Fight Club arena) ends the host session. Start another show when regular radio resumes. Pending approvals and show settings are in memory and intentionally reset on restart or host exit; approved tracks use the existing station persistence.

## 5. Troubleshooting

- `/livehost` missing: confirm LIVE_STUDIO_ENABLED and STUDIO_ENABLED are both true, redeploy and look at command registration logs. Guild command changes may need a Discord client refresh.
- `/host/` 404: enable both variables; verify Web Service URL and new commit. /broadcast/ remains the old optional broadcast, not the new authenticated page.
- Host code rejected: join radio VC, issue fresh code, use same HTTPS origin. Code is one use; do not use the older administrator password here.
- Chat requests not appearing: mode must not be Closed; enable intent and env, ensure embedded VC chat permissions, paste one bare Suno link, and confirm listener is connected. A closed or absent show does not consume normal chat links.
- Stream has no music: this is expected in the webpage; Discord voice carries the actual song. Join VC and verify bot not muted. Do not try to play the song again in the host browser.
- After upgrade, if the bot fails: turn LIVE_CHAT_REQUESTS=false first if intent failure. Roll back to your 9.0.0 git commit via Render or restore original source, preserving the disk. Existing Fight Club data is not migrated or removed.

## Scope and verification

9.1.0 uses the actual NOIZ-supplied logo, heart icon and background, lightly compressed as WebP. Host settings and request inbox are real, not demo data. Visualizers use the existing PCM amplitude envelope, not FFT; true spectrum analysis, automatic lyric retrieval/alignment, persistent lyric catalog, custom asset uploads, and show presets are future roadmap items. Playback changes through the browser use the existing station methods; normal Discord player, Fight Club and existing web views are retained. No bot credentials or external APIs are included. Live Studio API access is separate from the old Studio admin login, with same-origin write checks and server-side voice/role checks using Discord member cache. Existing public legacy endpoints remain public if enabled; leave disabled unless needed. Do not share private sessions. This release is tested against simulated Discord station and HTTP requests; a live Render/Discord deployment still needs your smoke test.
