> **Update — v8.9.6 delivered:** Clean Queue/Charts navigation; private My Radio; queue ETA; Weekly/Rising/Artist Unique Fans/Genre/New/Hidden Gems/Hall charts and movement; Vibe reactions; Discover Roulette; Library search; a SMART AUTO discovery allocation; moderator JSON export. Original numbered proposals below are historical planning notes; some features are now included, others are partial or still future work. See `RELEASE-NOTES-8.9.6.md` for exact status and limitations.

# NOIZ / FAKE IT RADIO — 50 community-feature ideas

Baseline inspected: v8.9.4; the accompanying ZIP implements **v8.9.5 Now Playing 🤍 Like**. This is a proposal backlog, **not** 50 implemented features. All proposed features should keep the existing no-separator AUTO DJ, two-song queue cap, newcomer priority, fixed queue order, moderator restrictions, and sticky Private link hiding unless expressly agreed otherwise.

Priority key: **P1** big community impact / relatively achievable; **P2** useful enhancement; **P3** experimental / larger build. *Discord* = message/components, *Activity* = embedded web app, *Both* = mixed.

## A. Better controls and accessibility

1. **[P1, Discord] Consolidated Queue button.** Open a private menu with *View*, *My Songs*, and *Manage* tabs; eliminate separate public View Queue and Manage Songs buttons.
2. **[P1, Discord] Charts button.** Replace the Top 20 button with one Charts launcher and private *Tracks*, *Artists*, *Rising*, and *Weekly* tabs.
3. **[P1, Discord] Two-level control layout.** Public row 1: Play/Pause, Skip (permission-aware), Loop; row 2: Add, Private, Queue, Charts; put less-common controls in private menus.
4. **[P1, Discord] Personal liked status.** Let listeners query their own ❤️ state in an ephemeral menu; never imply the public button can display per-user color.
5. **[P1, Discord] State feedback.** State-changing actions immediately show a short private acknowledgment and disable/replace stale controls.
6. **[P1, Both] High-contrast tooltips/labels.** Give icon-only buttons clear descriptions, accessible labels and consistent control order on mobile.
7. **[P2, Discord] My Radio dashboard.** A single private menu displaying user's requests, likes, saved songs, favorite genres, recently played tracks.
8. **[P2, Discord] Advanced DJ drawer.** Move AUTO mode, appearance, audio lab and other staff actions into a dedicated private staff menu; public admin icon is currently permission-protected but still visible.
9. **[P2, Discord] Context-aware disabled buttons.** Hide or disable unavailable actions with a reason (no playback, queue empty, user has no owned song, stale announcement).
10. **[P2, Both] Theme and density.** Compact/expanded layouts, simplified mobile view, and NOIZ industrial color presets without excessive visual noise.

## B. Charts, Likes and fairness

11. **[P1, Both] Weekly Hot 20.** Separate all-time rankings from seven-day activity; requires storing like timestamps going forward while migrating historic votes safely.
12. **[P1, Both] Rising 20.** Songs with fast recent like velocity relative to total exposure, not just long-standing popularity.
13. **[P1, Both] Top 20 Artists by unique listeners.** Add a separate distinct-fans ranking. Current artist leaderboard **sums likes across tracks**, favoring larger catalogs.
14. **[P1, Discord] New-entry badges.** 🆕 for chart debut; ⬆️/⬇️ for rank movement; 🔥 for rapidly gaining traction; show last-week position.
15. **[P1, Both] Hall of Fame.** Archive weekly/monthly winners and link to past winning tracks without displaying Private URLs.
16. **[P1, Discord] Song of the Week.** Feature a winner in a scheduled chart post with artwork, credited creator and a listen/queue option.
17. **[P1, Both] Under-the-Radar chart.** Highlight tracks with strong like-to-play ratios and a minimum play count to avoid one-like winners.
18. **[P2, Both] Genre-specific Top 10.** Rock, metal, EDM, industrial, K-pop, etc. Use opt-in user tags / creator-supplied genre rather than risky inference.
19. **[P2, Both] First-48-hours chart.** Spotlight newly added tracks and chart debut performance before long-lived songs dominate.
20. **[P2, Discord] Album/creator mini cards.** Private menu view with artist highlights, best liked songs and new catalog additions.
21. **[P2, Both] Monthly awards.** Best hook, best chorus, best drop, most adventurous production, crowd favorite; allow one vote per category.
22. **[P2, Both] Weighted charts.** Optionally use unique listeners, plays and recent momentum with a published transparent formula; keep raw Likes visible.
23. **[P2, Both] Personal Top 10.** Every member gets a private chart of their own liked songs and recently discovered favorites.
24. **[P3, Both] Collaborative discovery chart.** Surface tracks liked by listeners with overlapping tastes, while keeping personal history private.

## C. Community participation

