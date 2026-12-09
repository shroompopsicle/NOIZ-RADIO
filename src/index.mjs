import fs from 'node:fs';
import { LiveStudio, liveStudioEnabled, chatRequestsEnabled, canHost } from './live-studio.mjs';
import { FightClub, fightCommand } from './fight-club.mjs';
import { startStudioServer } from './studio-server.mjs';
import { ActivityType, ActionRowBuilder, Client, Events, GatewayIntentBits, MessageFlags, ModalBuilder, PermissionFlagsBits, Routes, SlashCommandBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { Station } from './station.mjs';
import { MANAGER_PREFIX, privateManager, managerView, actionQueue, positionModal, replaceManagerModal } from './queue-manager.mjs';
import { parseTrackUrl, parseSunoRequestUrl } from './links.mjs';
import { runYtdlp, resolveYouTube, getYouTubeStreamAsset, probeYouTubeAudio, classifyYouTubeFailure } from './youtube.mjs';
import { diagnoseSuno, formatSunoDiagnostic } from './diagnostics.mjs';
import { DISPLAY_OPTIONS, LAYOUT_OPTIONS, queuePage, safeText } from './view.mjs';
import { THEME_OPTIONS } from './themes.mjs';
import { validateAudioSettings } from './audio.mjs';
import { EQ_FREQUENCIES } from './audio-dsp.mjs';
import { isRadioStaff } from './staff-permissions.mjs';
import { songFingerprint } from './song-likes.mjs';
import { requireSelectedQueueTrack, requireModalQueueTrack } from './queue-selection.mjs';
import { updateInteractivePanel } from './panel-interaction.mjs';
import { VIEW_PLAYER_BUTTON_ID, NOW_PLAYING_LIKE_PREFIX } from './now-playing.mjs';
import { stateFor, openFor, privatePayload, changePage } from './private-views.mjs';
import { publicSongUrl, nonClickableText } from './song-privacy.mjs';
import { chartWeekStart } from './community-charts.mjs';
import { VIBE_EMOJIS } from './song-vibes.mjs';

const token = String(process.env.DISCORD_TOKEN || '').trim();
const guildId = String(process.env.GUILD_ID || '').trim();
const dataDir = process.env.DATA_DIR || './data';
if (!token || !/^\d{15,25}$/.test(guildId)) { console.error('Set DISCORD_TOKEN and GUILD_ID in Render Environment.'); process.exit(1); }
fs.mkdirSync(dataDir, { recursive: true });
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, ...(chatRequestsEnabled()?[GatewayIntentBits.GuildMessages,GatewayIntentBits.MessageContent]:[])] });
const privateMessage = MessageFlags.Ephemeral;
let station;
const studioServer=startStudioServer(()=>station);
const lastDiagnoseAt = new Map();
const lastYoutubeCheckAt = new Map();
const commands = [
  fightCommand,
  ...(liveStudioEnabled()?[new SlashCommandBuilder().setName('livehost').setDescription('NOIZ Live Studio host controls')
    .addSubcommand(c=>c.setName('start').setDescription('Start a show or issue a new private login code').addStringOption(o=>o.setName('title').setDescription('Show title').setMaxLength(100)))
    .addSubcommand(c=>c.setName('stop').setDescription('End the show and revoke access'))
    .addSubcommand(c=>c.setName('status').setDescription('View Live Studio status'))]:[]),
  new SlashCommandBuilder().setName('play').setDescription('Queue a Suno song link (everyone)')
    .addStringOption(o => o.setName('link').setDescription('Suno song or share URL').setRequired(true))
    .addAttachmentOption(o => o.setName('audio').setDescription('Optional: attach your authorized audio to register this Suno link').setRequired(false))
    .addStringOption(o => o.setName('title').setDescription('Song title (required with audio)').setRequired(false).setMaxLength(95))
    .addStringOption(o => o.setName('artist').setDescription('Artist name (required with audio)').setRequired(false).setMaxLength(75))
    .addBooleanOption(o => o.setName('rights').setDescription('Required with audio: I have rebroadcast permission').setRequired(false)),
  new SlashCommandBuilder().setName('register').setDescription('Save your authorized Suno audio once; then everyone can /play its link')
    .addStringOption(o => o.setName('link').setDescription('Your Suno published or Link Only URL').setRequired(true))
    .addAttachmentOption(o => o.setName('audio').setDescription('Your licensed MP3, M4A, WAV, OGG, FLAC or AAC file').setRequired(true))
    .addStringOption(o => o.setName('title').setDescription('Song title').setRequired(true).setMaxLength(95))
    .addStringOption(o => o.setName('artist').setDescription('Artist name').setRequired(true).setMaxLength(75))
    .addBooleanOption(o => o.setName('rights').setDescription('I own the recording or have permission to rebroadcast it').setRequired(true)),
  new SlashCommandBuilder().setName('unregister').setDescription('Remove an audio registration you uploaded (or administer)')
    .addStringOption(o => o.setName('link').setDescription('Registered Suno song URL').setRequired(true)),
  new SlashCommandBuilder().setName('queue').setDescription('Privately manage your queued songs (remove or replace)'),
  new SlashCommandBuilder().setName('alwayson').setDescription('Control 24/7 voice standby (admins or listeners in radio voice)')
    .addBooleanOption(o=>o.setName('enabled').setDescription('Keep connected when idle').setRequired(true)),
  new SlashCommandBuilder().setName('ytcheck').setDescription('Test YouTube helper and media resolution (server managers)')
    .addStringOption(o => o.setName('link').setDescription('One YouTube video URL').setRequired(true)),
  new SlashCommandBuilder().setName('diagnose').setDescription('Check why a Suno share link is or is not directly playable')
    .addStringOption(o => o.setName('link').setDescription('Suno song or Link Only share URL').setRequired(true)),
  new SlashCommandBuilder().setName('failures').setDescription('Show recent playback failures (administrators)'),
  new SlashCommandBuilder().setName('history').setDescription('Show recently played music'),
  new SlashCommandBuilder().setName('playlist').setDescription('See tracks available for AUTO replay'),
  new SlashCommandBuilder().setName('like').setDescription('Like the current song'),
  new SlashCommandBuilder().setName('loop').setDescription('Toggle looping the current song (listeners)'),
  new SlashCommandBuilder().setName('stop').setDescription('Stop radio and clear queue (staff only)'),
  new SlashCommandBuilder().setName('nowplaying').setDescription('Show the current song and elapsed time'),
  new SlashCommandBuilder().setName('skip').setDescription('Skip the playing track (listeners)'),
  new SlashCommandBuilder().setName('pause').setDescription('Pause playback (listeners)'),
  new SlashCommandBuilder().setName('resume').setDescription('Resume playback (listeners)'),
  new SlashCommandBuilder().setName('auto').setDescription('Toggle AUTO play from previously requested songs (listeners)')
    .addBooleanOption(o => o.setName('enabled').setDescription('Enable or disable AUTO playback').setRequired(true)),
  new SlashCommandBuilder().setName('remove').setDescription('Remove your queued song (moderators can remove any)')
    .addIntegerOption(o => o.setName('id').setDescription('Queue request #ID').setRequired(true).setMinValue(1)),
  new SlashCommandBuilder().setName('leave').setDescription('Disconnect and clear queue (staff only)'),
  new SlashCommandBuilder().setName('audio').setDescription('Set audio processing for the station (administrators)')
    .addBooleanOption(o=>o.setName('leveling').setDescription('Enable gentle track loudness levelling'))
    .addIntegerOption(o=>o.setName('crossfade').setDescription('Overlap two ready songs by 0–5 seconds').setMinValue(0).setMaxValue(5))
    .addBooleanOption(o=>o.setName('prefetch').setDescription('Prepare the upcoming Suno audio while playing')),
  new SlashCommandBuilder().setName('eq').setDescription('Adjust LIVE station equalizer and sound (administrators)')
    .addStringOption(o=>o.setName('preset').setDescription('Select EQ or Reference quality profile').addChoices({name:'Reference / clean quality',value:'reference'},{name:'Flat / Studio',value:'flat'},{name:'Deep Bass',value:'deep-bass'},{name:'Rock & Metal',value:'rock'},{name:'Vocal Clarity',value:'vocal'},{name:'Warm',value:'warm'}))
    .addStringOption(o=>o.setName('band').setDescription('EQ frequency band').addChoices(...[60,150,400,1000,3000,8000,14000].map(n=>({name:n>=1000?`${n/1000} kHz`:`${n} Hz`,value:String(n)}))))
    .addNumberOption(o=>o.setName('gain').setDescription('Band gain -9 to +9 dB (requires band)').setMinValue(-9).setMaxValue(9))
    .addNumberOption(o=>o.setName('bass').setDescription('Bass shelf -9 to +9 dB').setMinValue(-9).setMaxValue(9))
    .addNumberOption(o=>o.setName('treble').setDescription('Treble shelf -9 to +9 dB').setMinValue(-9).setMaxValue(9))
    .addNumberOption(o=>o.setName('subbass').setDescription('Sub-bass 0 to +6 dB').setMinValue(0).setMaxValue(6))
    .addIntegerOption(o=>o.setName('volume').setDescription('Station volume 0-150%').setMinValue(0).setMaxValue(150))
    .addIntegerOption(o=>o.setName('bitrate').setDescription('Opus target kbps (subject to channel cap)').addChoices(...[64,96,128,192,256,384].map(n=>({name:`${n} kbps`,value:n}))))
    .addIntegerOption(o=>o.setName('buffer').setDescription('Startup prebuffer in milliseconds').addChoices(...[250,500,750,1000,1500,2000,3000].map(n=>({name:`${n} ms`,value:n}))))
    .addBooleanOption(o=>o.setName('limiter').setDescription('Stereo-linked sample-peak limiter')),
  new SlashCommandBuilder().setName('audiohealth').setDescription('Audio startup and voice health diagnostics (administrators)'),
  new SlashCommandBuilder().setName('library').setDescription('Search the shared music library')
    .addStringOption(o=>o.setName('search').setDescription('Song title or creator name')),
  new SlashCommandBuilder().setName('creators').setDescription('Discover creators in the community music library'),
  new SlashCommandBuilder().setName('discover').setDescription('Discover Suno songs in the radio library')
    .addStringOption(o=>o.setName('mode').setDescription('How to explore songs').addChoices({name:'Popular',value:'trending'},{name:'Underrated',value:'underrated'},{name:'Recently added',value:'new'})),
  new SlashCommandBuilder().setName('mood').setDescription('Choose AUTO DJ genre rotation (listeners in radio voice)')
    .addStringOption(o=>o.setName('genre').setDescription('Genre/mood for AUTO').setRequired(true).addChoices({name:'All songs',value:'all'},{name:'Heavy',value:'heavy'},{name:'Industrial',value:'industrial'},{name:'Melodic',value:'melodic'},{name:'Chill',value:'chill'})),
  new SlashCommandBuilder().setName('tag').setDescription('Tag Suno tracks for mood-based AUTO DJ (server managers)')
    .addStringOption(o=>o.setName('link').setDescription('A song already in the radio library').setRequired(true))
    .addStringOption(o=>o.setName('genre').setDescription('Genre/mood').setRequired(true).addChoices({name:'Heavy',value:'heavy'},{name:'Industrial',value:'industrial'},{name:'Melodic',value:'melodic'},{name:'Chill',value:'chill'}))
    .addBooleanOption(o=>o.setName('enabled').setDescription('True adds; false removes this tag')),
  new SlashCommandBuilder().setName('spotlight').setDescription('See or choose the creator featured in the player (server managers)')
    .addStringOption(o=>o.setName('artist').setDescription('Exact creator name from /creators'))
    .addBooleanOption(o=>o.setName('clear').setDescription('Clear the creator spotlight')),
  new SlashCommandBuilder().setName('jingle').setDescription('Optional Suno station-ident track between AUTO songs (server managers)')
    .addStringOption(o=>o.setName('link').setDescription('Suno link already in the shared library'))
    .addIntegerOption(o=>o.setName('every').setDescription('Frequency in played tracks (3–20)').setMinValue(3).setMaxValue(20))
    .addBooleanOption(o=>o.setName('disable').setDescription('Turn off station-ident playback')),
  new SlashCommandBuilder().setName('favorite').setDescription('Add or remove a song from your favourites')
    .addStringOption(o=>o.setName('link').setDescription('Song URL, or leave blank for Now Playing')),
  new SlashCommandBuilder().setName('favorites').setDescription('Show your saved favourite songs'),
  new SlashCommandBuilder().setName('autodj').setDescription('Choose Smart AUTO DJ selection mode')
    .addStringOption(o=>o.setName('mode').setDescription('AUTO strategy').setRequired(true).addChoices({name:'Smart',value:'smart'},{name:'Random',value:'random'},{name:'Discover',value:'discover'},{name:'Favourites',value:'favorites'})),
  new SlashCommandBuilder().setName('lists').setDescription('Create and manage named community playlists')
    .addSubcommand(c=>c.setName('create').setDescription('Create a playlist').addStringOption(o=>o.setName('name').setDescription('Playlist name').setRequired(true)))
    .addSubcommand(c=>c.setName('show').setDescription('Show playlist tracks').addStringOption(o=>o.setName('name').setDescription('Playlist name').setRequired(true)))
    .addSubcommand(c=>c.setName('add').setDescription('Add a saved song').addStringOption(o=>o.setName('name').setDescription('Playlist name').setRequired(true)).addStringOption(o=>o.setName('link').setDescription('Suno song URL').setRequired(true)))
    .addSubcommand(c=>c.setName('remove').setDescription('Remove a saved song').addStringOption(o=>o.setName('name').setDescription('Playlist name').setRequired(true)).addStringOption(o=>o.setName('link').setDescription('Suno song URL').setRequired(true)))
    .addSubcommand(c=>c.setName('play').setDescription('Queue up to 10 songs from a playlist').addStringOption(o=>o.setName('name').setDescription('Playlist name').setRequired(true))),
  new SlashCommandBuilder().setName('layout').setDescription('Choose minimal or expanded radio layout (administrators)')
    .addStringOption(o => o.setName('mode').setDescription('Player layout').setRequired(true).addChoices({name:'Minimal',value:'minimal'},{name:'Expanded',value:'expanded'})),
  new SlashCommandBuilder().setName('settings').setDescription('Open player display settings (server administrators)'),
  new SlashCommandBuilder().setName('panel').setDescription('Bring the radio player to the bottom of this channel'),
  new SlashCommandBuilder().setName('restart').setDescription('Restart radio audio and voice, keeping queued songs (administrators)'),
  new SlashCommandBuilder().setName('reboot').setDescription('Reboot the Render worker (administrators; optional Render API setup)'),
  new SlashCommandBuilder().setName('radiohelp').setDescription('Show radio commands and link support')
].map(x => x.toJSON());
function getStation(i) {
  if (i.guildId !== guildId) throw Error('This bot is configured for a different Discord server.');
  if (!station) throw Error('Radio is starting up. Try again shortly.');
  return station;
}
function voiceOf(i) {
  const member = i.guild.members.cache.get(i.user.id);
  const id = member?.voice?.channelId || i.member?.voice?.channelId;
  return id ? i.guild.channels.cache.get(id) || member?.voice?.channel || null : null;
}
function inRadioVoice(i, s) {
  const voice=voiceOf(i);
  if (!voice || (s.connection && voice.id !== s.connection.joinConfig.channelId)) throw Error('Join the radio voice channel before using radio controls or adding songs.');
}
function requireListener(i){inRadioVoice(i,getStation(i));}
function privateOpen(i,s,drawer){
  openFor(i.user.id,drawer);
  return i.reply({...privatePayload(s,i.user.id),flags:privateMessage|MessageFlags.IsComponentsV2});
}
function privateRedraw(i,s){
  const {flags:ignored,...payload}=privatePayload(s,i.user.id);
  return i.update(payload);
}
function canManage(i) {
  const staffRoleIds=(process.env.RADIO_STAFF_ROLE_IDS||'').split(',').map(x=>x.trim()).filter(x=>/^\d{15,25}$/.test(x));
  const memberRoles=i.member?.roles;
  const roleIds=Array.isArray(memberRoles)?memberRoles:memberRoles?.cache?.map?.(r=>r.id)||[];
  // Use the guild member's base permissions when it is cached; otherwise the
  // memberPermissions included in the signed Discord interaction.
  const guildMember=i.guild?.members?.cache?.get?.(i.user.id);
  const permissions=guildMember?.permissions?.bitfield??i.memberPermissions?.bitfield??0n;
  return isRadioStaff({userId:i.user?.id,ownerId:i.guild?.ownerId,permissions,roleIds,staffRoleIds});
}

