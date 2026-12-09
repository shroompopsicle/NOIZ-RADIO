import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { AudioPlayerStatus, NoSubscriberBehavior, StreamType, VoiceConnectionStatus, createAudioPlayer, createAudioResource, entersState, joinVoiceChannel } from '@discordjs/voice';
import { MessageFlags } from 'discord.js';
import { WaveformTap } from './visualizer.mjs';
import { MusicLibrary } from './library.mjs';
import { SongQueue } from './queue.mjs';
import { isPrivateSong, displayTrack } from './song-privacy.mjs';
import { assertCanSkip } from './skip-policy.mjs';
import { parseTrackUrl, resolveTrack, lookupRegisteredSong } from './links.mjs';
import { getYouTubeStreamAsset, withYouTubeHttpHeaders, redactProviderError } from './youtube.mjs';
import { prepareAuthorizedSuno } from './suno-authorized.mjs';
import { RegisteredTracks } from './registered.mjs';
import { panelPayload, DEFAULT_VISIBILITY, pageCount } from './view.mjs';
import { panelMediaPayload } from './panel-media-payload.mjs';
import { NowPlayingNotifier, nowPlayingMessage } from './now-playing.mjs';
import { validateAudioSettings, ffmpegPcmArgs } from './audio.mjs';
import { LiveAudioDSP, PcmPrebuffer, waitForPcmPrebuffer, selectPreset } from './audio-dsp.mjs';
import { configureOpus } from './opus-quality.mjs';
import { THEMES } from './themes.mjs';
import { addSongLike, hasSongLike } from './song-likes.mjs';
import { addLikeEvent } from './community-charts.mjs';
import { reactToSong } from './song-vibes.mjs';
import { ArtworkCache, artworkCandidates, sunoArtworkUrl } from './artwork.mjs';
import { createPrefetchJob, discardPrefetchJob, claimPrefetchJob } from './prefetch.mjs';
import { AnimatedCoverCache, coverAnimationFromClip } from './panel-video.mjs';
import {findSunoAnimation} from './suno-animation.mjs';