25. **[P1, Discord] Battle of the Bangers.** Two tracks, time-limited one-vote-per-member contest, winner goes on a community showcase. Make entry rules fair.
26. **[P1, Discord] Premiere Night.** Creator-submitted upcoming track, optional countdown, announcement, first listen together in voice.
27. **[P1, Discord] Creator Spotlight.** An opt-in weekly short feature with profile, selected songs, and community conversation.
28. **[P1, Discord] Song Requests with ETA.** Approximate queue wait range using known durations; clearly label as estimate and include AUTO/skip uncertainty.
29. **[P1, Both] Listening Party room.** Discord Activity synced visualizer/lyrics-not-included art with live reactions, but audio stays in the bot voice channel.
30. **[P2, Discord] Reaction palette.** Optional 🔥 / 🎸 / 💃 / 😮 / 🖤 expressive reactions separate from permanent Likes.
31. **[P2, Discord] Discovery Roulette.** A listener can request a surprising eligible song from the public library within queue policy.
32. **[P2, Discord] Producer challenge.** Weekly prompt, community submissions, playlist and event recap; don't automatically game ranking scores.
33. **[P2, Both] Listener shout-outs.** Opt-in tasteful recognition for discovering an underplayed song or supporting new creators, not competitive spam.
34. **[P2, Discord] Spotlight queue.** Special moderator-controlled themed hour with clear rules and no bypass of normal requester ownership outside designated event mode.
35. **[P3, Both] Collaborative playlists.** Opt-in community-curated public playlists with moderation and rights-aware sources.
36. **[P3, Activity] Live voting overlays.** Full-screen charts, reaction bars and event results as a launchable Discord Activity.

## D. Video, artwork and visual presentation

37. **[P1, Activity] Real mouse-hover video previews.** A web `<video muted playsinline>` overlay can play/pause on pointer hover, with tap-to-play on phones. Requires safe allowed video URLs, CSP/video-src and privacy checks; unlike native Discord messages, a web Activity controls hover behavior.
38. **[P1, Discord] Robust MP4 fallback label.** Show clear native Play Video / Watch Animation instead of silently appearing static when a remote MP4 is not playable.
39. **[P1, Both] Animated preview opt-out.** Respect accessibility/reduced motion and give a static artwork fallback.
40. **[P2, Activity] Motion artwork transitions.** Crossfade the artwork on track change; never crossfade or restart actual voice audio.
41. **[P2, Activity] Audio-reactive visualizer.** Improve the existing waveform tap into full-screen visual modes using already available waveform bins; avoid presenting them as exact studio spectrum data.
42. **[P2, Activity] Immersive now-playing fullscreen.** Artwork, progress, upcoming song and unobtrusive controls with NOIZ branding.
43. **[P3, Discord] Short GIF preview experiment.** Generated lightweight looping GIF can sometimes animate in chat, subject to Discord GIF/reduced-motion settings; this is not hover-to-play and has size/encoding costs.
44. **[P3, Both] Artwork quality safeguards.** Choose native high-res artwork, validate crop/aspect ratio, cache responsibly and default to branded fallback for broken media.

## E. Music discovery, operations and longevity

45. **[P1, Both] Like-aware AUTO DJ weighting.** Existing AUTO already has like weighting; add safeguards for variety and a discovery share so one top artist doesn't monopolize empty-queue airtime.
46. **[P1, Both] Play/skip/replay analytics.** Track unique plays, completed plays, repeat plays and skips with a clearly described retention window; do not use it to judge an individual listener.
47. **[P1, Both] Post-track recap.** Brief optional notification 'New this play: +3 likes, 1 chart position gained' with throttling to avoid channel noise.
48. **[P2, Discord] Better search.** Search songs by creator, title, tagged mood and chart rank in a private paginated menu.
49. **[P2, Both] Export and backup charts.** One-click moderator export of Likes, chart history, library metadata and song privacy markers; never expose user IDs to ordinary members.
50. **[P1, Both] Diagnostics and health indicator.** Separate playback health, stuck progress/voice reconnection, missing artwork/video and expired media URLs; preserve graceful audio fallback.

## Implementation constraints discovered

- **Public Discord messages have shared buttons:** a filled heart per member is only achievable through private/ephemeral interactions or a separately authenticated Activity (which can look up each viewer).
- **Media Gallery video is not guaranteed to autoplay/hover-play.** Normal chat cannot attach hover/mouseenter handlers. Native original MP4 attachment with explicit play is the most reliable Discord option, while an Activity can genuinely implement hover.
- **Current Likes** persist as URL → array of Discord user IDs. They **do not record timestamps**, so new weekly trend metrics need forward-looking event history (retain the existing all-time votes).
- **Top Artists currently adds up every track's likes** using case-folded artist name. A unique-fans chart and verified creator identities would be fairer; raw display names may be inconsistent.
- **Existing privacy:** Private hides song/share URLs, not titles or artworks; any future leaderboard, chart export, web preview or Activity must enforce the same behavior.
- **Player design:** the public Settings ⚙ button exists and is permission-gated on click; hiding it visually only from staff cannot be done within a single public Discord message, so provide staff-only private menus instead.

## My first recommended package after 8.9.5

**8.9.6 — Clean Navigation + Charts:** #1, #2, #3, #4, #11, #13 and #14. Put the big community event features into a later release so the critical player stays stable.

**8.9.7 — Community Engagement:** #15, #16, #17, #25, #26 and #27.

**9.0 — Visual Radio:** #37, #39, #41, #42 and #50 with a proper Activity preview/permission/security review.