function canToggleStation(i,s){ if(!canManage(i)) inRadioVoice(i,s); }
async function reflectToggle(s){ s.persist();try{await s.updatePanel({strict:true});return '';}catch(e){console.warn('[TOGGLE PANEL REFRESH]',e.message);return '\n⚠️ The new setting was saved, but the panel refresh failed. Check Render logs and run /panel.';} }
function makeManager(s,i){return privateManager(s,i);}
function managerUpdate(s,i,page,selectedId,notice=''){return managerView(s,{ownerId:i.user.id,mod:canManage(i),page,selectedId,notice});}

function requireAdmin(i) { if (!canManage(i)) throw Error('Settings are restricted to moderators, administrators and the server owner. Ask staff for access; requests and likes remain open to everyone.'); }
async function enqueue(i, raw, upload = null, {privateSong=false}={}) {
  const s = getStation(i);
  requireListener(i);
  parseSunoRequestUrl(raw);
  await i.deferReply({ flags: privateMessage });
  try {
    // Reject over-quota requests before registering any optional audio upload.
    s.queue.assertCanAdd(i.user.id);
    if (upload?.audio) {
      if (parseTrackUrl(raw).provider !== 'suno') throw Error('Creator-upload registration is for Suno song links only.');
      if (!upload.title || !upload.artist || upload.rights !== true) throw Error('When attaching audio, enter a title, artist and set rights to True to confirm that you have permission to rebroadcast it.');
      await s.registerUpload({url:raw, attachment:upload.audio, title:upload.title, artist:upload.artist, confirmedRights:true, ownerId:i.user.id});
    }
    const { ready, position } = await s.submit(raw, i.user.id, voiceOf(i), i.channelId, {privateSong});
    if (!ready) return i.editReply('The request was removed while its link was being resolved.');
    const playing = s.current?.id === ready.id;
    const hidden=s.isPrivateSong(ready);
    return i.editReply(`🎵 **${ready.title}** — ${ready.artist}\n✅ ${playing ? 'Now playing!' : `Queued${position ? ` at position ${position}` : ''}!`}\n📋 Your upcoming requests: **${s.queue.queuedBy(i.user.id)}/2**${hidden?'\n🔒 Private song — public Suno link hidden.':`\n${ready.url}`}`);
  } catch (e) { console.error('[REQUEST]', e); return i.editReply(`⚠️ ${String(e.message || e).slice(0, 1300)}`); }
}
function listText(s, n = 0) {
  const page = queuePage(s.queue.snapshot(), n);
  return `**NOW PLAYING** ${s.current ? `${s.current.title} — ${s.current.artist}` : 'Nothing'}\n**UP NEXT** ${page.total} total · Page ${page.page + 1}/${page.pages}\n${page.entries.map((x,j) => `${page.page * 5 + j + 1}. **#${x.id}** ${x.state === 'pending' ? '⏳ Resolving…' : `${x.title} — ${x.artist}`} (${x.auto ? 'AUTO' : `requested by <@${x.requestedBy}>`})`).join('\n') || '_Queue empty_'}\n\nUse **Previous 5 / Next 5** on the public player to see the entire queue.`;
}
function historyText(s){const songs=s.played.slice(0,12);return '**RECENTLY PLAYED**\n'+(songs.length?songs.map((x,n)=>`${n+1}. **${x.title}** — ${x.artist}`).join('\n'):'No tracks played yet.');}
function playlistText(s){const songs=s.history.slice(-15).reverse();return `**SHARED PLAYLIST** · ${s.history.length} saved link(s) for AUTO\n`+(songs.length?songs.map((x,n)=>`${n+1}. **${x.title}** — ${x.artist}`).join('\n'):'Submit tracks with /play to build the playlist.');}
function addModal(privateSong=false) {
  return new ModalBuilder().setCustomId(privateSong?'v94:privateSubmit':'v32:submit').setTitle(privateSong?'FAKE IT RADIO · Private Song':'FAKE IT RADIO · Add Suno Song').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('link').setLabel(privateSong?'Private Suno link (not shown publicly)':'Suno song or share URL').setPlaceholder('https://suno.com/s/...').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(500)));
}
function removeModal() {
  return new ModalBuilder().setCustomId('v32:removeSubmit').setTitle('Remove a queued song').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('id').setLabel('Song ID (shown as #number in queue)').setPlaceholder('42').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(10)));
}
function removeSelectMenu(s,i) {
  const choices=s.queue.snapshot().filter(x=>canManage(i)||x.requestedBy===i.user.id).slice(0,25);
  if (!choices.length) return {flags:privateMessage,content:'No queued songs you can remove.'};
  return {flags:privateMessage,content:`**Remove queued song** · ${choices.length} choices shown (up to 25). Use /remove id: for other entries.`,components:[new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('v50:removeSelect').setPlaceholder('Choose a song to remove').addOptions(choices.map(x=>({label:String(x.title||'Resolving').slice(0,85),description:`#${x.id} · ${String(x.artist||'Suno').slice(0,60)}`,value:String(x.id)}))))]};
}
function settingsMenu(s) {
  const select = new StringSelectMenuBuilder().setCustomId('v32:toggle').setPlaceholder('Select one player item to show or hide');
  for (const [key, label] of Object.entries(DISPLAY_OPTIONS)) select.addOptions({ label: `${s.settings[key] ? '✅' : '❌'} ${label}`, description: `${s.settings[key] ? 'Shown' : 'Hidden'} — select to toggle`, value: key });
  const themeSelect = new StringSelectMenuBuilder().setCustomId('v33:theme').setPlaceholder('Choose the radio accent colour')
    .addOptions(THEME_OPTIONS.map(x => ({ label: `${s.theme===x.value?'● ':'○ '}${x.label}`, value:x.value, description: x.value===s.theme?'Active theme':'Change the Discord panel accent' })));
  const layoutSelect = new StringSelectMenuBuilder().setCustomId('v50:layout').setPlaceholder('Choose player layout').addOptions(LAYOUT_OPTIONS.map(x=>({label:x.label,value:x.value,default:s.layout===x.value})));
  return { flags: privateMessage, content: '**FAKE IT RADIO · Display Settings**\nSelect an accent colour and toggle the features below. Queue management stays private; the public panel uses two rows of controls. Song requests are open to everyone.', components: [new ActionRowBuilder().addComponents(layoutSelect),new ActionRowBuilder().addComponents(themeSelect), new ActionRowBuilder().addComponents(select)] };
}
async function handleCommand(i) {
  const s = getStation(i);
  switch (i.commandName) {
    case 'play': return enqueue(i, i.options.getString('link', true), {
      audio:i.options.getAttachment('audio'), title:i.options.getString('title'),
      artist:i.options.getString('artist'), rights:i.options.getBoolean('rights')
    });
    case 'register': {
      await i.deferReply({flags:privateMessage});
      let result;
      try {
        result=await s.registerUpload({
          url:i.options.getString('link',true), attachment:i.options.getAttachment('audio',true),
          title:i.options.getString('title',true), artist:i.options.getString('artist',true),
          confirmedRights:i.options.getBoolean('rights',true), ownerId:i.user.id
        });
      } catch(e) {
        console.error('[REGISTER]',e);
        return i.editReply(`⚠️ ${String(e.message||e).slice(0,1000)}`);
      }
      return i.editReply(`✅ **${result.title}** — ${result.artist} is registered. Anyone can now use **/play** with this Suno link, including Link Only songs.\n${result.url}\nStored ${(result.bytes/1024/1024).toFixed(1)} MB on the radio's persistent disk.`);
    }
    case 'unregister': {
      await i.deferReply({flags:privateMessage});
      const result=await s.unregisterUpload(i.options.getString('link',true),i.user.id,canManage(i));
      return i.editReply(`🗑️ Removed stored audio for **${result.title}**. The Suno share link is unchanged, but direct /play may again require publicly accessible media.`);
    }
    case 'history': return i.reply({flags:privateMessage,content:historyText(s)});
    case 'playlist': return i.reply({flags:privateMessage,content:playlistText(s)});
    case 'like': {const result=s.like(i.user.id);return i.reply({flags:privateMessage,content:result.added?`❤️ Liked! ${result.count} like(s).`:'❤️ You already liked this song.'});}
    case 'loop': inRadioVoice(i,s); return i.reply({flags:privateMessage,content:`🔁 Loop ${s.toggleLoop()?'ON':'OFF'}.`});
    case 'stop': requireAdmin(i); s.disconnect(true); return i.reply({flags:privateMessage,content:'⏹ Radio stopped and queue cleared.'});
    case 'diagnose': {
      const link = i.options.getString('link', true);
      if (parseTrackUrl(link).provider !== 'suno') throw Error('/diagnose currently checks Suno song links only. YouTube access is handled by its own provider.');
      const last = lastDiagnoseAt.get(i.user.id) || 0;
      if (Date.now() - last < 45000) throw Error('Please leave 45 seconds between Suno diagnostics to avoid repeated media-server requests.');
      lastDiagnoseAt.set(i.user.id, Date.now());
      if (lastDiagnoseAt.size > 250) lastDiagnoseAt.clear();
      await i.deferReply({flags:privateMessage});
      const report = await diagnoseSuno(link);
      return i.editReply(formatSunoDiagnostic(report, Boolean(s.registered.get(link))));
    }
    case 'ytcheck': {
      requireAdmin(i);
      const raw = i.options.getString('link', true);
      const parsed = parseTrackUrl(raw);
      if (parsed.provider !== 'youtube') throw Error('Use a YouTube video link for /ytcheck.');
      const last = lastYoutubeCheckAt.get(i.user.id) || 0;
      if (Date.now() - last < 60000) throw Error('Please wait 60 seconds between YouTube checks.');
      lastYoutubeCheckAt.set(i.user.id, Date.now());
      if (lastYoutubeCheckAt.size > 200) lastYoutubeCheckAt.clear();
      await i.deferReply({ flags: privateMessage });
      const phases = [];
      phases.push(`Flag: YOUTUBE_ENABLED=${process.env.YOUTUBE_ENABLED === 'true' ? 'true' : 'false'}`);
      let phase = 'yt-dlp executable';
      try {
        phases.push(`yt-dlp: ${await runYtdlp(['--version'], { timeoutMs: 12000 })}`);
        phase = 'YouTube metadata';
        const metadata = await resolveYouTube(parsed.url);
        phases.push(`Metadata OK: ${String(metadata.title).slice(0,90)} · ${metadata.duration || '?'}s`);
        phase = 'YouTube media URL and request headers';
        const asset = await getYouTubeStreamAsset(parsed.url);
        phases.push('Media URL resolved: yes (signed link hidden)');
        phase = 'FFmpeg PCM audio decode';
        const probe = await probeYouTubeAudio(asset);
        phases.push(`Audio decode OK: ${probe.pcmBytes} PCM bytes`);
        return i.editReply('**YouTube compatibility check (8.6)**\n' + phases.join('\n') + '\nAudio was decodable from this Render connection. This diagnostic does not enable public song requests: /play and Add Song accept Suno links only.');
      } catch (error) {
        phases.push(`Failed at ${phase}: ${classifyYouTubeFailure(error.message)}`);
        return i.editReply('**YouTube compatibility check (8.6)**\n' + phases.join('\n') + '\nThe built-in Discord radio cannot play this YouTube video from this server. Try the official YouTube link in your browser; Suno playback remains available.');
      }
    }
    case 'failures': {
      requireAdmin(i);
      const failures = s.recentFailures.slice(0,8);
      const lines = failures.map((f,n)=>`${n+1}. ${new Date(f.at).toISOString().slice(11,19)} UTC · ${f.provider} · ${f.title}: ${f.reason}`);
      return i.reply({flags:privateMessage,content:'**RECENT PLAYBACK FAILURES**\n'+(lines.join('\n') || 'No playback failures since this worker started.')});
    }
    case 'queue': return i.reply(makeManager(s,i));
    case 'nowplaying': return i.reply({ flags: privateMessage, content: s.current ? `▶ **${s.current.title}** — ${s.current.artist}\n${s.progress()} seconds elapsed · ${s.current.duration ?? '?'} seconds total\n${publicSongUrl(s,s.current)||'🔒 Private song'}` : 'Nothing is playing. Use `/play`.' });
    case 'skip': inRadioVoice(i,s); s.skipFor(i.user.id,canManage(i)); return i.reply({ flags: privateMessage, content: '⏭️ Skipped.' });
    case 'pause': inRadioVoice(i,s); s.pause(); return i.reply({ flags: privateMessage, content: '⏸️ Paused.' });
    case 'resume': inRadioVoice(i,s); s.resume(); return i.reply({ flags: privateMessage, content: '▶️ Resumed.' });
    case 'shuffle': throw Error('Queue order is locked.');
    case 'auto': {requireAdmin(i);await i.deferReply({flags:privateMessage});const enabled=i.options.getBoolean('enabled',true);s.setAuto(enabled);const warn=await reflectToggle(s);return i.editReply(`AUTO is now **${s.autoEnabled?'ON':'OFF'}**. ${s.autoEnabled?'The bot will select more tracks after the queue ends.':'Currently playing audio continues, but no new AUTO tracks will start.'} 24/7 is a separate setting.${warn}`);}
    case 'alwayson': {requireAdmin(i);await i.deferReply({flags:privateMessage});const enabled=i.options.getBoolean('enabled',true);s.setAlwaysOn(enabled);const warn=await reflectToggle(s);return i.editReply(`24/7 standby is now **${s.alwaysOn?'ON':'OFF'}**. ${s.alwaysOn?'Voice connection stays active when idle.':'Voice disconnects five minutes after becoming idle, only if AUTO is also off.'}${warn}`);}
    case 'move': throw Error('Queue order is locked.');
    case 'remove': { const item = s.queue.remove(i.options.getInteger('id',true), i.user.id, false); return i.reply({ flags: privateMessage, content: `🗑️ Removed **${item.title}** from the queue.` }); }
    case 'leave': requireAdmin(i); s.disconnect(true); return i.reply({ flags: privateMessage, content: 'Radio disconnected and upcoming requests cleared.' });
    case 'audio': {requireAdmin(i);const patch={};for(const [arg,key] of [['leveling','leveling'],['crossfade','crossfadeSeconds'],['prefetch','prefetch']]){const value=arg==='crossfade'?i.options.getInteger(arg):i.options.getBoolean(arg);if(value!==null)patch[key]=value;}const settings=s.setAudioSettings(patch);return i.reply({flags:privateMessage,content:`🔊 Audio settings: levelling ${settings.leveling?'ON':'OFF'} · ${settings.crossfadeSeconds}s true overlap between ready tracks · prefetch ${settings.prefetch?'ON':'OFF'}. Crossfade applies only when both tracks have valid durations.`});}
    case 'eq': {
      requireAdmin(i);
      const preset=i.options.getString('preset'),band=i.options.getString('band'),gain=i.options.getNumber('gain');
      if((band===null)!==(gain===null))throw Error('Set both band and gain to adjust an individual EQ band.');
      if(preset)s.setAudioPreset(preset);
      const patch={};
      if(band){const idx=[60,150,400,1000,3000,8000,14000].indexOf(Number(band));const eq=[...s.audioSettings.eq];eq[idx]=gain;patch.eq=eq;}
      for(const [key,field] of [['bass','bass'],['treble','treble'],['subbass','subBass']]){
        const value=i.options.getNumber(key);if(value!==null)patch[field]=value;
      }
      const bitrate=i.options.getInteger('bitrate');if(bitrate!==null)patch.bitrate=bitrate*1000;
      const buffer=i.options.getInteger('buffer');if(buffer!==null)patch.bufferMs=buffer;
      const limiter=i.options.getBoolean('limiter');if(limiter!==null)patch.limiter=limiter;
      if(Object.keys(patch).length)s.setAudioSettings(patch);
      const volume=i.options.getInteger('volume');if(volume!==null)s.setVolume(volume/100);
      const a=s.audioSettings;
      return i.reply({flags:privateMessage,content:`🎛️ **NOIZ MACHINE 10.0.3 · Audio Lab**\nPreset: **${a.preset}** · EQ [${a.eq.join(', ')}] dB\nBass ${a.bass} dB · Treble ${a.treble} dB · Sub ${a.subBass} dB\nStation volume ${Math.round(s.volume*100)}% · Opus **${Math.round(s.applyBitrate()/1000)} kbps** (channel cap: ${Math.round(s.voiceBitrateCap()/1000)} kbps)\nPrebuffer ${a.bufferMs} ms · Limiter ${a.limiter?'ON':'OFF'}\nEQ and volume apply while playing; startup buffer applies from the next song.`});
    }
    case 'audiohealth': {requireAdmin(i);const h=s.sampleAudioHealth();return i.reply({flags:privateMessage,content:`📊 **Audio health**\nStatus: ${h.live?'Playing':'Idle'} · Total startup ${h.lastStartMs??'n/a'} ms (source ${h.sourceMs??'n/a'} ms, PCM ${h.pcmWaitMs??'n/a'} ms)\nReserve: ${h.prebufferMs} ms · Consecutive missed frames: ${h.missedFrames} · Event loop p99: ${h.loopP99Ms} ms\nEncoder target: ${Math.round(h.bitrate/1000)} kbps (${h.encoderMode??'pending'}; ${h.encoderVerified?'readback verified':'not readback verified'}) · Starts: ${h.events}\nTrack max missed frames (sampled): ${h.maxMissedFrames} · Starvation samples: ${h.starvationSamples}\nVoice UDP/WS: ${h.voiceUdpPingMs??'n/a'}/${h.voiceWsPingMs??'n/a'} ms\nDSP peak: ${h.outputPeakDb??'n/a'} dBFS · Max gain reduction: ${h.maxReductionDb??'n/a'} dB · Clipped frames: ${h.clippedFrames??'n/a'}\nIf stutter persists, compare missed frames and Render CPU logs during the first 10 seconds.`});}
    case 'library': {const rows=s.library.find(i.options.getString('search')||'');return i.reply({flags:privateMessage,content:`**MUSIC LIBRARY** · ${Object.keys(s.library.tracks).length} tracks\n`+(rows.map((x,n)=>`${n+1}. **${x.title}** — ${x.artist} · ${x.plays||0} plays\n${publicSongUrl(s,x)||'🔒 Private song'}`).join('\n').slice(0,1750)||'No matches found.')});}
    case 'creators': {const rows=s.library.creators();return i.reply({flags:privateMessage,content:'**COMMUNITY CREATORS**\n'+(rows.map((x,n)=>`${n+1}. **${x.name}** · ${x.tracks} tracks · ${x.plays} plays`).join('\n')||'No creators yet.')});}
    case 'discover': {const mode=i.options.getString('mode')||'underrated';const rows=s.library.discover(mode,8);return i.reply({flags:privateMessage,content:`**SUNO DISCOVERY · ${mode.toUpperCase()}**\n`+(rows.map((x,n)=>`${n+1}. **${x.title}** — ${x.artist} · ${x.plays||0} plays\n${publicSongUrl(s,x)||'🔒 Private song'}`).join('\n').slice(0,1650)||'Nothing saved yet. Add Suno music with /play.')});}
    case 'mood': {requireAdmin(i);const mood=s.setAutoMood(i.options.getString('genre',true));return i.reply({flags:privateMessage,content:`🎵 AUTO mood: **${mood.toUpperCase()}**. If no tracks have that tag, AUTO falls back to the full library. Managers can tag songs with /tag.`});}
    case 'tag': {requireAdmin(i);const tags=s.library.tag(i.options.getString('link',true),i.options.getString('genre',true),i.options.getBoolean('enabled')!==false);s.changed();return i.reply({flags:privateMessage,content:`✅ Song tags updated: ${tags.join(', ')||'none'}.`});}
    case 'spotlight': {const artist=i.options.getString('artist'),clear=i.options.getBoolean('clear');if(artist||clear){requireAdmin(i);s.setSpotlight(clear?'':artist);}const name=s.spotlightArtist||s.library.creators(1)[0]?.name||'No creators yet';return i.reply({flags:privateMessage,content:`🎤 Creator spotlight: **${name}**. Managers can set an exact creator name from /creators or use clear:true.`});}
    case 'jingle': {const link=i.options.getString('link'),disable=i.options.getBoolean('disable'),every=i.options.getInteger('every');if(link||disable){requireAdmin(i);s.setJingle(disable?'':link,every||6);}return i.reply({flags:privateMessage,content:s.jingleUrl?`📻 Station ident enabled every ${s.jingleEvery} played tracks: ${publicSongUrl(s,{url:s.jingleUrl})||'🔒 Private song'}\nOnly use music you're authorized to rebroadcast.`:'📻 Station ident is disabled. Set a permitted Suno link already in the library to enable it.'});}
    case 'favorite': {let url=i.options.getString('link')||s.current?.url;if(!url)throw Error('Supply a Suno link or play a song first.');if(!s.library.tracks[parseTrackUrl(url).url]){const track=await s.resolvePlayable(url);s.remember(track);}const enabled=s.library.favorite(i.user.id,url);s.changed();return i.reply({flags:privateMessage,content:enabled?'❤️ Added to your favourites.':'💔 Removed from your favourites.'});}
    case 'favorites': {const rows=s.library.userFavorites(i.user.id);return i.reply({flags:privateMessage,content:'**YOUR FAVOURITES**\n'+(rows.map((x,n)=>`${n+1}. ${x.title} — ${x.artist}\n${publicSongUrl(s,x)||'🔒 Private song'}`).join('\n').slice(0,1750)||'No favourites yet. Use /favorite while music plays.')});}
    case 'vote': throw Error('Queue voting is disabled.');
    case 'autodj': {requireAdmin(i);return i.reply({flags:privateMessage,content:`🎛️ AUTO DJ mode: ${s.setAutoMode(i.options.getString('mode',true))}.`});}
    case 'lists': {
      const verb=i.options.getSubcommand(),name=i.options.getString('name',true),url=i.options.getString('link');
      if(verb==='create'){requireAdmin(i);s.library.create(name);s.changed();return i.reply({flags:privateMessage,content:`✅ Created playlist **${name}**.`});}
      if(verb==='show'){const rows=s.library.getPlaylist(name);return i.reply({flags:privateMessage,content:`**PLAYLIST: ${name}** · ${rows.length} tracks\n`+(rows.slice(0,25).map((x,n)=>`${n+1}. ${x.title} — ${x.artist}`).join('\n')||'Empty playlist.')});}
      if(verb==='add'||verb==='remove'){requireAdmin(i);const ok=verb==='add'?s.library.add(name,url):s.library.remove(name,url);s.changed();return i.reply({flags:privateMessage,content:ok?'✅ Playlist updated.':'Song already in playlist.'});}
      if(verb==='play'){
        inRadioVoice(i,s);
        const rows=s.library.getPlaylist(name).slice(0,10);
        if(!rows.length)throw Error('Playlist is empty.');
        s.queue.assertCanAdd(i.user.id);
        await i.deferReply({flags:privateMessage});
        let added=0, failed=0;
        // Saved playlists must respect the same per-listener limit as /play and Add.
        for(const track of rows.slice(0,s.queue.slotsLeft(i.user.id))){
          try{await s.submit(track.url,i.user.id,voiceOf(i),i.channelId);added++;}
          catch(e){failed++;console.warn('[LISTS]',e.message);}
        }
        return i.editReply(`🎵 Queued ${added} song(s) from **${name}**${failed?` (${failed} failed to resolve)`:''}. You now have **${s.queue.queuedBy(i.user.id)}/2** upcoming requests. ${rows.length>added+failed?'Other playlist tracks were not added because each listener may have at most 2 queued songs.':''}`);
      }
    }
    case 'layout': requireAdmin(i); s.setLayout(i.options.getString('mode',true)); return i.reply({flags:privateMessage,content:`✅ ${s.layout} player layout enabled.`});
    case 'settings': {requireAdmin(i);return privateOpen(i,s,'settings');}
    case 'panel': {
      await i.deferReply({flags:privateMessage});
      const url=await s.bringPanel(i.channelId);
      return i.editReply(`📌 Radio player moved to the latest messages: ${url}`);
    }
    case 'restart': {
      requireAdmin(i);
      await i.deferReply({flags:privateMessage});
      const channel=await s.restartRadio();
      return i.editReply(`🔄 Radio audio restarted in **${channel.name}**. Upcoming requests were kept; the interrupted track will restart from the beginning.`);
    }
    case 'reboot': {
      if(!i.memberPermissions?.has(PermissionFlagsBits.Administrator)) throw Error('Only server administrators can reboot the hosting service.');
      if (!process.env.RENDER_API_KEY || !process.env.RENDER_SERVICE_ID) return i.reply({flags:privateMessage,content:'🔧 To reboot the hosting service, open Render → your radio Background Worker → **Manual Deploy → Restart service**. An optional in-Discord `/reboot` can be enabled with `RENDER_API_KEY` and `RENDER_SERVICE_ID` environment variables. `/restart` already resets voice/audio without a hosting reboot.'});
      await i.deferReply({flags:privateMessage});
      if(!/^srv-[a-z0-9-]+$/i.test(process.env.RENDER_SERVICE_ID)) throw Error('RENDER_SERVICE_ID is invalid; expected an ID beginning srv-.');
      s.persist();
      const response=await fetch(`https://api.render.com/v1/services/${encodeURIComponent(process.env.RENDER_SERVICE_ID)}/restart`,{method:'POST',headers:{Authorization:`Bearer ${process.env.RENDER_API_KEY}`,Accept:'application/json'},signal:AbortSignal.timeout(12000)});
      if(!response.ok) throw Error(`Render rejected the reboot request (HTTP ${response.status}). Check API key and service ID.`);
      return i.editReply('🔄 Render accepted the restart request. The radio may disconnect briefly and should reconnect when the service returns.');
    }
    case 'radiohelp': return i.reply({flags:privateMessage,content:[
      '**FAKE IT RADIO 8.9.4**',
      '**Listen & request:** Join the radio voice room. `/play link:` accepts Suno published and supported Link Only song links. Max **2 upcoming requests per listener**. Songs in playback no longer count. Use **Add Song** for a normal request, or **Private** to add without displaying its clickable Suno link.',
      '**Now Playing:** Every new song posts a thumbnail announcement; tap View Player to bring the main player back below the latest messages.\n**Live player:** Settings, Queue and Top 20 open directly with one click; song title appears before artwork. Settings → Appearance offers Off, Thumbnail or Large cover art. ❤️ on the main player likes the current song once per user; Queue keeps a ❤️ for a selected track. Top 20 ranks liked songs. Bring Here is last before Close in each drawer.',
      '**AUTO:** `/auto enabled:true`, `/autodj mode:`, `/mood genre:`; managers can tag saved songs with `/tag` for mood-aware rotation. Failed AUTO links quietly quarantine for 10 minutes and the bot tries another song. `/failures` is for managers.',
      '**Community:** Top 20 displays songs ranked by unique ❤️ likes. `/favorite` remains a separate personal favorites list, and `/like` still likes the currently playing song; neither allows duplicate ❤️ likes. Creator spotlights and station idents are configured under Settings → AUTO DJ.',
      '**Staff Settings:** Moderators (Manage Messages), admins and owner can open Settings → Appearance / AUTO DJ / Audio Lab / Library. EQ bands, tone, volume, bitrate, limiter, prefetch, crossfade and more are editable through Discord controls and input forms. `/eq`, `/audio`, `/audiohealth` remain optional admin command fallbacks. `/panel` and Bring Here move the player.',
      'Suno music requests run in Discord on your existing Render bot. No additional hosting is required.'
    ].join('\n').slice(0,1950)});
  }
}
async function handleButton(i) {
  const s = getStation(i);
  const id = i.customId.slice(4);
  if (id === 'add') return i.showModal(addModal());
  if (id === 'private') return i.showModal(addModal(true));
  if (id === 'queue') return privateOpen(i,s,'queue');
  if (id === 'remove') return i.reply(makeManager(s,i));
  if (id === 'more') return i.reply({flags:privateMessage,content:'The old More menu has been retired. Open Settings on the updated player (staff only).'});
  if (id === 'history') return i.reply({flags:privateMessage,content:historyText(s)});
  if (id === 'playlist') return i.reply({flags:privateMessage,content:playlistText(s)});
  if (id === 'like'){const result=s.like(i.user.id);return i.reply({flags:privateMessage,content:result.added?`❤️ Liked! ${result.count} like(s).`:'❤️ You already liked this track.'});}
  if (id === 'loop'){inRadioVoice(i,s);s.toggleLoop();return updateInteractivePanel(i,s);}
  if (id === 'stop'){requireAdmin(i);s.disconnect(true);return i.reply({flags:privateMessage,content:'⏹ Radio stopped and queue cleared.'});}
  if (id === 'always'){canToggleStation(i,s);await i.deferReply({flags:privateMessage});const enabled=s.toggleAlwaysOn();const warn=await reflectToggle(s);return i.editReply(`24/7 standby is **${enabled?'ON':'OFF'}**. ${enabled?'Stay connected while idle.':'Disconnect after five idle minutes only if AUTO is OFF.'}${warn}`);}
  if (id === 'restart'){requireAdmin(i);await i.deferReply({flags:privateMessage});const ch=await s.restartRadio();return i.editReply(`🔄 Reconnected in ${ch.name}, queue preserved.`);}

  if (id === 'settings') { requireAdmin(i);return privateOpen(i,s,'settings'); }
  if (id === 'bring') { await i.deferReply({flags:privateMessage}); const url=await s.bringPanel(i.channelId); return i.editReply(`📌 Radio player moved: ${url}`); }
  if (id === 'prev' || id === 'next') {changePage(i.user.id,'queue',id);return privateRedraw(i,s);}
  if (id === 'skip') { inRadioVoice(i,s);s.skipFor(i.user.id,canManage(i));return updateInteractivePanel(i,s); }
  if (id === 'pause') { inRadioVoice(i,s);if (s.player.state.status === 'paused') s.resume(); else s.pause();return updateInteractivePanel(i,s); }
  if (id === 'shuffle') throw Error('Queue order is locked.');
  if (id === 'auto') {canToggleStation(i,s);await i.deferReply({flags:privateMessage});const enabled=s.setAuto(!s.autoEnabled);const warn=await reflectToggle(s);return i.editReply(`AUTO is now **${enabled?'ON':'OFF'}**. ${!enabled?'No additional AUTO songs will be queued; the current track continues.':'Saved tracks will resume once the requested queue ends.'}${warn}`);}
}
async function handleTools(i) {
  // Compatibility for a lingering v7.5 panel; no duplicate secondary toolbox.
  return i.reply({flags:privateMessage,content:'This menu has moved to Settings inside the current radio panel. Ask a moderator to use /panel if the old player remains visible.'});
}
/** FAKE IT RADIO 8.6.1 — direct-response native public panel interactions. */
function editQueuedModal(action,id,limit){
  if(!Number.isSafeInteger(id)||id<1)throw Error('Choose a queued song first.');
  if(action==='position')return new ModalBuilder().setCustomId(`v82:positionSubmit:${id}`).setTitle('Move song in the queue').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('target').setLabel(`Destination (1–${Math.min(150,limit)})`).setStyle(TextInputStyle.Short).setMaxLength(3).setRequired(true)));
  return new ModalBuilder().setCustomId(`v82:replaceSubmit:${id}`).setTitle('Replace queued song link').addComponents(
    new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('link').setLabel('New Suno song share URL').setStyle(TextInputStyle.Short).setMaxLength(500).setRequired(true)));
}
// Discord modals supply number fields; Discord chat messages do not support sliders.
function field(id,label,value,{required=true,max=24}={}) {
  const input=new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setRequired(required).setMaxLength(max);
  if(value!==undefined&&value!==null&&String(value))input.setValue(String(value));
  return new ActionRowBuilder().addComponents(input);
}
function staffModal(kind,s,index=0){
  const a=s.audioSettings;
  if(kind==='eq'){
    if(!Number.isInteger(index)||index<0||index>=7)throw Error('Unknown equalizer band.');
    const freq=EQ_FREQUENCIES[index];
    return new ModalBuilder().setCustomId(`v83:eq:${index}`).setTitle(`EQ · ${freq} Hz`).addComponents(field('gain','Gain in dB (-9 to +9)',a.eq[index]));
  }
  if(kind==='tone')return new ModalBuilder().setCustomId('v83:tone').setTitle('Audio Lab · Tone').addComponents(
    field('bass','Bass (-9 to +9 dB)',a.bass),field('treble','Treble (-9 to +9 dB)',a.treble),field('sub','Sub-bass (0 to +6 dB)',a.subBass));
  if(kind==='output')return new ModalBuilder().setCustomId('v83:output').setTitle('Audio Lab · Output Quality').addComponents(
    field('volume','Station volume (0 to 150 %)',Math.round(s.volume*100)),
    field('bitrate','Opus target (64/96/128/192/256/384)',a.bitrate/1000),
    field('buffer','Prebuffer ms (250–3000, supported values)',a.bufferMs));
  if(kind==='jingle')return new ModalBuilder().setCustomId('v83:jingle').setTitle('AUTO DJ · Station Ident').addComponents(
    field('url','Suno link in library (blank disables)',s.jingleUrl,{required:false,max:500}),field('every','Play ident every 3–20 tracks',s.jingleEvery,{max:2}));
  if(kind==='spotlight')return new ModalBuilder().setCustomId('v83:spotlight').setTitle('AUTO DJ · Creator Spotlight').addComponents(
    field('artist','Exact creator name (blank = automatic)',s.spotlightArtist,{required:false,max:75}));
  throw Error('Unknown Audio Lab control.');
}
async function handleV83Modal(i){
  requireAdmin(i);
  const s=getStation(i),parts=i.customId.split(':'),action=parts[1];
  const value=name=>i.fields.getTextInputValue(name).trim();
  const number=name=>{const raw=value(name);if(!raw)throw Error(`${name} cannot be empty.`);const n=Number(raw);if(!Number.isFinite(n))throw Error(`${name} must be a number.`);return n;};
  let message;
  if(action==='eq'){
    const ix=Number(parts[2]);if(!Number.isInteger(ix)||ix<0||ix>6)throw Error('Invalid EQ band.');
    const eq=[...s.audioSettings.eq];eq[ix]=number('gain');s.setAudioSettings({eq});
    message=`🎚️ ${EQ_FREQUENCIES[ix]} Hz adjusted to ${eq[ix]} dB.`;
  }else if(action==='tone'){
    const a=s.setAudioSettings({bass:number('bass'),treble:number('treble'),subBass:number('sub')});
    message=`🎛️ Tone updated: bass ${a.bass}, treble ${a.treble}, sub-bass ${a.subBass} dB.`;
  }else if(action==='output'){
    const volume=number('volume'),bitrate=number('bitrate')*1000,bufferMs=number('buffer');
    if(volume<0||volume>150)throw Error('Volume must be 0–150%.');
    // Validate the full patch BEFORE modifying either the DSP or the volume.
    validateAudioSettings({...s.audioSettings,bitrate,bufferMs});
    s.setAudioSettings({bitrate,bufferMs});s.setVolume(volume/100);
    message=`🔊 Volume ${volume}%, Opus ${bitrate/1000} kbps (voice channel cap still applies), prebuffer ${bufferMs} ms.`;
  }else if(action==='jingle'){
    const url=value('url'),every=number('every');
    s.setJingle(url,every);message=url?'📻 Station ident updated.':'📻 Station ident disabled.';
  }else if(action==='spotlight'){
    const artist=s.setSpotlight(value('artist'));
    message=artist?`🎤 Spotlight: ${artist}`:'🎤 Creator spotlight set to automatic.';
  }else throw Error('Unknown setting form.');
  await i.deferReply({flags:privateMessage});
  await s.updatePanel({strict:true});
  return i.editReply(`✅ ${message}`);
}
async function handleV82Select(i){
  const s=getStation(i),kind=i.customId.slice(4),value=i.values[0];
  if(kind==='pick'){
    stateFor(i.user.id).selectedId=value==='now'?0:Number(value);return privateRedraw(i,s);
  }
  requireAdmin(i);
  if(kind==='eqband')return i.showModal(staffModal('eq',s,Number(value)));
  if(!['layout','theme','mode','mood','preset'].includes(kind))throw Error('Unknown setting.');
  if(kind==='layout')s.setLayout(value);
  if(kind==='theme')s.setTheme(value);
  if(kind==='mode')s.setAutoMode(value);
  if(kind==='mood')s.setAutoMood(value);
  if(kind==='preset')s.setAudioPreset(value);
  return privateRedraw(i,s);
}
async function handleV84Select(i){
  const s=getStation(i);
  if(i.customId==='v84:covermode'){
    requireAdmin(i);
    s.setCoverMode(i.values[0]);
    return privateRedraw(i,s);
  }
  throw Error('Unknown player setting.');
}
/** Version 8.5 public player routing. Each click responds once to the clicked
 * Components V2 message; only confirmations and errors use private replies.
 */
