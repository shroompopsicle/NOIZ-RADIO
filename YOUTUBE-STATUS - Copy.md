# FAKE IT RADIO YouTube status — 15 November 2026

Version 8.6 uses yt-dlp nightly source **ee25591** (14 November 2026) and its corrected `web_embedded` policy handling (yt-dlp issue/PR #18051), with `yt-dlp-ejs` scripts and the existing Node.js 24 container. It retains the Suno pipeline and allows user-submitted single public YouTube video links, subject to YouTube's access controls and usage policies.

**Important:** YouTube is not guaranteed. yt-dlp may return 403/429, human verification, missing formats, or streams that Render cannot read. The bot deliberately does not use account cookies, proxies, external PO token services, or DRM workarounds. No separate hosting is used.

**Diagnostics:** Run `/ytcheck link:<YouTube URL>` as staff. The check now confirms metadata, resolves the selected audio URL and its safe HTTP headers, then tries a 2-second FFmpeg PCM decode (not only an URL check). It does not expose the signed media URL. If PCM succeeds, follow up with `/play link:<same URL>` and listen in voice.

**Upstream:** https://github.com/yt-dlp/yt-dlp-nightly-builds/releases/tag/2026.11.14.232655 ; https://github.com/yt-dlp/yt-dlp/wiki/EJS ; https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide

**Deployment:** See `INSTALL-8.6.txt`. The pip step installs the source archive pinned to commit ee25591. Docker build requires GitHub access and PyPI. Render Environment `YOUTUBE_ENABLED=true` overrides any Docker default.
