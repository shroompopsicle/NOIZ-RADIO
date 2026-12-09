# NOIZ MACHINE 10.0.3 — Reference Audio Edition
Audit and release: 9 December 2026. Base: uploaded 10.0.2 full archive.

## Install with GitHub Desktop
1. Back up your current branch and Render persistent data (`/data`), including the station JSON and registered recordings. Do not commit secrets or data files.
2. Fetch/Pull origin on the branch used by Render. Ensure it is already running 10.0.2. Extract the 10.0.3 PATCH and copy its contents into the repository root (merge/replace files, never delete the repository).
3. Review Changes, commit `NOIZ MACHINE 10.0.3 - Reference Audio`, then Push origin. Deploy latest commit on Render if automatic deploy is off. No additional environment variables or services required. Animated cover setting remains unchanged.
4. Check build logs for `Native Opus 256 kbps readback OK`, then runtime logs for `10.0.3`. A failed build must not be promoted. The previous release is the rollback target; see rollback notes below.
5. Existing audio settings are deliberately preserved. To activate the complete clean profile, choose Settings > Audio Lab > REFERENCE, or run `/eq preset:reference` as authorized staff in voice. This explicitly resets station volume to 100%, EQ/tone/sub to flat, limiter on, prefetch on, leveling off, crossfade off, target 384 kbps, reserve 1500 ms. Bitrate is capped by the voice channel. Current active crossfade cannot be undone; reserve/resampling and crossfade/leveling changes are for subsequent songs. Test the next song.
6. In Discord edit the actual radio voice channel > Overview > Bitrate. Use the highest sustainable bitrate your boost level permits (96/128/256/384 kbps). Start at 96 on unboosted, 128 level 1, 256 level 2. On level 3 try 256 and 384 in a listening comparison. `/eq bitrate:256` overrides the target when necessary. Do not claim 384 on a lower-cap channel. Discord remains lossy Opus, not lossless. Native readback is configured rate, not measured wire rate or received quality.
7. Run `/audiohealth` during playback. Record source/PCM startup, configured encoder and verification, sampled maximum missed frames and starvation observations, event loop p99, voice UDP/WS ping, sample peak, maximum limiter gain reduction and clipped frames. Compare equivalent songs. Starvation sampling at 100 ms can miss brief events; it is not packet loss measurement. The DSP meter reflects processed PCM ahead of playback, not a listener-side meter. Aim for zero repeated starvation observations, low clipping and small gain reduction; metrics are diagnostic, not a guarantee. Use Render CPU and memory charts. If limited, try 2000 ms buffer (`/eq buffer:2000`), static cover (`PANEL_ANIMATED_COVER=false`), no optional live show, and compare. Avoid extra hosting until bottleneck is measured. More buffer increases startup time and cannot fix a sustained CPU or network bottleneck.

## What changed
- Replaced per-channel nonlinear soft clipping with a linked sample-peak gain limiter at -1 dBFS, instant attack and 80 ms release time constant. Samples below ceiling are unchanged when gain is unity and flat EQ/volume; stereo gain is shared. Not a true-peak or lookahead limiter; transient gain changes and source clipping remain possible. Limiter off still saturates out-of-range integer PCM and reports clipped frames.
- Explicit 64-tap SWR resampling to 48 kHz and first audio stream mapping, including crossfade. Source is decoded once to PCM before native Opus encoding. No fake upscaling/bit depth restoration.
- Native encoder API via feature-detected Prism inner binding bypasses its public 128 kbps clamp. Sets Opus complexity 10, music signal and constrained VBR; reads configured bitrate. Public fallback capped at 128, marked unverified. No dependency version changes. Fight Club playback uses the same rate configuration, but retains its existing leveling behavior.
- Fresh installations default to 384 kbps requested, capped by channel, and 1500 ms reserve. Existing saved preferences unchanged until staff choose Reference. Extra supported reserve choices: 1500/2000/3000 ms. Audio Lab and Studio updated. Existing animated-cover/queue/community/Fight Club functionality retained in source.
- Added per-start sampled starvation high-water marks, voice ping, DSP peaks/gain/clipping and encoder readback. No packet capture or listener tracking.

## Source quality and blind comparison
Use the same authorized Suno song, same voice channel/bitrate, identical headphones and Discord per-bot volume. Randomize order, match perceived level (within ~0.5 dB if measured), repeat several times on dense rock, electronic bass, quiet acoustic, stereo material. Listen for drums, cymbals, stereo separation, bass, stutter. Ask listeners to vote without seeing bot identity. Do not infer fidelity from loudness alone.
Existing `/register` supports authorized WAV/FLAC uploads subject to upload/storage limits (default 20 MiB and max config 50 MiB, also Discord's own limit); FLAC is efficient for masters. Registered source takes priority over remote song. No automatic access to premium downloads. A short lossless source can be useful, but Discord still encodes it to Opus. Do not share unpublished audio without permission.

## Testing / limitations
50 local Node tests pass (39 existing, 11 new). Syntax check passed. FFmpeg 7.1.5 exercised actual mono 44.1 kHz to 48 kHz stereo and crossfade. Encoder tests use simulated binding; installed native dependency and production Docker build not executed locally. Docker now has an explicit installed-binding readback smoke test. Live Discord, Render CPU, UDP delivery, Suno live URLs, perceived audio quality and competing server not verified. No claim of superiority or guaranteed improvement. Node locally 22.16.0; production package requires Node >=24.17.0. No live credentials used. Future features such as distributed failover, multi-voice sessions, listener-side web audio, LUFS per-track normalization and creator showcase enhancements are recommendations, not part of this release.

## Rollback
Use GitHub Desktop History > revert upgrade commit, push, deploy. Before reverting, reset preset to Flat, bitrate to 96, buffer to 750 and ensure no 10.0.3-only settings are saved. If the bot cannot start, restore pre-upgrade station JSON backup from persistent disk (this also reverts changes since backup; preserve newer data separately first). Old code rejects Reference preset and buffer >1000. Do not delete persistent disk or rotate token just to roll back.

## Research sources (checked 9 December 2026)
- Discord voice: https://github.com/discord/discord-api-docs/blob/main/developers/topics/voice-connections.mdx
- Discord boost bitrate: https://support.discord.com/hc/en-us/articles/11635925354775-Audio-Bitrate-FAQ
- Prism encoder clamp: https://github.com/amishshah/prism-media/blob/master/src/opus/Opus.js
- Native encoder: https://github.com/discordjs/opus/blob/main/src/node-opus.cc
- Opus API: https://opus-codec.org/docs/opus_api-1.2/group__opus__encoder.html
- FFmpeg: https://ffmpeg.org/ffmpeg-resampler.html
- Lavalink: https://lavalink.dev/configuration/config/environment-variables
- Green-bot relaunch: https://green-bot.app/announcement/relaunch
- Jockie Music: https://www.jockiemusic.com/faq
- Render metrics: https://render.com/docs/service-metrics