const V85_STAFF_DRAWERS=new Set(['settings','appearance','dj','audiolab','library','failures']);
function ensureCurrentView(s,view){
  if(s.panelDrawer!==view)throw Error('That panel view has changed. Open it again and retry.');
}


/** v8.9.6 — no new channels, roles, slash commands or Discord app setup. */
async function handleV896Button(i){
  const s=getStation(i),parts=i.customId.split(':'),kind=parts[1],v=stateFor(i.user.id);
  if(kind==='open'){
    const drawer=parts[2];
    if(!['queue','charts','personal','explore','vibe'].includes(drawer))throw Error('Unknown menu.');
    openFor(i.user.id,drawer);
    if(i.message?.flags?.has?.(MessageFlags.Ephemeral))return privateRedraw(i,s);
    return i.reply({...privatePayload(s,i.user.id),flags:privateMessage|MessageFlags.IsComponentsV2});
  }
  if(kind==='queueTab'){
    if(v.drawer!=='queue')throw Error('Open Queue from the player first.');
    if(!['queue','mine','manage'].includes(parts[2]))throw Error('Unknown Queue tab.');
    v.queueTab=parts[2];v.queuePage=0;v.reorderPage=0;v.selectedId=null;
    return privateRedraw(i,s);
  }
  if(kind==='chartTab'){
    if(v.drawer!=='charts')throw Error('Open Charts from the player first.');
    if(!['alltime','weekly','rising','artists','fans','underrated','fresh','hall','genre'].includes(parts[2]))throw Error('Unknown chart.');
    v.chartTab=parts[2];v.topPage=0;
    return privateRedraw(i,s);
  }
  if(kind==='chartPage'){
    if(v.drawer!=='charts')throw Error('Open Charts from the player first.');
    if(!['prev','next','refresh'].includes(parts[2]))throw Error('Unknown chart page action.');
    changePage(i.user.id,'charts',parts[2]);
    return privateRedraw(i,s);
  }
  if(kind==='react'){
    if(v.drawer!=='vibe')throw Error('Open Vibe from the player first.');
    const track=s.current;
    if(!track||songFingerprint(track.url)!==parts[2])throw Error('That song has finished. Reopen Vibe for the current song.');
    if(!Object.hasOwn(VIBE_EMOJIS,parts[3]))throw Error('Unknown reaction.');
    s.react(i.user.id,track.url,parts[3]);
    return privateRedraw(i,s);
  }
  if(kind==='search'){
    if(v.drawer!=='explore')throw Error('Open Explore Library first.');
    return i.showModal(new ModalBuilder().setCustomId('v896:searchSubmit').setTitle('NOIZ · Search Music Library').addComponents(
      field('term','Song title / creator / mood',v.searchTerm,{required:false,max:75})));
  }
  if(kind==='roulette'){
    const recent=new Set((s.played||[]).slice(0,8).map(t=>t.url));
    const all=Object.values(s.library?.tracks||{}).filter(t=>t?.provider==='suno'&&t.url);
    const candidates=all.some(t=>!recent.has(t.url))?all.filter(t=>!recent.has(t.url)):all;
    if(!candidates.length)throw Error('Your radio library is empty. Add songs first.');
    const picked=candidates[Math.floor(Math.random()*candidates.length)];
    v.rouletteUrl=picked.url;
    const publicLink=publicSongUrl(s,picked);
    return i.reply({flags:privateMessage,content:`🎲 **DISCOVERY ROULETTE**\n**${publicLink?safeText(picked.title,85):nonClickableText(safeText(picked.title,85))}** — ${safeText(picked.artist,60)}\n${publicLink||'🔒 Private song · no public link'}\n\nAdd it to the radio queue, subject to the same per-user limit and newcomer priority.`,components:[{type:1,components:[{type:2,style:3,custom_id:`v896:request:${songFingerprint(picked.url)}`,label:'Add This Song'},{type:2,style:2,custom_id:'v896:roulette',label:'Try Another'}]}]});
  }
  if(kind==='request'){
    if(!v.rouletteUrl||songFingerprint(v.rouletteUrl)!==parts[2])throw Error('That suggestion has changed. Please try Discovery Roulette again.');
    const url=v.rouletteUrl;
    if(!s.library?.tracks?.[url])throw Error('That song is no longer in the library.');
    return enqueue(i,url);
  }
  if(kind==='export'){
    requireAdmin(i);
    const backup={schema:'NOIZ-charts-8.9.6',createdAt:new Date().toISOString(),weekStart:new Date(chartWeekStart()).toISOString(),
      likes:s.likes,likeEvents:s.likeEvents,likedTracks:s.likedTracks,library:s.library.snapshot()};
    const contents=Buffer.from(JSON.stringify(backup,null,2),'utf8');
    if(contents.length>7*1024*1024)throw Error('Charts backup is too large for an in-Discord file. Use your persistent data volume backup.');
    return i.reply({flags:privateMessage,content:'🔐 **Staff-only chart backup.** This contains member IDs and Private track metadata/links. Keep it secure and do not upload it to public channels. No station data was changed.',files:[{attachment:contents,name:`noiz-charts-backup-${new Date().toISOString().slice(0,10)}.json`}]});
  }
  throw Error('Unknown 8.9.6 player control.');
}
async function handleV896Select(i){
  if(i.customId!=='v896:genreSelect')throw Error('Unknown NOIZ chart selector.');
  const s=getStation(i),v=stateFor(i.user.id);
  if(v.drawer!=='charts'||v.chartTab!=='genre')throw Error('Open Genre Charts first.');
  if(!['heavy','industrial','melodic','chill'].includes(i.values[0]))throw Error('Invalid genre.');
  v.genre=i.values[0];v.topPage=0;
  return privateRedraw(i,s);
}
async function handleV896Modal(i){
  if(i.customId!=='v896:searchSubmit')throw Error('Unknown NOIZ search form.');
  const s=getStation(i),v=stateFor(i.user.id);
  if(v.drawer!=='explore')throw Error('Open Explore Library before searching.');
  v.searchTerm=i.fields.getTextInputValue('term').trim().slice(0,75);
  // Modal submits have no updateable original menu message: send a fresh private view.
  return i.reply({...privatePayload(s,i.user.id),flags:privateMessage|MessageFlags.IsComponentsV2});
}

