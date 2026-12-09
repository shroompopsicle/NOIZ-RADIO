# 9.1.0 — NOIZ MACHINE Live Studio

- New private Discord-authorized host session and separate branded `/host/` control room, `/live-studio/` audience-facing screen. Visual-only, no duplicated audio. Use Discord Go Live manually.
- Five scenes (Main Stage, Lyrics, Immersion, Host, Intermission), three envelope-based visualizer styles, song metadata/artwork/progress, next track, queue count, announcement and show title.
- Actual supplied NOIZ logo, background and heart icon compressed to WebP.
- Optional embedded voice-channel chat submissions: one valid Suno link per message, same connected VC, moderation/automatic/closed modes, original requester attribution, quota, cooldown, approval recheck and Fight Club lockout.
- Host pause, resume, skip, Auto DJ and end-show controls; single-use five-minute login code, eight-hour maximum session, revoke on host leaving or bot restart. No full admin access granted by host login.
- Optional manually supplied and authorized LRC lyrics, current track only, line highlighting and offset. Auto lyrics, true FFT, custom uploads and persistent show presets deferred to future releases.
- All earlier source, assets and tests retained; no persistent data schema changes. Existing legacy `/broadcast/` and `/live/` unchanged; new authenticated visuals do not require public endpoints.
- Requires opt-in Render environment and Message Content Intent for chat requests. See INSTALL-9.1.0-LIVE-STUDIO.md.
