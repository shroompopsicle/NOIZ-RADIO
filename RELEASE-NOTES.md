# FAKE IT RADIO 7.4.0 — Broadcast Studio

- Complete Version 7.4.0 source based on the working 7.1 Industrial Crimson radio bot.
- The existing three queued requests per Discord listener limit and Suno playback resolver files remain unchanged.
- The web features are opt-in and require one public Web Service alongside the music bot in the same process; do not run duplicate bots with the same token.

**7.2:** Added a read-only, artwork-backed Live Studio page, PCM-based waveform, read-only station state and Server-Sent Events with metadata sanitization and limited audience connections.

**7.3:** Added an official Discord Embedded App SDK Activity page with server-side Discord OAuth code exchange and guild-member verification, real per-member queue quotas, voting, artwork and role-based DJ controls. Source is bundled during Docker build.

**7.4:** Added broadcast scenes for Main Stage, Cover Focus and transparent OBS overlay; included themes, fullscreen and Hide Controls. Go Live requires manual screen sharing by a normal Discord user.

**Validation:** 105 automated tests passed locally; full Discord Activity bundle installation, actual Discord launch, real voice audio and Render deployment remain unverified.