async function handleV85Button(i){
  const s=getStation(i),parts=i.customId.split(':'),kind=parts[1];
  if(kind==='open'){
    const target=parts[2];
    if(!['queue','reorder','top20','topartists','auto'].includes(target))throw Error('Unknown player menu.');
    return privateOpen(i,s,target==='auto'?'autoStatus':target);
  }
  if(kind==='like'){
    const current=s.current;
    if(!current||songFingerprint(current.url)!==parts[2])throw Error('The current song has changed. Please click Like on the updated player.');
    const result=s.like(i.user.id,current.url);
    await i.reply({flags:privateMessage,content:result.added?
      `Liked **${current.title}**! (${result.count} unique ${result.count===1?'like':'likes'}.)`:
      `You already liked **${current.title}**. Each listener may like a song only once.`});
    if(result.added)void s.updatePanel();
    return;
  }
  if(kind==='queueArt'){
    requireAdmin(i);
    if(stateFor(i.user.id).drawer!=='appearance')throw Error('Open Appearance from your private Settings menu.');
    s.setQueueThumbnails(!s.queueThumbnails);
    return privateRedraw(i,s);
  }
  if(kind==='page'){
    const view=parts[2],direction=parts[3];
    if(!['queue','reorder','top20'].includes(view))throw Error('Unknown queue page.');
    if(stateFor(i.user.id).drawer!==view && !(stateFor(i.user.id).drawer==='queue'&&view==='reorder'&&stateFor(i.user.id).queueTab==='manage'))throw Error('That private menu has changed. Reopen it.');
    if(direction!=='refresh'&&direction!=='prev'&&direction!=='next')throw Error('Unknown page action.');
    changePage(i.user.id,view,direction);
    return privateRedraw(i,s);
  }
  if(kind==='move'||kind==='edit'){
    if(stateFor(i.user.id).drawer!=='reorder' && !(stateFor(i.user.id).drawer==='queue'&&stateFor(i.user.id).queueTab==='manage'))throw Error('Reopen your private Manage Songs menu.');
    const action=parts[2],id=Number(parts[3]);
    if(!Number.isSafeInteger(id)||id<=0)throw Error('Invalid song selection.');
    const song=requireSelectedQueueTrack(s.queue,stateFor(i.user.id).selectedId||s.queue.snapshot()[stateFor(i.user.id).reorderPage*8]?.id,id,parts[4]);
    if(kind==='edit'){
      if(action==='position')throw Error('Queue order is locked.');
      if(action==='replace'){
        if(song.auto||song.requestedBy!==i.user.id)throw Error('You can only replace your own queued song.');
        return i.showModal(editQueuedModal85('replace',song,s.queue.length));
      }
      throw Error('Unknown queue-edit action.');
    }
    if(action!=='remove')throw Error('Queue order is locked.');
    actionQueue(s,{action,id},i.user.id,false);
    if(action==='remove'){
      const v=stateFor(i.user.id);v.reorderPage=Math.min(v.reorderPage,Math.max(0,Math.ceil(s.queue.length/8)-1));
      v.selectedId=s.queue.snapshot()[v.reorderPage*8]?.id??null;
    } else stateFor(i.user.id).selectedId=id;
    return privateRedraw(i,s);
  }
  throw Error('Unknown 8.5 player control.');
}

