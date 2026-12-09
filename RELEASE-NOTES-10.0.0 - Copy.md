# NOIZ MACHINE 10.0.0 — Broadcast Network

Consolidated source release based on supplied 9.0.0 Fight Club package, the earlier 9.1.0 upgrade, and the supplied Fight Club Media Studio hotfix.

| Roadmap | Delivered |
|---|---|
| 9.1 Live Studio | Authenticated host control room and visual-only broadcast, moderated/automatic VC requests, original queue integration, Fight Club lockout. |
| 9.2 Lyric Sync | Opt-in automatic Suno metadata fetch, cache, timed LRC/tap controls, estimated fallback, offset, word timing renderer, optional separate AI alignment service. |
| 9.3 Visual Engine | 64-band PCM FFT, six modes, perspective particles/tunnel, four palettes and intensity, image/GIF/muted video uploads and transitions. |
| 9.4 Live Experience | Vibes, moderated dedications, request ticker, artist spotlight, music video fallback, starting countdown, credits, talk-over, short station cues, saved presets, new-like leaderboard, archived history and JSON export. |
| 10.0 Network | Unified radio and broadcast host workflows, existing Fight Club preserved and supplied Media Studio custom-ID fix applied. |

## Limits

- The optional aligner must be deployed separately and have model resources; live Suno data/model inference is not verified. Estimated timing is not true synchronization. No automatic metadata access for every song is guaranteed.
- The perspective visualizations are Canvas-based, not full WebGL environments. Host manually starts Discord Go Live. Custom audio cues use the existing radio/library rather than a second audio stream.
- Fight Club is protected by lockout rather than a separate arena-TV interface. Artist spotlight uses existing artist metadata and manual host text; no automatic full creator profile scraper.
- Completed history saves on end; an abrupt crash may lose that active show. Disk storage is required for persistent media/presets/cache.
- Local tests do not replace Discord/Render end-to-end checks. See `INSTALL-10.0.0.md`.
