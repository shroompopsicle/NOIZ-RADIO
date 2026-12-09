# Separate Lavalink YouTube test — not connected to FAKE IT RADIO

This is **an optional local experiment**, not a fix for YouTube on Render. Your existing Discord bot is unaffected. Lavalink track metadata loading alone does NOT demonstrate voice playback, and YouTube can still block this alternative.

Requirements: Docker Desktop on Windows, a command line (PowerShell), enough RAM, and permission to use the test video. This is an advanced optional step; you can skip it entirely. Do not put this lab in a public running server or expose port 2333.

1. Open this `lavalink-lab` directory in Windows File Explorer.
2. Copy `.env.example` to `.env` and replace the value with a long unique password. Never commit `.env` or share it.
3. Open PowerShell in this folder; run `docker compose up -d`.
4. Run `docker compose logs --tail 100` and confirm the server and plugin started.
5. In PowerShell set the same password for the probe: `$env:LAVALINK_PASSWORD="your-password-here"`
6. Run `node .\probe.mjs "https://www.youtube.com/watch?v=f8nkHrv_4Mg"` with Node.js 22+ on Windows.
7. Interpret `loadType: track` as **metadata resolution only**, not proof of full YouTube audio playback. `loadType: error` means this lab still cannot load the track. A true voice-stream trial requires additional permitted integration and is intentionally not part of this release.
8. Stop and remove it with `docker compose down`.

This lab is localhost-only (`127.0.0.1`) and uses only local configuration. It does not use account cookies, proxies or authentication workarounds.

Official references: https://lavalink.dev/getting-started/docker and https://lavalink.dev/api/rest and https://github.com/lavalink-devs/youtube-source