function editQueuedModal85(action,song,limit){
  const id=song.id, fingerprint=songFingerprint(song.url);
  if(action==='position')return new ModalBuilder().setCustomId(`v85:positionSubmit:${id}:${fingerprint}`).setTitle('Move song in queue').addComponents(
    field('target',`New position (1–${Math.min(limit,150)})`));
  return new ModalBuilder().setCustomId(`v85:replaceSubmit:${id}:${fingerprint}`).setTitle('Replace queued Suno link').addComponents(
    field('link','New Suno share link',undefined,{max:500}));
}
async function handleV85Modal(i){
  const s=getStation(i),[,kind,idValue,fingerprint]=i.customId.split(':'),id=Number(idValue);
  const song=requireModalQueueTrack(s.queue,id,fingerprint);
  if(kind==='positionSubmit'){
    throw Error('Queue order is locked.');
    const raw=i.fields.getTextInputValue('target').trim();
    if(!/^\d+$/.test(raw))throw Error('Enter an integer destination position.');
    const position=Number(raw);
    await i.deferReply({flags:privateMessage});
    const message=actionQueue(s,{action:'position',id,position},i.user.id,true);
    s.selectQueueSong(id);
    await s.updatePanel();
    return i.editReply(`✅ ${message}`);
  }
  if(kind==='replaceSubmit'){
    if(song.auto||song.requestedBy!==i.user.id)throw Error('You can only replace your own queued song.');
    const url=i.fields.getTextInputValue('link').trim();
    if(parseTrackUrl(url).provider!=='suno')throw Error('Replace requires a Suno song link.');
    await i.deferReply({flags:privateMessage});
    const updated=await s.replaceQueued(id,url,i.user.id,false);
    if(s.queue.snapshot().some(t=>t.id===id))s.selectQueueSong(id);
    await s.updatePanel();
    return i.editReply(`✅ Replaced #${id} with **${updated.title}** — ${updated.artist}, preserving position and requester.`);
  }
  throw Error('Unknown queue editor form.');
}