export class Station {
  constructor(guild, dataDir, config = {}) {
    this.guild = guild;
    this.dataFile = path.join(dataDir, `station-${guild.id}.json`);
    this.config = config;
    this.connection = null;
    this.connecting = null;
    this.current = null;
    this.currentStartedAt = null;
    this.ffmpeg = null;
    this.waveform=Array(64).fill(0);this.spectrum=Array(64).fill(0);
    this.volume=1;this.liveTalk=false;
    this.resource=null;
    this.dsp=null;
    this.prebuffer=null;
    this.audioHealth={lastStartMs:null,sourceMs:null,pcmWaitMs:null,prebufferMs:0,bitrate:96000,encoderMode:'pending',encoderVerified:false,missedFrames:0,loopP99Ms:0,events:0,lastWarning:null,maxMissedFrames:0,starvationSamples:0};
    this.eventLoopMonitor=monitorEventLoopDelay({resolution:20});this.eventLoopMonitor.enable();
    this.healthTimer=setInterval(()=>{
      const ms=this.eventLoopMonitor.percentile(99)/1e6;
      this.audioHealth.loopP99Ms=Number.isFinite(ms)?Math.round(ms):0;
      this.eventLoopMonitor.reset();
    },5000);this.healthTimer.unref?.();
    this.voiceBitrateHint=96000;
    // Sampling is a lower bound, not an exact count of dropped packets.
    this.audioMonitor=setInterval(()=>{if(this.player.state.status!==AudioPlayerStatus.Playing)return;const missed=Number(this.player.state.missedFrames||0);if(missed>0){this.audioHealth.starvationSamples++;this.audioHealth.maxMissedFrames=Math.max(this.audioHealth.maxMissedFrames,missed);}},100);this.audioMonitor.unref?.();
    this.seekOffset=0;
    this.seekRequest=0;
    this.suppressIdle=false;
    this.stats={seconds:0,tracks:0};
    this.trackStatStartedAt=0;
    this.pauseStatStartedAt=0;
    this.pausedStatMs=0;
    this.sunoTemp = null;
    this.sunoTemps = [];
    this.prefetchJob = null;
    this.crossfadeNext = null;
    this.crossfadeSwitched = false;
    this.crossfadeSwitchTimer = null;
    this.crossfadeStartOffset = 0;
    this.voiceRetryCount = 0;
    this.playbackAbort = null;
    this.watchdog = null;
    this.panelMessage = null;
    this.panelAnimation = null;
    this.panelArtwork = null;
    this.artworkAbort = null;
    this.artworkCache = new ArtworkCache();
    this.panelAnimationAbort = null;
    this.animatedCoverCache = new AnimatedCoverCache();
    this.panelBusy = false;
    this.panelAgain = false;
    this.panelTimer = null;
    this.lastBringAt = 0;
    this.bringInProgress = false;
    this.nowPlayingNotifier = new NowPlayingNotifier(
      song => this.sendNowPlaying(song),
      error => console.warn('[NOW PLAYING]', error.message)
    );
    this.persistTimer = null;
    this.autoPending = false;
    this.autoCooldownUntil = 0;
    this.autoLastUrl = '';
    this.recentFailures = [];
    this.failedUntil = new Map();
    this.idleDisconnectTimer = null;
    this.panelPage = 0;
    this.panelDrawer='closed';
    this.queuePanelPage=0;
    this.reorderPanelPage=0;
    this.topPanelPage=0;
    this.panelSelectedId=null;
    this.panelRevision=0;
    this.theme = 'crimson';
    this.layout = 'minimal';
    this.player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.dataFile, 'utf8')); } catch { /* new installation */ }
    this.stats={seconds:Math.max(0,Number(saved.stats?.seconds)||0),tracks:Math.max(0,Number(saved.stats?.tracks)||0)};
    this.volume=Math.min(1.5,Math.max(0,Number.isFinite(Number(saved.volume))?Number(saved.volume):1));
    this.voiceChannelId = saved.voiceChannelId || null;
    this.textChannelId = saved.textChannelId || null;
    this.panelMessageId = saved.panelMessageId || null;
    this.autoEnabled = Boolean(saved.autoEnabled);
    this.loopTrack = Boolean(saved.loopTrack);
    this.alwaysOn = saved.alwaysOn !== false;
    this.audioSettings = validateAudioSettings(saved.audioSettings || {leveling:false,prefetch:true,crossfadeSeconds:0});
    this.likes = saved.likes && typeof saved.likes === 'object' ? saved.likes : {};
    // v8.9.6: only new Likes have timestamps. Historical votes remain in All Time.
    this.vibeReactions=saved.vibeReactions&&typeof saved.vibeReactions==='object'&&!Array.isArray(saved.vibeReactions)?saved.vibeReactions:{};
    this.likeEvents = Array.isArray(saved.likeEvents) ? saved.likeEvents.filter(e=>e&&typeof e.url==='string'&&/^\d{15,25}$/.test(String(e.userId))&&Number.isFinite(e.at)).slice(-100000) : [];
    this.likedTracks = saved.likedTracks && typeof saved.likedTracks === 'object' && !Array.isArray(saved.likedTracks) ? saved.likedTracks : {};
    this.privateSongUrls = new Set([...(Array.isArray(saved.privateSongUrls)?saved.privateSongUrls:[]),...Object.values(saved.library?.tracks||{}).filter(x=>x?.private).map(x=>x.url),...Object.values(this.likedTracks).filter(x=>x?.private).map(x=>x.url)].filter(x=>typeof x==='string' && x.length<600));
    this.played = Array.isArray(saved.played) ? saved.played.slice(0,40) : [];
    this.registered = new RegisteredTracks(dataDir, saved.registered || {}, {
      maxBytes: Math.max(1, Math.min(50, Number(process.env.REGISTER_MAX_MB || 20))) * 1024 * 1024,
      maxTotalBytes: Math.max(100, Math.min(50000, Number(process.env.REGISTER_TOTAL_MB || 1500))) * 1024 * 1024
    });
    this.history = Array.isArray(saved.history) ? saved.history.filter(x => x && typeof x.url === 'string').slice(-200) : [];
    this.library=new MusicLibrary(saved.library||{},this.history);
    this.autoMode=['smart','random','discover','favorites'].includes(saved.autoMode)?saved.autoMode:'smart';
    this.autoMood=['all','heavy','industrial','melodic','chill'].includes(saved.autoMood)?saved.autoMood:'all';
    this.spotlightArtist=typeof saved.spotlightArtist==='string'?saved.spotlightArtist.slice(0,75):'';
    this.jingleUrl=typeof saved.jingleUrl==='string'?saved.jingleUrl:'';
    this.jingleEvery=Math.min(20,Math.max(3,Math.floor(Number(saved.jingleEvery)||6)));
    this.lastJingleAt=Number.isSafeInteger(saved.lastJingleAt)?saved.lastJingleAt:this.stats.tracks;
    this.settings = { ...DEFAULT_VISIBILITY, ...(saved.settings || {}) };
    // One-time premium-theme upgrade; choices made in 7.0 are persisted.
    this.theme = Number(saved.uiVersion) >= 7 && Object.hasOwn(THEMES, saved.theme) ? saved.theme : 'crimson';
    // One-time v7 upgrade: old 'expanded' users start with the new premium Minimal layout.
    // Explicit v7 layout changes persist normally on later restarts.
    this.layout = Number(saved.uiVersion) >= 7 && saved.layout === 'expanded' ? 'expanded' : 'minimal';
    // Preserve pre-8.4 visual behavior: expanded meant large artwork and
    // minimal meant thumbnail, unless the user had hidden artwork entirely.
    this.coverMode=['off','thumbnail','large'].includes(saved.coverMode) ? saved.coverMode :
      this.settings.cover===false ? 'off' : this.layout==='expanded' ? 'large' : 'thumbnail';
    this.settings.cover=this.coverMode!=='off';
    // Queue art is independent of Now Playing cover mode and defaults to visible.
    this.queueThumbnails=saved.queueThumbnails!==false;
    this.queue = new SongQueue(saved.queue || [], () => {this.changed(); if(this.currentStartedAt&&!this.crossfadeNext)void this.prefetchUpcoming();}, 150, userId =>
      Number(Boolean(this.crossfadeNext && !this.crossfadeSwitched && !this.crossfadeNext.auto && this.crossfadeNext.requestedBy === userId)));
    this.player.on(AudioPlayerStatus.Idle, () => {if(!this.suppressIdle)this.finish();});
    this.player.on('error', err => { console.error('[PLAYER]', err); this.finish('Audio playback error.'); });
    this.player.on(AudioPlayerStatus.Playing, () => {
      if (this.current && !this.currentStartedAt) {
        this.currentStartedAt = Date.now(); this.recordPlay(this.current);this.liveStudio?.onTrack(this.current);
        if (this.crossfadeNext && !this.crossfadeSwitchTimer) {
          // Use actual played PCM time; a wall-clock timeout would switch while paused.
          this.crossfadeSwitchTimer = setInterval(() => {
            if (!this.current || !this.crossfadeNext) return;
            const played=(this.player.state.resource?.playbackDuration||0)/1000;
            if (played>=this.crossfadeStartOffset) this.switchCrossfade();
          },250);
          this.crossfadeSwitchTimer.unref?.();
        }
        if (!this.crossfadeNext) void this.prefetchUpcoming();
      }
      this.changed();
    });
  }
  preparePanelAnimation(track) {
    if(this.panelAnimation?.track===track)return;
    this.panelAnimationAbort?.abort();this.panelAnimationAbort=null;this.panelAnimation=null;
    if(process.env.PANEL_ANIMATED_COVER==='false'||this.coverMode==='off'||track?.provider!=='suno'||(!track.coverAnimationUrl&&Object.hasOwn(track,'coverAnimationUrl')))return;
    const controller=new AbortController();this.panelAnimationAbort=controller;
    const job={track,asset:null,uploadFailed:false};this.panelAnimation=job;
    void (async()=>{
      // Pre-upgrade persisted queue entries may lack the dedicated field.
      if(!Object.hasOwn(track,'coverAnimationUrl')){
        const url=await findSunoAnimation(track.clipId?`https://suno.com/song/${track.clipId}`:track.url,{signal:controller.signal});
        if(controller.signal.aborted||this.current!==track)return null;
        track.coverAnimationUrl=url;
      }
      return this.animatedCoverCache.resolve(track.coverAnimationUrl,{signal:controller.signal});
    })().then(asset=>{
      if(this.current!==track||this.panelAnimation!==job||controller.signal.aborted)return;
      if(asset){job.asset=asset;console.log(`[COVER ANIMATION] Ready (${Math.round(asset.buffer.length/1024)} KB)`);this.changed();}
    }).catch(()=>{});
  }
  preparePanelArtwork(track) {
    if(this.panelArtwork?.track===track)return this.panelArtwork.promise;
    this.artworkAbort?.abort();this.panelArtwork=null;
    if(track?.provider!=='suno')return Promise.resolve(null);
    const controller=new AbortController();this.artworkAbort=controller;
    const job={track,asset:null,uploadFailed:false,promise:null};this.panelArtwork=job;
    const candidates=[track.coverUrl,...(Array.isArray(track.coverCandidates)?track.coverCandidates:[]),this.library.tracks[track.url]?.coverUrl,...artworkCandidates({}, {}, {},track.clipId||track.url.match(/\/song\/([a-f0-9-]{36})/i)?.[1])];
    job.promise=this.artworkCache.resolve(candidates,{signal:controller.signal}).then(asset=>{
      if(this.panelArtwork!==job||this.current!==track||controller.signal.aborted)return null;
      if(asset){job.asset=asset;track.coverUrl=asset.url;this.library.remember(track);for(const item of this.history)if(item.url===track.url)item.coverUrl=asset.url;console.log('[ARTWORK] Verified cover ready');this.changed();}
      else console.warn('[ARTWORK] No verified cover; keeping available remote metadata');
      return asset;
    }).catch(()=>null);
    return job.promise;
  }
  recordPlay(track) {
    track.private=isPrivateSong(this,track);
    this.played.unshift({url:track.url,title:track.title,artist:track.artist,provider:track.provider,private:track.private,at:Date.now()});
    this.played=this.played.slice(0,40);
    this.library.played(track);this.stats.tracks++;
    // Trigger only after actual audio starts (also works for crossfades/AUTO).
    // The notifier ignores a seek/rebuffer of this exact same track object.
    void this.preparePanelArtwork(track);
    void this.nowPlayingNotifier.announce(track);
    this.preparePanelAnimation(track);
    // A newly playing track becomes the default selection in the public Queue drawer.
    this.panelSelectedId=0;
    if(track.jingle)this.lastJingleAt=this.stats.tracks;
    this.trackStatStartedAt=Date.now();this.pauseStatStartedAt=0;this.pausedStatMs=0;
    this.changed();
  }
  accountPlaybackSeconds(){
    if(!this.trackStatStartedAt)return;
    const elapsed=(Date.now()-this.trackStatStartedAt-this.pausedStatMs-(this.pauseStatStartedAt?Date.now()-this.pauseStatStartedAt:0))/1000;
    this.stats.seconds+=Math.max(0,Math.min(Number(this.current?.duration)||7200,elapsed));
    this.trackStatStartedAt=0;this.pauseStatStartedAt=0;this.pausedStatMs=0;
  }
  setLiveTalk(enabled){this.liveTalk=Boolean(enabled);this.dsp?.setVolume(this.liveTalk?Math.min(this.volume,.18):this.volume);}
  setVolume(value){const n=Number(value);if(!Number.isFinite(n)||n<0||n>1.5)throw Error('Volume must be between 0 and 150%.');this.volume=n;this.dsp?.setVolume(this.liveTalk?Math.min(n,.18):n);this.changed();return n;}
  voiceBitrateCap(){return Number(this.guild.channels.cache.get(this.connection?.joinConfig.channelId||this.voiceChannelId)?.bitrate)||this.voiceBitrateHint||96000;}
  applyBitrate(){
    const result=configureOpus(this.resource?.encoder,this.audioSettings.bitrate,this.voiceBitrateCap());
    Object.assign(this.audioHealth,result);return result.bitrate;
  }
  setAudioPreset(name){
    const next=selectPreset(name,this.audioSettings);
    if(name==='reference'){this.setVolume(1);return this.setAudioSettings({...next,leveling:false,crossfadeSeconds:0,prefetch:true});}
    return this.setAudioSettings(next);
  }
  async seek(second){
    if(!this.current||!Number.isFinite(this.current.duration)||this.current.duration<=0)throw Error('Cannot seek: no known current song duration.');
    if(this.crossfadeNext)throw Error('Seeking is unavailable during a two-song crossfade.');
    const n=Math.floor(Number(second));if(!Number.isFinite(n)||n<0||n>=this.current.duration-1)throw Error('Seek position is outside this song.');
    // Stop the old decoder without ending the radio queue. Start a new decoder at offset.
    this.suppressIdle=true;
    try{
      if(this.ffmpeg){const proc=this.ffmpeg;this.ffmpeg=null;proc.kill('SIGKILL');}
      this.player.stop(true);
      for(const temp of this.sunoTemps.splice(0))if(temp.cleanup)await temp.cleanup().catch(()=>{});
      this.seekOffset=n;this.seekRequest=n;
      this.currentStartedAt=null;
      if(this.watchdog){clearTimeout(this.watchdog);this.watchdog=null;}
      this.playbackAbort?.abort();this.playbackAbort=null;
      await this.startCurrent();
    }finally{this.suppressIdle=false;}
    this.changed();return n;
  }
  publicSnapshot(){return {version:'10.0.3',fightClubActive:Boolean(this.fightClub?.active),connected:!!this.connection,status:this.current?(this.player.state.status==='paused'?'paused':'playing'):(this.connection?'standby':'offline'),current:this.current,queue:this.queue.snapshot().map(x=>({...x,votes:x.votes?.length||0})),progress:this.progress(),autoEnabled:this.autoEnabled,alwaysOn:this.alwaysOn,loopTrack:this.loopTrack,stats:this.stats,waveform:this.waveform};}
  snapshot(){
    const song=x=>x?displayTrack(this,{id:x.id,url:x.url,title:x.title,artist:x.artist,coverUrl:x.coverUrl||null,duration:x.duration||null,requestedBy:x.requestedBy||null,auto:!!x.auto,votes:x.votes?.length||0,state:x.state||'ready',provider:x.provider,private:x.private===true}):null;
    return {version:'10.0.3',fightClubActive:Boolean(this.fightClub?.active),connected:!!this.connection,status:this.current?(this.player.state.status==='paused'?'paused':'playing'):(this.connection?'standby':'offline'),current:song(this.current),queue:this.queue.snapshot().map(song),progress:this.progress(),layout:this.layout,theme:this.theme,volume:this.volume,autoEnabled:this.autoEnabled,autoMode:this.autoMode,autoMood:this.autoMood,spotlightArtist:this.spotlightArtist,jingleUrl:this.isPrivateSong(this.jingleUrl)?null:this.jingleUrl,loopTrack:this.loopTrack,alwaysOn:this.alwaysOn,audioSettings:this.audioSettings,audioHealth:this.sampleAudioHealth(),voiceBitrateCap:this.voiceBitrateCap(),waveform:this.waveform,stats:{...this.stats,libraryTracks:Object.keys(this.library.tracks).length,creators:this.library.creators().length,queue:this.queue.length},library:this.library.find('',100).map(t=>displayTrack(this,t)),playlists:this.library.playlistNames().map(name=>({name,count:this.library.getPlaylist(name).length,tracks:this.library.getPlaylist(name).slice(0,100).map(t=>displayTrack(this,t))})),creators:this.library.creators(),recent:this.played.slice(0,15).map(t=>displayTrack(this,t)),panelPage:this.panelPage};
  }
  setAudioSettings(patch) {
    const input={...this.audioSettings,...patch};
    if(patch.eq&&!Object.hasOwn(patch,'preset'))input.preset='custom';
    if(['bass','treble','subBass'].some(k=>Object.hasOwn(patch,k))&&!Object.hasOwn(patch,'preset'))input.preset='custom';
    this.audioSettings=validateAudioSettings(input);
    if(!this.audioSettings.prefetch)this.discardPrefetch();
    this.dsp?.update(this.audioSettings);
    this.applyBitrate();
    this.changed();return this.audioSettings;
  }
  /** If a next track is known, resolve its Suno audio while the current song is playing. */
  async prefetchUpcoming() {
    if (!this.audioSettings.prefetch || this.crossfadeNext) {this.discardPrefetch();return;}
    const next=this.queue.peek();
    if (!next || next.state!=='ready' || next.provider!=='suno') {this.discardPrefetch();return;}
    if (this.prefetchJob?.id===next.id&&this.prefetchJob.url===next.url) return;
    this.discardPrefetch();
    this.prefetchJob=createPrefetchJob(next,(snapshot,signal)=>this.acquireSource(snapshot,signal),e=>console.warn('[PREFETCH]',e.message));
  }
  discardPrefetch() {
    const job=this.prefetchJob;this.prefetchJob=null;discardPrefetchJob(job);
  }
  async acquireSource(song,signal) {
    const registered=lookupRegisteredSong(this.registered, song.url);
    if (registered?.localPath) return {file:registered.localPath,cleanup:null};
    if (song.provider==='suno') {
      if(!song.playback){const fresh=await this.resolvePlayable(song.url);Object.assign(song,fresh);}
      if(song.playback==='mango'){const asset=await prepareAuthorizedSuno(song.clipId,{signal});const covers=artworkCandidates(asset.clip,{}, {},song.clipId);song.coverCandidates=[...new Set([...covers,...(song.coverCandidates||[])])];song.coverUrl=covers[0]||song.coverUrl;song.coverAnimationUrl=coverAnimationFromClip(asset.clip)||song.coverAnimationUrl;delete asset.clip;return asset;}
      if(song.mediaUrl)return {file:song.mediaUrl,cleanup:null};
    }
    if(song.provider==='youtube')return await getYouTubeStreamAsset(song.url);
    if(song.mediaUrl)return {file:song.mediaUrl,cleanup:null};
    throw Error('No accessible media source was provided.');
  }
  switchCrossfade(){
    if(!this.crossfadeNext||this.crossfadeSwitched||!this.current)return;
    this.accountPlaybackSeconds();
    if(this.crossfadeSwitchTimer){clearInterval(this.crossfadeSwitchTimer);this.crossfadeSwitchTimer=null;}
    this.crossfadeSwitched=true;this.current=this.crossfadeNext;
    this.currentStartedAt=Date.now();this.recordPlay(this.current);this.liveStudio?.onTrack(this.current);this.changed();
  }
  changed() {
    if (!this.persistTimer) this.persistTimer = setTimeout(() => { this.persistTimer = null; this.persist(); }, 500);
    // Burst of queue/player events are coalesced into one Discord edit.
    if (!this.panelTimer) this.panelTimer = setTimeout(() => { this.panelTimer = null; void this.updatePanel(); }, 650);
  }
  persist() {
    try {
      fs.mkdirSync(path.dirname(this.dataFile), { recursive: true });
      const list = [...(this.current ? [this.current] : []), ...(this.crossfadeNext&&!this.crossfadeSwitched?[this.crossfadeNext]:[]), ...this.queue.snapshot()].filter(x => x.state === 'ready' && !x.auto);
      const data = JSON.stringify({ voiceChannelId: this.voiceChannelId, textChannelId: this.textChannelId, panelMessageId: this.panelMessageId, uiVersion: 7, queue: list, autoEnabled: this.autoEnabled, loopTrack:this.loopTrack, alwaysOn:this.alwaysOn, likes:this.likes, likeEvents:this.likeEvents, vibeReactions:this.vibeReactions, likedTracks:this.likedTracks, privateSongUrls:[...this.privateSongUrls], played:this.played, history: this.history, registered: this.registered.snapshot(), settings: this.settings, queueThumbnails:this.queueThumbnails, theme: this.theme, layout: this.layout, coverMode:this.coverMode, audioSettings: this.audioSettings, library:this.library.snapshot(), autoMode:this.autoMode, autoMood:this.autoMood, spotlightArtist:this.spotlightArtist, jingleUrl:this.jingleUrl, jingleEvery:this.jingleEvery, lastJingleAt:this.lastJingleAt, stats:this.stats, volume:this.volume });
      fs.writeFileSync(this.dataFile + '.tmp', data, { mode: 0o600 });
      fs.renameSync(this.dataFile + '.tmp', this.dataFile);
    } catch (e) { console.error('[SAVE]', e.message); }
  }
  async connect(channel) {
    if (!channel?.isVoiceBased?.()) throw Error('Join a voice channel to start the radio.');
    if (this.connecting) { await this.connecting; if (this.connection?.joinConfig.channelId === channel.id) return; }
    if (this.connection && this.connection.state.status !== VoiceConnectionStatus.Destroyed) {
      if (this.connection.joinConfig.channelId !== channel.id) throw Error('Radio is already playing in another voice channel.');
      return;
    }
    this.voiceBitrateHint=Number(channel.bitrate)||96000;
    this.connecting = (async () => {
      const conn = joinVoiceChannel({ guildId: this.guild.id, channelId: channel.id, adapterCreator: this.guild.voiceAdapterCreator, selfDeaf: true });
      this.connection = conn;
      conn.subscribe(this.player);
      conn.on('error', e => console.error('[VOICE]', e.message));
      conn.on(VoiceConnectionStatus.Disconnected, async () => {
        try { await Promise.race([entersState(conn, VoiceConnectionStatus.Signalling, 5000), entersState(conn, VoiceConnectionStatus.Connecting, 5000)]); }
        catch { if (this.connection === conn) this.scheduleVoiceRecovery(conn); }
      });
      try { await entersState(conn, VoiceConnectionStatus.Ready, 30000); }
      catch { this.disconnect(false); throw Error('Could not connect to voice. Check Connect and Speak permissions.'); }
      this.voiceRetryCount=0;this.voiceChannelId = channel.id; this.changed(); this.pump();
    })();
    try { await this.connecting; } finally { this.connecting = null; }
  }
  scheduleVoiceRecovery(conn) {
    if (this.connection!==conn)return;
    if(this.voiceRetryCount>=3){console.warn('[VOICE] Recovery failed after 3 attempts');this.disconnect(false);return;}
    const delay=[2000,5000,12000][this.voiceRetryCount++];
    setTimeout(async()=>{if(this.connection!==conn)return;try{await this.restartRadio();}catch(e){console.warn('[VOICE RETRY]',e.message);this.scheduleVoiceRecovery(this.connection);}},delay).unref?.();
  }
  async submit(raw, userId, voiceChannel, textChannelId, {privateSong=false}={}) {
    if(this.fightClub?.active)throw Error('Fight Club is live. Radio requests are temporarily locked.');
    if (!this.connection && !voiceChannel) throw Error('Join a Discord voice channel to request the first song.');
    const { url, provider } = parseTrackUrl(raw);
    if (provider === 'youtube' && process.env.YOUTUBE_ENABLED !== 'true') throw Error('YouTube is currently disabled. The server owner can enable YOUTUBE_ENABLED after reviewing YouTube platform rules.');
    this.textChannelId ||= textChannelId;
    // Private flag is set BEFORE the pending queue slot becomes visible.
    this.queue.assertCanAdd(userId);
    if(this.queue.length>=this.queue.max)throw Error('The queue is full (150 tracks).');
    if(privateSong)this.markSongPrivate(url);
    const pending = this.queue.addPending(url, userId, provider, {privateSong:this.isPrivateSong(url)});
    try {
      const [song] = await Promise.all([this.resolvePlayable(url), voiceChannel && !this.connection ? this.connect(voiceChannel) : Promise.resolve()]);
      song.private=this.isPrivateSong(song);
      const ready = this.queue.fulfil(pending.id, song);
      if (ready) this.remember(ready);
      this.pump();
      return { ready, position: this.queue.rows.findIndex(x => x.id === pending.id) + 1 };
    } catch (err) {
      this.markFailure({ url, provider, title: 'Link lookup failed' }, err.message);
      this.queue.reject(pending.id);
      this.pump();
      throw err;
    }
  }
  async resolvePlayable(raw) {
    const registered = lookupRegisteredSong(this.registered, raw);
    const track = registered || await resolveTrack(raw);
    // Reuse video metadata from the original resolve; optional artwork is independent.
    if(track.provider==='suno'){const saved=sunoArtworkUrl(this.library.tracks[track.url]?.coverUrl);track.coverUrl=sunoArtworkUrl(track.coverUrl)||saved;track.coverCandidates=[...new Set([track.coverUrl,...(track.coverCandidates||[]),saved].filter(Boolean))];}
    return track;
  }
  async registerUpload({ url, attachment, title, artist, ownerId, confirmedRights }) {
    const result = await this.registered.register({url,attachment,title,artist,ownerId,confirmedRights});
    this.changed();
    // This link will now work with ordinary /play, as well as AUTO replay.
    this.remember(result);
    return result;
  }
  async unregisterUpload(url, ownerId, admin) {
    const canonical = parseTrackUrl(url).url;
    const used = [this.current, ...this.queue.snapshot()].some(x => x?.url === canonical);
    const result = await this.registered.unregister(url, ownerId, admin, used);
    this.history = this.history.filter(x => x.url !== result.url);
    this.changed();
    return result;
  }
  isPrivateSong(track){return isPrivateSong(this,track);}
  markSongPrivate(url){
    const {url:canonical}=parseTrackUrl(url);
    this.privateSongUrls.add(canonical);
    if(this.library?.tracks?.[canonical])this.library.tracks[canonical].private=true;
    if(this.likedTracks?.[canonical])this.likedTracks[canonical].private=true;
    if(this.current?.url===canonical)this.current.private=true;
    if(this.crossfadeNext?.url===canonical)this.crossfadeNext.private=true;
    for(const t of this.queue?.rows||[])if(t.url===canonical)t.private=true;
    for(const t of this.history||[])if(t.url===canonical)t.private=true;
    for(const t of this.played||[])if(t.url===canonical)t.private=true;
    this.changed();
  }
  remember(track) {
    if (!track?.url || !['youtube','suno'].includes(track.provider)) return;
    this.history = this.history.filter(s => s.url !== track.url);
    const { url, provider, title, artist, coverUrl, duration, mediaUrl } = track;
    this.history.push({ url, provider, title, artist, coverUrl, duration, private:this.isPrivateSong(track), ...(provider === 'suno' && mediaUrl ? { mediaUrl } : {}) });
    this.history = this.history.slice(-200);
    this.library.remember({...track,private:this.isPrivateSong(track)});
    this.changed();
  }
  setAutoMode(mode){if(!['smart','random','discover','favorites'].includes(mode))throw Error('Unknown AUTO DJ mode.');this.autoMode=mode;this.changed();return mode;}
  setAutoMood(mood){
    if(!['all','heavy','industrial','melodic','chill'].includes(mood))throw Error('Choose all, heavy, industrial, melodic or chill.');
    this.autoMood=mood;this.changed();return mood;
  }
  setSpotlight(artist){
    const name=String(artist||'').trim();
    if(name&&!Object.values(this.library.tracks).some(t=>t.artist?.toLowerCase()===name.toLowerCase()))throw Error('Creator not in the shared library.');
    this.spotlightArtist=name?Object.values(this.library.tracks).find(t=>t.artist?.toLowerCase()===name.toLowerCase())?.artist:'';
    this.changed();return this.spotlightArtist;
  }
  setJingle(url,every=6){
    if(!url){this.jingleUrl='';this.changed();return '';}
    const {url:canonical,provider}=parseTrackUrl(url);
    const libraryTrack=this.library.tracks[canonical];
    if(provider!=='suno'||!libraryTrack)throw Error('Choose a Suno track already in the radio library (/play it first).');
    if(!Number.isFinite(libraryTrack.duration)||libraryTrack.duration<2||libraryTrack.duration>45)throw Error('Station-ident audio must be a short Suno clip with a known duration of 2–45 seconds.');
    if(!Number.isSafeInteger(every)||every<3||every>20)throw Error('Station ident frequency must be between 3 and 20 tracks.');
    this.jingleUrl=canonical;this.jingleEvery=every;this.lastJingleAt=this.stats.tracks;this.changed();return canonical;
  }
  toggleDrawer(drawer){
    if(!['queue','reorder','top20','autoStatus','settings','community','appearance','dj','audiolab','library','failures'].includes(drawer))throw Error('Unknown player drawer.');
    const opening=this.panelDrawer!==drawer;
    this.panelDrawer=opening?drawer:'closed';
    if(opening&&drawer==='queue')this.queuePanelPage=0;
    if(opening&&drawer==='top20')this.topPanelPage=0;
    if(opening&&drawer==='reorder'){
      this.reorderPanelPage=0;
      this.panelSelectedId=this.queue.snapshot()[0]?.id??null;
    }
    this.changed();return this.panelDrawer;
  }
  setQueuePanelPage(page){
    const size=this.queueThumbnails?4:6;
    const pages=Math.max(1,Math.ceil(this.queue.length/size));
    this.queuePanelPage=Math.max(0,Math.min(pages-1,Math.floor(Number(page)||0)));
    this.changed();return this.queuePanelPage;
  }
  setReorderPanelPage(page){
    const pages=Math.max(1,Math.ceil(this.queue.length/8));
    this.reorderPanelPage=Math.max(0,Math.min(pages-1,Math.floor(Number(page)||0)));
    this.panelSelectedId=this.queue.snapshot()[this.reorderPanelPage*8]?.id??null;
    this.changed();return this.reorderPanelPage;
  }
  setTopPanelPage(page){
    this.topPanelPage=Math.max(0,Math.min(1,Math.floor(Number(page)||0)));
    this.changed();return this.topPanelPage;
  }
  selectQueueSong(id){
    if(id===0){if(!this.current)throw Error('There is no song playing to select.');this.panelSelectedId=0;this.changed();return 0;}
    const ix=this.queue.snapshot().findIndex(x=>x.id===id);
    if(ix<0)throw Error('This track has already left the queue.');
    this.reorderPanelPage=Math.floor(ix/8);this.panelSelectedId=id;this.changed();return id;
  }
  setQueueThumbnails(on){
    this.queueThumbnails=Boolean(on);
    this.queuePanelPage=0;
    this.changed();return this.queueThumbnails;
  }
  async replaceQueued(id,url,userId,canManage=false){
    const {url:canonical,provider}=parseTrackUrl(url);
    if(provider==='youtube'&&process.env.YOUTUBE_ENABLED!=='true')throw Error('YouTube playback is disabled.');
    const old=this.queue.rows.find(t=>t.id===id);
    const retainPrivate=Boolean(old&&this.isPrivateSong(old));
    const ticket=this.queue.beginReplace(id,userId,canManage);
    try{
      const song=await this.resolvePlayable(canonical);
      if(retainPrivate)this.markSongPrivate(canonical);
      song.private=this.isPrivateSong(song);
      const updated=this.queue.finishReplace(id,ticket,song);
      if(!updated)throw Error('This song was moved into playback, removed or replaced by another request while resolving.');
      this.remember(updated);
      this.invalidatePrefetch();
      this.pump();
      return updated;
    }catch(e){this.queue.cancelReplace(id,ticket);throw e;}
  }

  setAuto(enabled) { this.autoEnabled = Boolean(enabled); this.changed(); if (this.autoEnabled) this.pump(); return this.autoEnabled; }
  toggleLoop(){this.loopTrack=!this.loopTrack;this.changed();return this.loopTrack;}
  setAlwaysOn(enabled){this.alwaysOn=Boolean(enabled);this.changed();if(!this.alwaysOn&&!this.current&&!this.queue.length)this.scheduleIdleDisconnect();else this.cancelIdleDisconnect();return this.alwaysOn;}
  toggleAlwaysOn(){return this.setAlwaysOn(!this.alwaysOn);}
  invalidatePrefetch(){this.discardPrefetch(); if(this.current)void this.prefetchUpcoming();}
  /** One permanent like per listener/song. Shared public heart, private feedback. */
  like(userId,rawUrl=this.current?.url){
    const result=addSongLike(this.likes,userId,rawUrl,[this.current,...this.queue.snapshot()]);
    if(result.added){
      addLikeEvent(this.likeEvents,result.url,userId);
      const track=[this.current,...this.queue.snapshot()].find(t=>t?.url===result.url);
      if(track)this.likedTracks[result.url]={url:result.url,title:track.title,artist:track.artist,provider:track.provider,coverUrl:track.coverUrl||null,private:this.isPrivateSong(track),lastPlayed:Date.now()};
      this.changed();
    }
    return result;
  }
  react(userId,rawUrl,kind){
    if(!this.current||this.current.url!==rawUrl)throw Error('That track is no longer playing. Use the new Vibe button.');
    const result=reactToSong(this.vibeReactions,userId,rawUrl,kind);
    this.changed();return result;
  }
  hasLiked(userId,url){return hasSongLike(this.likes,userId,url);}
  cancelIdleDisconnect(){if(this.idleDisconnectTimer){clearTimeout(this.idleDisconnectTimer);this.idleDisconnectTimer=null;}}
  scheduleIdleDisconnect(){
    if(this.alwaysOn||this.autoEnabled||this.current||this.queue.length||!this.connection||this.idleDisconnectTimer)return;
    this.idleDisconnectTimer=setTimeout(()=>{this.idleDisconnectTimer=null;if(!this.alwaysOn&&!this.autoEnabled&&!this.current&&!this.queue.length)this.disconnect(false);},5*60*1000);
    this.idleDisconnectTimer.unref?.();
  }
  updateSetting(key) {
    if (!(key in DEFAULT_VISIBILITY)) throw Error('Unknown display setting.');
    this.settings[key] = !this.settings[key]; this.changed();
    return this.settings[key];
  }
  setLayout(layout) { if (!['minimal','expanded'].includes(layout)) throw Error('Unknown player layout.'); this.layout = layout; this.changed(); return layout; }
  setCoverMode(mode){
    if(!['off','thumbnail','large'].includes(mode))throw Error('Choose Off, Thumbnail or Large artwork.');
    this.coverMode=mode;this.settings.cover=mode!=='off';if(mode==='off'){this.panelAnimationAbort?.abort();this.panelAnimation=null;}else if(this.current)this.preparePanelAnimation(this.current);this.changed();return mode;
  }
  setTheme(theme) { if (!Object.hasOwn(THEMES, theme)) throw Error('Unknown player theme.'); this.theme = theme; this.changed(); return this.theme; }
  setPage(next) { this.panelPage = Math.max(0, Math.min(pageCount(this.queue.length) - 1, next)); this.changed(); }
  shuffle() { this.queue.shuffle(); this.panelPage = 0; this.changed(); }
  vote(id,userId){return this.queue.vote(id,userId);}
  markFailure(song, reason) {
    if (!song?.url) return;
    const category = song.provider === 'youtube' ? 'youtube' : 'suno';
    const safe = String(reason || 'Playback could not start').replace(/[\r\n\t]/g,' ').slice(0,180);
    this.recentFailures.unshift({at:Date.now(), provider:category, title:String(song.title||'Untitled').slice(0,90), reason:safe});
    this.recentFailures = this.recentFailures.slice(0,15);
    // AUTO should not repeatedly replay a known failing link.
    this.failedUntil.set(song.url, Date.now() + 10*60*1000);
    if (this.failedUntil.size > 220) {
      for (const [key,until] of this.failedUntil) if (until <= Date.now()) this.failedUntil.delete(key);
      while (this.failedUntil.size > 200) this.failedUntil.delete(this.failedUntil.keys().next().value);
    }
  }
  async autoPick() {
    if(this.fightClub?.active)return;
    if (this.autoPending || !this.autoEnabled || this.current || this.queue.length || !this.connection || Date.now() < this.autoCooldownUntil) return;
    this.autoPending=true;
    try{
      // Look for a different playable track immediately rather than waiting a minute after every 404.
      // Bound each selection cycle so a completely broken library cannot create a hot loop.
      for(let attempts=0;attempts<7;attempts++){
        if(this.fightClub?.active||!this.autoEnabled||this.current||this.queue.length||!this.connection)return;
        const blocked=new Set([...this.failedUntil].filter(([,until])=>until>Date.now()).map(([url])=>url));
        const dueJingle=this.jingleUrl&&this.library.tracks[this.jingleUrl]&&this.stats.tracks-this.lastJingleAt>=this.jingleEvery&&!blocked.has(this.jingleUrl);
        const selected=dueJingle?this.library.tracks[this.jingleUrl]:this.library.pick(this.autoMode,{blocked,recent:this.played,likes:this.likes,mood:this.autoMood});
        if(!selected){this.autoCooldownUntil = Date.now() + 60000;return;}
        try{
          const song=await this.resolvePlayable(selected.url);
          song.private=this.isPrivateSong(song);
          if(this.fightClub?.active||!this.autoEnabled||this.current||this.queue.length||!this.connection)return;
          this.autoLastUrl=song.url;
          this.current={...song,id:0,requestedBy:'AUTO',state:'ready',auto:true,jingle:Boolean(dueJingle)};
          this.currentStartedAt=null;
          await this.startCurrent();
          if(this.current)return;
        }catch(e){
          this.markFailure(selected, e.message);
          console.warn('[AUTO]',e.message); // Discord channel remains silent.
        }
      }
      // If multiple tracks fail in one round, pause briefly instead of burning resources.
      this.autoCooldownUntil = Date.now() + 15000;
    }finally{
      this.autoPending=false;
      if(!this.current&&this.autoEnabled&&this.connection){
        const delay=Math.max(200,Math.min(15000,this.autoCooldownUntil-Date.now()));
        setTimeout(()=>this.pump(),delay).unref?.();
      }
    }
  }
  pump() {
    if(this.fightClub?.active)return;
    if(this.current||this.queue.length||this.autoEnabled)this.cancelIdleDisconnect();
    if (this.current || !this.connection || this.connection.state.status !== VoiceConnectionStatus.Ready) return;
    const song = this.queue.takeReady();
    if (!song) { void this.autoPick(); this.scheduleIdleDisconnect(); this.changed(); return; }
    this.current = song;
    this.currentStartedAt = null;
    void this.startCurrent();
  }
  async startCurrent() {
    const song=this.current;if(!song)return;
    const sourceStart=Date.now();
    const abort=new AbortController();this.playbackAbort=abort;
    let first=null,second=null;
    try {
      const job=this.prefetchJob;
      if(job?.id===song.id && job.url===song.url){
        this.prefetchJob=null;first=await claimPrefetchJob(job,abort.signal);
        if(first&&!abort.signal.aborted&&this.current===song){for(const key of ['coverUrl','coverCandidates','coverAnimationUrl','clipId','playback','mediaUrl','videoUrl','duration'])if(job.snapshot[key]!=null||key==='coverAnimationUrl'&&Object.hasOwn(job.snapshot,key))song[key]=job.snapshot[key];}
      } else this.discardPrefetch();
      if(abort.signal.aborted||this.current!==song){await first?.cleanup?.();return;}
      if(!first)first=await this.acquireSource(song,abort.signal);
      if(this.current!==song||!this.connection||abort.signal.aborted){await first.cleanup?.();return;}
      this.sunoTemps=[first];
      // Crossfade pairs only when both songs have reliable durations.
      const next=this.queue.peek();const secs=this.audioSettings.crossfadeSeconds;
      if(secs>0 && !this.loopTrack && song.duration>secs+12 && next?.state==='ready' && next.duration>secs+12 && !next.auto) {
        const nextUrl=next.url;const nextSnapshot={...next};
        try {second=await this.acquireSource(nextSnapshot,abort.signal);}catch(e){console.warn('[CROSSFADE] Next track unavailable; playing current normally:',e.message);}
        if(second && this.current===song && !abort.signal.aborted && this.queue.peek()===next&&next.url===nextUrl){
          this.sunoTemps.push(second);
          this.crossfadeNext=this.queue.takeReady();
          for(const key of ['coverUrl','coverCandidates','coverAnimationUrl','clipId','playback','mediaUrl','videoUrl','duration'])if(nextSnapshot[key]!=null||key==='coverAnimationUrl'&&Object.hasOwn(nextSnapshot,key))this.crossfadeNext[key]=nextSnapshot[key];
          this.crossfadeSwitched=false;
          this.crossfadeStartOffset=Math.max(0,song.duration-secs);
        } else if(second){await second.cleanup?.();second=null;}
      }
      if(this.current!==song||!this.connection||abort.signal.aborted)return;
      const args=withYouTubeHttpHeaders(ffmpegPcmArgs(first.file,{second:this.crossfadeNext?second?.file:null,leveling:this.audioSettings.leveling,crossfadeSeconds:this.crossfadeNext?secs:0,seekSeconds:this.seekRequest}),[first,this.crossfadeNext?second:null]);
      this.seekRequest=0;
      const proc=spawn('ffmpeg',args,{stdio:['ignore','pipe','pipe'],windowsHide:true});
      this.ffmpeg=proc;let stderr='';
      proc.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString()).slice(-900);});
      proc.once('error',err=>{console.error('[FFMPEG]',err);if(this.ffmpeg===proc)this.finish('Unable to launch FFmpeg.');});
      proc.once('close',code=>{
        if(this.ffmpeg!==proc)return;
        if(code!==0&&code!==null){console.error(`[FFMPEG] ${song.title} exit=${code}: ${song.provider==='youtube'?redactProviderError(stderr):stderr}`);this.finish('Media stream failed; skipping.');}
      });
      // FFmpeg produces 48 kHz stereo PCM. Accumulate decoded audio BEFORE
      // handing it to the Discord Opus encoder to avoid starving its first frames.
      const started=Date.now();
      const sourceMs=started-sourceStart;
      const tap=new WaveformTap(values=>{this.waveform=values;},{onSpectrum:process.env.LIVE_STUDIO_ENABLED==='true'?values=>{this.spectrum=values;}:null,spectrumActive:()=>Boolean(this.liveStudio?.show)});
      const dsp=new LiveAudioDSP(this.audioSettings,this.liveTalk?Math.min(this.volume,.18):this.volume);
      const prebuffer=new PcmPrebuffer(this.audioSettings.bufferMs);
      this.dsp=dsp;this.prebuffer=prebuffer;
      const stream=proc.stdout.pipe(dsp).pipe(tap).pipe(prebuffer);
      dsp.on('error',e=>{console.error('[DSP]',e.message);if(this.current===song)this.finish('Audio processing failed.');});
      tap.on('error',e=>{console.error('[WAVEFORM]',e.message);if(this.current===song)this.finish('Audio waveform processing failed.');});
      prebuffer.on('error',e=>{console.error('[PREBUFFER]',e.message);if(this.current===song)this.finish('Audio buffering failed.');});
      await waitForPcmPrebuffer(stream,{signal:abort.signal,timeoutMs:15000});
      if(this.current!==song||abort.signal.aborted||!this.connection)return;
      const resource=createAudioResource(stream,{inputType:StreamType.Raw,metadata:song,inlineVolume:false});
      this.resource=resource;
      this.applyBitrate();
      this.audioHealth.pcmWaitMs=Date.now()-started;
      this.audioHealth.sourceMs=sourceMs;
      this.audioHealth.lastStartMs=Date.now()-sourceStart;
      this.audioHealth.prebufferMs=this.audioSettings.bufferMs;
      this.audioHealth.events++;
      this.audioHealth.maxMissedFrames=0;this.audioHealth.starvationSamples=0;
      console.log(`[AUDIO START] ${song.title} ready in ${this.audioHealth.lastStartMs}ms (source ${sourceMs}ms + PCM ${this.audioHealth.pcmWaitMs}ms), buffer ${this.audioSettings.bufferMs}ms, Opus ${Math.round(this.audioHealth.bitrate/1000)}kbps`);
      this.player.play(resource);
      this.watchdog=setTimeout(()=>{if(this.current===song&&!this.currentStartedAt)this.finish('Audio stream timed out; skipping.');},40000);
      this.changed();
    }catch(e){
      if(this.current===song&&!abort.signal.aborted){console.error('[PLAY]',e);this.finish(`Couldn't start playback: ${e.message}`);}
      else {await first?.cleanup?.();await second?.cleanup?.();}
    }
  }
  finish(message = null, {repeat=true}={}) {
    if (!this.current) return;
    const ended = this.current;
    this.accountPlaybackSeconds();
    const replay=this.loopTrack&&repeat&&!message&&this.connection;
    this.current = null;
    this.artworkAbort?.abort();this.artworkAbort=null;this.panelArtwork=null;
    this.panelAnimationAbort?.abort();
    this.panelAnimationAbort=null;
    this.panelAnimation=null;
    this.currentStartedAt = null;
    this.seekOffset=0;this.seekRequest=0;this.resource=null;this.audioHealth.encoderMode='pending';this.audioHealth.encoderVerified=false;this.dsp=null;this.prebuffer=null;this.waveform=Array(64).fill(0);this.spectrum=Array(64).fill(0);
    if (this.playbackAbort) { this.playbackAbort.abort(); this.playbackAbort = null; }
    if(this.crossfadeSwitchTimer){clearInterval(this.crossfadeSwitchTimer);this.crossfadeSwitchTimer=null;}
    if(this.crossfadeNext&&!this.crossfadeSwitched){
      this.queue.rows.unshift({...this.crossfadeNext,state:'ready'});
    }
    this.crossfadeNext=null;this.crossfadeSwitched=false;this.crossfadeStartOffset=0;
    for(const temp of this.sunoTemps.splice(0))if(temp.cleanup)void temp.cleanup().catch(e=>console.warn('[TEMP CLEANUP]',e.message));
    if (this.watchdog) clearTimeout(this.watchdog);
    this.watchdog = null;
    if (!this.queue.peek() || this.prefetchJob?.id!==this.queue.peek()?.id)this.discardPrefetch();
    if (this.ffmpeg) { const proc = this.ffmpeg; this.ffmpeg = null; if (proc.exitCode === null && !proc.killed) proc.kill('SIGKILL'); }
    if (this.player.state.status !== AudioPlayerStatus.Idle) this.player.stop(true);
    if(replay)this.queue.rows.unshift({...ended,state:'ready'});
    this.changed();
    if (message) {
      this.markFailure(ended, message);
      // AUTO playback failures are silent in chat; manually queued song failures still notify.
      if (!ended.auto) void this.notify(`${message} ${this.isPrivateSong(ended)?ended.title:`[${ended.title}](${ended.url})`}\n⏭️ Continuing with the next queued song.`);
    }
    queueMicrotask(() => this.pump());
  }
  skip() { if (!this.current) throw Error('Nothing is currently playing.'); this.finish(null,{repeat:false}); }
  skipFor(userId,isStaff=false) {
    assertCanSkip(this.current,userId,isStaff);
    this.skip();
  }
  pause() { if (!this.current) throw Error('Nothing is playing.'); this.player.pause();if(!this.pauseStatStartedAt)this.pauseStatStartedAt=Date.now(); this.changed(); }
  resume() { if (this.player.state.status === AudioPlayerStatus.Paused){this.player.unpause();if(this.pauseStatStartedAt)this.pausedStatMs+=Date.now()-this.pauseStatStartedAt;this.pauseStatStartedAt=0;} else this.pump(); this.changed(); }
  disconnect(clearQueue = true) {
    this.cancelIdleDisconnect();
    const c = this.connection; this.connection = null;
    this.finish(null,{repeat:false}); this.player.stop(true);
    if (c) { try { c.destroy(); } catch { /* already closed */ } }
    this.discardPrefetch();
    if (clearQueue) { this.queue.rows = []; }
    this.voiceChannelId = clearQueue ? null : this.voiceChannelId;
    this.changed();
  }
  /** Soft restart: preserves upcoming requests and starts current track again. */
  async restartRadio() {
    const id = this.connection?.joinConfig.channelId || this.voiceChannelId;
    if (!id) throw Error('Radio is not connected to a voice channel. Join voice and use /play first.');
    const channel = await this.guild.channels.fetch(id);
    if (!channel?.isVoiceBased?.()) throw Error('Saved radio voice channel is unavailable.');
    const previous = this.current ? { ...this.current, state: 'ready' } : null;
    // Disconnect stops FFmpeg and the voice connection without clearing the queue.
    this.disconnect(false);
    if (previous) this.queue.rows.unshift(previous);
    this.changed();
    await this.connect(channel);
    this.pump();
    return channel;
  }
  async bringPanel(channelId, { cooldownMs = 45000, showMainPlayer = false } = {}) {
    if (!channelId) throw Error('Use View Player inside a text channel.');
    if (this.bringInProgress) throw Error('The player is already moving. Try again in a moment.');
    if (Date.now() - this.lastBringAt < cooldownMs) throw Error('The player was just moved. Try again in a few seconds.');
    this.bringInProgress = true;
    try {
      // A track change can briefly be editing the panel when View Player is clicked.
      // Wait for that edit instead of failing the button immediately.
      const until = Date.now() + 5000;
      while (this.panelBusy && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 100));
      if (this.panelBusy) throw Error('The player is busy updating. Try again in a moment.');
      // Fetch the old message before switching channels, to delete its old copy.
      if (!this.panelMessage && this.panelMessageId && this.textChannelId) {
        try { const oldChannel = await this.guild.channels.fetch(this.textChannelId); this.panelMessage = await oldChannel?.messages?.fetch(this.panelMessageId); }
        catch { this.panelMessageId = null; }
      }
      const previousChannel = this.textChannelId;
      const previousDrawer = this.panelDrawer;
      this.textChannelId = channelId;
      if (showMainPlayer) this.panelDrawer = 'closed';
      try { await this.updatePanel({ move: true, strict: true }); }
      catch (e) { this.textChannelId = previousChannel; this.panelDrawer = previousDrawer; throw e; }
      if (!this.panelMessage || this.panelMessage.channelId !== channelId)
        throw Error('Unable to post the player here. Check Send Messages and Embed Links permissions.');
      this.lastBringAt = Date.now();
      return this.panelMessage.url;
    } finally {
      this.bringInProgress = false;
    }
  }
  async autoRestore() {
    if (!this.voiceChannelId || this.config.autoRejoin === false) return;
    try { const channel = await this.guild.channels.fetch(this.voiceChannelId); if (channel?.isVoiceBased?.()) await this.connect(channel); }
    catch (e) { console.warn('[RESTORE]', e.message); }
  }
  progress(precise=false) {
    if (!this.current) return 0;
    const total=(this.player.state.resource?.playbackDuration||0)/1000;
    const seconds=Math.max(0,this.crossfadeSwitched?total-this.crossfadeStartOffset:this.seekOffset+total);
    return precise?seconds:Math.floor(seconds);
  }
  async sendNowPlaying(track) {
    // Do not announce a song that was already skipped while awaiting the API.
    if (!this.textChannelId || this.current !== track) return;
    const channelId = this.textChannelId;
    const ch = await this.guild.channels.fetch(channelId);
    if (!ch?.isTextBased?.() || this.current !== track) return;
    const art=await this.preparePanelArtwork(track);
    if(this.current!==track||this.textChannelId!==channelId)return;
    const publicTrack={...track,private:this.isPrivateSong(track)};
    try{await ch.send(nowPlayingMessage(publicTrack,this.theme,art));}
    catch(e){if(!art)throw e;console.warn('[ARTWORK] Announcement attachment rejected; using remote cover');if(this.current===track)await ch.send(nowPlayingMessage(publicTrack,this.theme));}
  }
  async notify(text) {
    if (!this.textChannelId) return;
    try { const ch = await this.guild.channels.fetch(this.textChannelId); await ch?.send?.({ content: '⚠️ ' + text, allowedMentions: { parse: [] } }); }
    catch (e) { console.warn('[NOTICE]', e.message); }
  }
  /** Native Discord embeds: update text fields and buttons, never upload a PNG. */
  async updatePanel({move=false,strict=false}={}) {
    if(this.panelBusy){this.panelAgain=true;return;}
    if(!this.textChannelId)return;
    this.panelBusy=true;
    try{
      const ch=await this.guild.channels.fetch(this.textChannelId);
      if(!ch?.isTextBased?.())throw Error('Player channel is not a text channel.');
      if(!this.panelMessage && this.panelMessageId){
        try{this.panelMessage=await ch.messages.fetch(this.panelMessageId);}
        catch{this.panelMessageId=null;}
      }
      const old=this.panelMessage;
      const isNewV2=Boolean(old?.flags?.has(MessageFlags.IsComponentsV2));
      const revision=this.panelRevision||0;
      const payload=panelMediaPayload(this,old,{move});
      if(revision!==(this.panelRevision||0)){this.panelAgain=true;return;}
      const fallBackFromMediaError=(error,attempted)=>{
        const name=attempted.files?.[0]?.name;if(!name)return false;
        console.warn('[PANEL MEDIA] Discord attachment rejected; falling back to remote artwork:',error.message);
        if(this.panelAnimation?.asset?.name===name)this.panelAnimation.uploadFailed=true;
        if(this.panelArtwork?.asset?.name===name)this.panelArtwork.uploadFailed=true;
        return true;
      };
      if(old&&!move&&isNewV2){
        try{this.panelMessage=await old.edit(payload);return;}
        catch(e){
          console.warn('[PANEL EDIT]',e.message);
          if(fallBackFromMediaError(e,payload)){
            try{this.panelMessage=await old.edit(panelMediaPayload(this,old,{move}));return;}
            catch(fallbackError){if(Number(fallbackError.code)!==10008)throw fallbackError;}
          }else if(Number(e.code)!==10008)throw e;
        }
      }
      // Existing classic embeds cannot be edited into Components V2.
      // Create a new native-components message, then remove the old one.
      let fresh;
      const newPayload=panelMediaPayload(this,null,{move:true});
      try{fresh=await ch.send(newPayload);}
      catch(e){
        if(!newPayload.files?.length)throw e;
        fallBackFromMediaError(e,newPayload);
        fresh=await ch.send(panelMediaPayload(this,null,{move:true}));
      }
      this.panelMessage=fresh;
      this.panelMessageId=fresh.id;
      this.persist();
      if(old?.id && old.id!==fresh.id){
        try{await old.delete();}catch(e){console.warn('[OLD PANEL DELETE]',e.message);}
      }
    }catch(e){console.warn('[PANEL]',e.message);if(move||strict)throw e;}
    finally{
      this.panelBusy=false;
      if(this.panelAgain){this.panelAgain=false;setTimeout(()=>void this.updatePanel(),800);}
    }
  }
  sampleAudioHealth(){
    const missed=Number(this.player.state?.missedFrames??0);
    if(Number.isFinite(missed))this.audioHealth.missedFrames=missed;
    const ping=this.connection?.ping||{};
    return {...this.audioHealth,...(this.dsp?.metrics()||{}),voiceWsPingMs:Number.isFinite(ping.ws)?ping.ws:null,voiceUdpPingMs:Number.isFinite(ping.udp)?ping.udp:null,live:!!this.current,connected:!!this.connection};
  }
  shutdown() { this.panelAnimationAbort?.abort(); this.eventLoopMonitor.disable();clearInterval(this.healthTimer);clearInterval(this.audioMonitor);if (this.panelTimer) clearTimeout(this.panelTimer);this.cancelIdleDisconnect(); if (this.persistTimer) clearTimeout(this.persistTimer); this.disconnect(false); this.persist(); }
}