async function handleV85Select(i){
  const s=getStation(i);
  if(i.customId!=='v85:select:reorder')throw Error('Unknown queue selector.');
  if(stateFor(i.user.id).drawer!=='reorder' && !(stateFor(i.user.id).drawer==='queue'&&stateFor(i.user.id).queueTab==='manage'))throw Error('Reopen your private Manage Songs menu.');
  stateFor(i.user.id).selectedId=Number(i.values[0]);
  return privateRedraw(i,s);
}
async function handleV84Button(i){
  const s=getStation(i);
  if(!i.customId.startsWith('v84:heart:'))throw Error('Unknown player action.');
  const playing=s.current;
  if(!playing || songFingerprint(playing.url)!==i.customId.slice('v84:heart:'.length))
    throw Error('The current song has changed. Please use the new heart on the panel.');
  // Acknowledge promptly, and do not tie the user's confirmation to a REST panel edit.
  const result=s.like(i.user.id,playing.url);
  await i.reply({flags:privateMessage,content:result.added?
    `❤️ Liked **${playing.title}**! You have one permanent like for this song (${result.count} total).`:
    `❤️ You already liked **${playing.title}**. Each user can like a song only once.`});
  if(result.added)void s.updatePanel();
}
/** An announcement heart votes on that exact song, never whichever song is
 * playing when an older message is clicked. Replies are private because the
 * shared announcement cannot display separate liked/unliked states per user. */
async function handleNowPlayingLike(i) {
  const s = getStation(i);
  const expected = i.customId.slice(NOW_PLAYING_LIKE_PREFIX.length);
  const playing = s.current;
  if (!/^[0-9a-f]{12}$/.test(expected) || !playing || songFingerprint(playing.url) !== expected)
    throw Error('That Now Playing announcement is from an earlier song. Please use the heart on the current track.');
  const result = s.like(i.user.id, playing.url);
  const text = result.added
    ? `❤️ You liked **${playing.title}**! (${result.count} ${result.count===1?'like':'likes'}.) Your vote has been saved for future plays.`
    : `❤️ You already liked **${playing.title}**. Your like is still saved (${result.count} total).`;
  // The disabled filled heart belongs ONLY to the clicking user. Do not
  // edit the public heart (which would falsely show everyone as having liked).
  await i.reply({
    flags: privateMessage,
    content: text,
    components: [{ type: 1, components: [{ type: 2, custom_id: 'v895:liked', style: 3, emoji: { name: '❤️' }, label: 'Liked', disabled: true }] }]
  });
  if (result.added) void s.updatePanel();
}
async function handleNowPlayingButton(i) {
  if (i.customId !== VIEW_PLAYER_BUTTON_ID) throw Error('Unknown notification button.');
  const s = getStation(i);
  await i.deferReply({ flags: privateMessage });
  // Unlike the admin Bring Here controls, the notification's View Player is
  // intentionally usable by every listener, even after a recent panel move.
  const url = await s.bringPanel(i.channelId, { cooldownMs: 2500, showMainPlayer: true });
  return i.editReply(`📌 Full radio player moved to the latest messages: ${url}`);
}
async function handleV82Button(i){
  const s=getStation(i),parts=i.customId.split(':'),act=parts[1],id=Number(parts[2]);
  const staffDrawers=['settings','appearance','dj','audiolab','library','failures'];
  if(['toggleSettings','community','close','qprev','qnext','appearance','dj','audio','library','failures','back'].includes(act)){
    if(['toggleSettings','appearance','dj','audio','library','failures','back'].includes(act))requireAdmin(i);
    if(act==='close'){openFor(i.user.id,'closed');return i.update({components:[{type:10,content:'Private menu closed. Use the main player to reopen it.'}]});}
    if(act==='qprev'||act==='qnext'){changePage(i.user.id,'queue',act==='qprev'?'prev':'next');return privateRedraw(i,s);}
    openFor(i.user.id,({toggleSettings:'settings',community:'top20',audio:'audiolab',back:'settings'}[act]||act));
    if(i.message?.flags?.has?.(MessageFlags.Ephemeral))return privateRedraw(i,s);
    return i.reply({...privatePayload(s,i.user.id),flags:privateMessage|MessageFlags.IsComponentsV2});
  }
  if(act==='bring'){
    await i.deferReply({flags:privateMessage});
    const url=await s.bringPanel(i.channelId);
    return i.editReply(`📌 Radio player moved here: ${url}`);
  }
  if(act==='heart'){
    const song=id===0?s.current:s.queue.snapshot().find(x=>x.id===id);
    if(!song||songFingerprint(song.url)!==parts[3])throw Error('This song changed since the panel was drawn. Please select the track again before liking it.');
    await i.deferReply({flags:privateMessage});
    const result=s.like(i.user.id,song.url);
    await s.updatePanel();
    return i.editReply({content:result.added?`❤️ You liked **${song.title}**. You have one permanent like for this song (${result.count} total).`:`❤️ You already liked **${song.title}**. Only one like per person per song is allowed.`,components:[{type:1,components:[{type:2,custom_id:`v83:liked:${id}`,label:'Liked',emoji:{name:'❤️'},style:3,disabled:true}]}]});
  }
  if(['up','down','next','position','replace','remove','vote'].includes(act)){
    if(!Number.isSafeInteger(id)||id<1)throw Error('Select an upcoming song, not Now Playing.');
    if(act==='position')throw Error('Queue order is locked.');
    if(act==='replace'){
      const song=s.queue.snapshot().find(x=>x.id===id);
      if(!song||song.auto||song.requestedBy!==i.user.id)throw Error('You can only replace your own queued song.');
      return i.showModal(editQueuedModal('replace',id,s.queue.length));
    }
    if(act==='vote')throw Error('Queue voting is disabled.');
    actionQueue(s,{action:act,id},i.user.id,false);
    if(act!=='remove'&&act!=='vote')stateFor(i.user.id).selectedId=id;
    return privateRedraw(i,s);
  }
  if(['tone','output','jingle','spotlight'].includes(act)){
    requireAdmin(i);return i.showModal(staffModal(act,s));
  }
  if(['auto','always','cover','progress','stop','refresh','limiter','leveling','prefetch','crossfade'].includes(act)){
    requireAdmin(i);
    if(act==='auto')s.setAuto(!s.autoEnabled);
    if(act==='always')s.toggleAlwaysOn();
    if(act==='cover')s.setCoverMode(s.coverMode==='thumbnail'?'large':s.coverMode==='large'?'off':'thumbnail');
    if(act==='progress')s.updateSetting('progress');
    if(act==='stop')s.disconnect(true);
    if(act==='limiter')s.setAudioSettings({limiter:!s.audioSettings.limiter});
    if(act==='leveling')s.setAudioSettings({leveling:!s.audioSettings.leveling});
    if(act==='prefetch')s.setAudioSettings({prefetch:!s.audioSettings.prefetch});
    if(act==='crossfade')s.setAudioSettings({crossfadeSeconds:(Number(s.audioSettings.crossfadeSeconds)||0)+1>5?0:Number(s.audioSettings.crossfadeSeconds||0)+1});
    return privateRedraw(i,s);
  }
  if(act==='health'){
    requireAdmin(i);const h=s.sampleAudioHealth();
    return i.reply({flags:privateMessage,content:`📊 **Audio Health** · ${h.live?'Playing':'Idle'}
Startup ${h.lastStartMs??'n/a'} ms · PCM wait ${h.pcmWaitMs??'n/a'} ms · Buffer ${h.prebufferMs} ms
Missed frames ${h.missedFrames} (sampled max ${h.maxMissedFrames}) · Event-loop p99 ${h.loopP99Ms} ms · Opus target ${Math.round(h.bitrate/1000)} kbps\nUDP ${h.voiceUdpPingMs??'n/a'} ms · Peak ${h.outputPeakDb??'n/a'} dBFS · Max reduction ${h.maxReductionDb??'n/a'} dB`});
  }
  throw Error('Unknown radio control.');
}
async function handleV82Modal(i){
  const s=getStation(i),parts=i.customId.split(':'),action=parts[1],id=Number(parts[2]);
  if(action==='positionSubmit'){
    throw Error('Queue order is locked.');
    const position=Number(i.fields.getTextInputValue('target').trim());
    await i.deferReply({flags:privateMessage});
    const message=actionQueue(s,{action:'position',id,position},i.user.id,true);
    s.selectQueueSong(id);await s.updatePanel();
    return i.editReply(`✅ ${message}`);
  }
  if(action==='replaceSubmit'){
    const url=i.fields.getTextInputValue('link');
    await i.deferReply({flags:privateMessage});
    const song=await s.replaceQueued(id,url,i.user.id,false);
    s.selectQueueSong(song.id);await s.updatePanel();
    return i.editReply(`✅ Replaced song #${id} with **${song.title}** — ${song.artist}. Its owner and queue position were kept.`);
  }
  throw Error('Unknown modal action.');
}
async function handleQueueControl(i) {
  const s=getStation(i);
  const parts=i.customId.split(':');
  const kind=parts[1],id=Number(parts[2]),page=Number(parts[3]),owner=parts[4];
  if(owner!==i.user.id)throw Error('This private queue manager belongs to another listener. Open your own with /queue.');
  if(kind==='close')return i.update({components:[{type:10,content:'Queue manager closed. Open it again with `/queue`.'}]});
  if(kind==='position'){
    throw Error('Queue order is locked.');
    if(!canManage(i))throw Error('Only server managers can reorder the queue.');
    return i.showModal(positionModal(id,page,owner,s.queue.length));
  }
  if(kind==='replace'){
    const song=s.queue.snapshot().find(t=>t.id===id);
    if(!song||song.auto||song.requestedBy!==i.user.id)throw Error('You can only replace your own queued song.');
    return i.showModal(replaceManagerModal(id,page,owner));
  }
  if(kind==='prev'||kind==='nextpage'||kind==='refresh'){
    const nextPage=kind==='prev'?page-1:kind==='nextpage'?page+1:page;
    return i.update(managerUpdate(s,i,nextPage,null));
  }
  const result=actionQueue(s,{action:kind,id},i.user.id,canManage(i));
  const index=s.queue.snapshot().findIndex(t=>t.id===id);
  return i.update(managerUpdate(s,i,Math.max(0,Math.floor((index<0?page*5:index)/5)),kind==='remove'?null:id,result));
}
async function handleQueueSelect(i){
  const s=getStation(i),parts=i.customId.split(':'),owner=parts[3];
  if(owner!==i.user.id)throw Error('This menu belongs to someone else.');
  return i.update(managerUpdate(s,i,Number(parts[2]),Number(i.values[0])));
}
async function handleQueueReplace(i){
  const s=getStation(i),parts=i.customId.split(':'),id=Number(parts[2]),page=Number(parts[3]),owner=parts[4];
  if(owner!==i.user.id)throw Error('This modal belongs to another member.');
  const original=s.queue.snapshot().find(t=>t.id===id);
  if(!original||original.auto||original.requestedBy!==i.user.id)throw Error('You can only replace your own queued song.');
  const url=i.fields.getTextInputValue('link').trim();
  if(parseTrackUrl(url).provider!=='suno')throw Error('Replace requires a Suno song link.');
  await i.deferReply({flags:privateMessage});
  const updated=await s.replaceQueued(id,url,i.user.id,false);
  return i.editReply(`✅ Replaced your song with **${updated.title}** — ${updated.artist}. Its place in the queue is unchanged.`);
}
async function handleQueuePosition(i){
  const s=getStation(i),parts=i.customId.split(':'),id=Number(parts[2]),page=Number(parts[3]),owner=parts[4];
  if(owner!==i.user.id)throw Error('This modal belongs to another user.');
  throw Error('Queue order is locked.');
  const target=Number(i.fields.getTextInputValue('target').trim());
  const result=actionQueue(s,{action:'position',id,position:target},i.user.id,canManage(i));
  const actual=s.queue.snapshot().findIndex(t=>t.id===id);
  const payload=managerUpdate(s,i,Math.floor(actual/5),id,result);
  if(i.isFromMessage?.())return i.update(payload);
  return i.reply({flags:privateMessage|MessageFlags.IsComponentsV2,...payload});
}
client.once(Events.ClientReady, async ready => {
  console.log(`✅ FAKE IT RADIO 10.0.3 online as ${ready.user.tag} | Application ${ready.user.id} | Guild ${guildId}`);
  ready.user.setActivity('Suno & community queue • /play', { type: ActivityType.Listening });
  try { await ready.rest.put(Routes.applicationGuildCommands(ready.user.id, guildId), { body: commands }); console.log(`✅ Registered ${commands.length} guild commands for FAKE IT RADIO 10.0.3`); }
  catch (e) { console.error('❌ Could not register commands', e); }
  try {
    const guild = await ready.guilds.fetch(guildId);
    station = new Station(guild, dataDir, { autoRejoin: process.env.AUTO_REJOIN !== 'false' });
    station.fightClub=new FightClub(station,dataDir);
    station.liveStudio=new LiveStudio(station);
    await station.autoRestore();
    // Avoid resetting an inline Discord video every ten seconds. Track changes
    // and actual queue/playback commands still refresh the shared player.
    setInterval(() => { if (station?.current && station.settings?.progress!==false && station.player.state.status!=='paused') void station.updatePanel(); else if (!station?.current && station?.autoEnabled) station.pump(); }, 10000).unref();
  } catch (e) { console.error('❌ Could not initialize radio:', e); }
});
client.on(Events.InteractionCreate, async i => {
  if (!i.isChatInputCommand() && !i.isButton() && !i.isModalSubmit() && !i.isStringSelectMenu()) return;
  try {
    if ((i.isChatInputCommand() && i.commandName==='fightclub') || i.customId?.startsWith('fc:')) {
      const s=getStation(i);if(!s.fightClub)throw Error('Fight Club is starting.');return await s.fightClub.handle(i);
    }
    if(i.isChatInputCommand()&&i.commandName==='livehost'){
      const s=getStation(i),ls=s.liveStudio,member=i.guild.members.cache.get(i.user.id);if(!liveStudioEnabled()||!ls)throw Error('Live Studio is disabled.');
      if(!canHost(member,i.guild))throw Error('Only staff or configured Live Studio hosts can use this command.');
      const sub=i.options.getSubcommand();
      if(sub==='stop'){ls.stop();return i.reply({flags:privateMessage,content:'Live Studio ended. The regular radio continues.'});}
      if(sub==='status')return i.reply({flags:privateMessage,content:ls.valid()?`Live Studio is running. Mode: ${ls.show.mode}.`:'No active Live Studio show.'});
      const code=ls.start(member,i.options.getString('title'));const base=String(process.env.LIVE_STUDIO_URL||'').replace(/\/$/,'');
      return i.reply({flags:privateMessage,content:`🎙️ **NOIZ LIVE STUDIO**\nOpen ${base?base+'/host/':'your Render service URL followed by /host/'} and enter this single-use code (expires in 5 minutes):\n\n\`${code}\`\nKeep the code private. Share only the broadcast window, never the control room.`});
    }
    if(station?.fightClub?.active)throw Error('NOIZ Fight Club is live. Normal radio controls are temporarily locked. Use /fightclub.');
    // Enforcement is server-side: disabled-looking buttons alone are not security.
    // This covers Add modals, saved old panels, menu buttons and private menus.
    if (!i.isChatInputCommand()) requireListener(i);
    if (i.isChatInputCommand() && !['diagnose','ytcheck','radiohelp','failures','audiohealth','register','unregister'].includes(i.commandName)) requireListener(i);
    if (i.isChatInputCommand()) return await handleCommand(i);
    if (i.isModalSubmit() && i.customId.startsWith('v896:')) return await handleV896Modal(i);
    if (i.isModalSubmit() && i.customId.startsWith('v85:')) return await handleV85Modal(i);
    if (i.isModalSubmit() && i.customId.startsWith('v83:')) return await handleV83Modal(i);
    if (i.isModalSubmit() && i.customId.startsWith('v82:')) return await handleV82Modal(i);
    if (i.isStringSelectMenu() && i.customId.startsWith('v896:')) return await handleV896Select(i);
    if (i.isStringSelectMenu() && i.customId.startsWith('v85:')) return await handleV85Select(i);
    if (i.isStringSelectMenu() && i.customId.startsWith('v84:')) return await handleV84Select(i);
    if (i.isStringSelectMenu() && i.customId.startsWith('v82:')) return await handleV82Select(i);
    if (i.isButton() && i.customId === VIEW_PLAYER_BUTTON_ID) return await handleNowPlayingButton(i);
    if (i.isButton() && i.customId.startsWith(NOW_PLAYING_LIKE_PREFIX)) return await handleNowPlayingLike(i);
    if (i.isButton() && i.customId.startsWith('v896:')) return await handleV896Button(i);
    if (i.isButton() && i.customId.startsWith('v85:')) return await handleV85Button(i);
    if (i.isButton() && i.customId.startsWith('v84:')) return await handleV84Button(i);
    if (i.isButton() && i.customId.startsWith('v82:')) return await handleV82Button(i);
    if (i.isModalSubmit() && i.customId.startsWith('qm:replaceSubmit:')) return await handleQueueReplace(i);
    if (i.isModalSubmit() && i.customId.startsWith('qm:positionSubmit:')) return await handleQueuePosition(i);
    if (i.isButton() && i.customId.startsWith(MANAGER_PREFIX)) return await handleQueueControl(i);
    if (i.isButton() && i.customId.startsWith('v70:tools:')) return await handleTools(i);
    if (i.isStringSelectMenu() && i.customId.startsWith('qm:select:')) return await handleQueueSelect(i);
    if (i.isModalSubmit() && i.customId === 'v94:privateSubmit') return await enqueue(i, i.fields.getTextInputValue('link'),null,{privateSong:true});
    if (i.isModalSubmit() && i.customId === 'v32:submit') return await enqueue(i, i.fields.getTextInputValue('link'));
    if (i.isModalSubmit() && i.customId === 'v32:removeSubmit') {
      const s = getStation(i), id = Number(i.fields.getTextInputValue('id'));
      if (!Number.isSafeInteger(id) || id < 1) throw Error('Enter a valid positive queue song ID.');
      const song = s.queue.remove(id, i.user.id, false);
      return i.reply({ flags: privateMessage, content: `🗑️ Removed **${song.title}**.` });
    }
    if (i.isStringSelectMenu() && i.customId === 'v50:removeSelect') { const s=getStation(i);const song=s.queue.remove(Number(i.values[0]),i.user.id,false);return i.update({content:`🗑️ Removed **${song.title}**.`,components:[]}); }
    if (i.isStringSelectMenu() && i.customId === 'v50:layout') {requireAdmin(i);const s=getStation(i);s.setLayout(i.values[0]);const {content,components}=settingsMenu(s);return i.update({content,components});}
    if (i.isStringSelectMenu() && i.customId === 'v33:theme') { requireAdmin(i); const s = getStation(i); s.setTheme(i.values[0]); const { content, components } = settingsMenu(s); return i.update({ content, components }); }
    if (i.isStringSelectMenu() && i.customId === 'v32:toggle') { requireAdmin(i); const s = getStation(i); const key = i.values[0]; s.updateSetting(key); const { content, components } = settingsMenu(s); return i.update({ content, components }); }
    if (i.isButton() && i.customId.startsWith('v32:')) return await handleButton(i);
  } catch (e) {
    console.error('[INTERACTION]', e);
    const message = '⚠️ ' + String(e.message || e).slice(0, 1200);
    try { if(i.deferred&&!i.replied&&(i.commandName==='fightclub'||i.customId?.startsWith('fc:'))) await i.editReply({content:message,embeds:[],components:[]}); else if (i.deferred || i.replied) await i.followUp({ flags: privateMessage, content: message }); else await i.reply({ flags: privateMessage, content: message }); }
    catch (replyErr) { console.error('[REPLY]', replyErr.message); }
  }
});
client.on(Events.MessageCreate,async message=>{try{const reply=await station?.liveStudio?.receive(message);if(reply)await message.reply({content:reply,allowedMentions:{parse:[],repliedUser:false}});}catch(e){console.warn('[LIVE CHAT]',e.message);}});
client.on(Events.VoiceStateUpdate,(oldState,newState)=>{if(newState.guild.id===guildId){station?.fightClub?.voiceChange(oldState,newState);station?.liveStudio?.valid();}});
client.on('error', e => console.error('[DISCORD]', e));
process.on('unhandledRejection', e => console.error('[UNHANDLED]', e));
function shutdown() { try { studioServer?.close();station?.fightClub?.shutdown();station?.shutdown(); } catch (e) { console.error('[SHUTDOWN]', e); } client.destroy(); process.exit(0); }
process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
await client.login(token);
