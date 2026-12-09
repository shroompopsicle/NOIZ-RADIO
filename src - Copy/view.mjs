/** FAKE IT RADIO 8.9 — structured, Discord-native Components V2 player.
 * Public panel state is shared: staff operations are independently authorized in index.mjs.
 * The read-only queue, requester-only song manager and rankings are distinct inline drawers.
 */
import { THEMES, THEME_OPTIONS } from './themes.mjs';
import { EQ_FREQUENCIES, AUDIO_PRESETS } from './audio-dsp.mjs';
import { songFingerprint } from './song-likes.mjs';
import { topLikedTracks, topLikedArtists } from './top-songs.mjs';
import { CHART_TABS, weeklyHot, risingTracks, uniqueFanArtists, underRadar, freshTracks, weeklyHallOfFame, personalLikedTracks, previousWeekPosition, chartMovement, chartWeekStart, genreTop } from './community-charts.mjs';
import { queueWaitSeconds } from './queue-estimate.mjs';
import { VIBE_EMOJIS, vibeTally } from './song-vibes.mjs';
import { isPrivateSong, nonClickableText } from './song-privacy.mjs';
import { queuePage, pageCount } from './paging.mjs';
export { queuePage, pageCount };
export const LAYOUT_OPTIONS=Object.freeze([{value:'minimal',label:'Minimal · Clean radio'},{value:'expanded',label:'Expanded · Album art and preview'}]);
export const DEFAULT_VISIBILITY=Object.freeze({cover:true,progress:true,add:true,skip:true,pause:true,shuffle:true,remove:true,auto:true,loop:true,history:true,like:true,stop:true,alwaysOn:true,bring:true,playlist:true});
export const DISPLAY_OPTIONS=Object.freeze({cover:'Song artwork',progress:'Live progress',add:'Add Track',skip:'Skip',pause:'Pause',shuffle:'Shuffle',remove:'Remove',auto:'AUTO',loop:'Loop',history:'History',like:'Like',stop:'Stop',alwaysOn:'24/7 mode',bring:'Bring Here',playlist:'Shared Playlist'});
export const FLAG_COMPONENTS_V2=32768;
export const QUEUE_ART_PAGE_SIZE=4;
export const QUEUE_TEXT_PAGE_SIZE=6;
export const REORDER_PAGE_SIZE=8;
export const TOP_PAGE_SIZE=10;
const T={row:1,button:2,select:3,section:9,text:10,thumb:11,gallery:12,separator:14,container:17};
const PRIMARY=1,SECONDARY=2,SUCCESS=3,DANGER=4;
export function safeText(value,limit=85){return String(value??'').replace(/[\r\n\t]/g,' ').trim().replace(/([*_~|`>])/g,'\\$1').slice(0,limit)||'Unknown';}
export function clock(seconds){if(seconds==null||!Number.isFinite(seconds)||seconds<0)return '--:--';const n=Math.floor(seconds);return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`;}
export function timeline(elapsed,duration,paused=false){
 const status=paused?'Ⅱ PAUSED':'▶ PLAYING';
 if(!Number.isFinite(duration)||duration<=0)return `${status} · ${clock(elapsed)} elapsed`;
 const filled=Math.max(0,Math.min(24,Math.round((Number(elapsed)||0)/duration*24)));
 return `${status} · **${clock(elapsed)} / ${clock(duration)}**\n\`${'▰'.repeat(filled)}${'▱'.repeat(24-filled)}\``;
}
const text=content=>({type:T.text,content});
const separator=()=>({type:T.separator,divider:true,spacing:1});
const button=(id,label,style=SECONDARY,disabled=false)=>({type:T.button,style,custom_id:/^v\d+:/.test(id)?id:`v32:${id}`,label,disabled});
const iconButton=(id,emoji,style=SECONDARY,disabled=false)=>({type:T.button,style,custom_id:/^v\d+:/.test(id)?id:`v32:${id}`,emoji:{name:emoji},disabled});
const row=components=>({type:T.row,components});
const choice=(id,placeholder,options)=>row([{type:T.select,custom_id:id,placeholder,options}]);
const accent=s=>parseInt((THEMES[s.theme]||THEMES.crimson).hot.slice(1),16);
const container=(s,components)=>({type:T.container,accent_color:accent(s),components});
const nav=(back=false)=>row([...(back?[button('v82:back','Back')]:[]),iconButton('v82:bring','📍'),button('v82:close','Close')]);
export function publicThumbnail(raw){
 if(!raw)return null;
 try{const u=new URL(raw);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&/^(?:(?:cdn\d*|images)\.suno\.ai|i\.ytimg\.com|img\.youtube\.com)$/i.test(u.hostname)?u.href:null;}catch{return null;}
}
const safeLinkTitle=value=>safeText(value,90).replace(/([\[\]\\])/g,'\\$1');
const artist=x=>safeText(x?.artist||'Unknown creator',55);
const visibleTitle=(s,x,n=75)=>isPrivateSong(s,x)?nonClickableText(safeText(x?.title,n)):safeText(x?.title,n);
const num=x=>Number.isFinite(Number(x))?Number(x):0;
export function likesFor(s,url){return Array.isArray(s.likes?.[url])?new Set(s.likes[url].map(String)).size:0;}
export function queueThumbnailEnabled(s){return s.queueThumbnails!==false;}
export function queuePageSize(s){return queueThumbnailEnabled(s)?QUEUE_ART_PAGE_SIZE:QUEUE_TEXT_PAGE_SIZE;}
const requestLabel=x=>x.auto?'AUTO DJ':/^\d{15,25}$/.test(String(x.requestedBy||''))?`<@${x.requestedBy}>`:'Community';
function queueTabs(active='queue'){
 return row([button('v896:queueTab:queue','View Queue',active==='queue'?PRIMARY:SECONDARY),button('v896:queueTab:mine','My Songs',active==='mine'?PRIMARY:SECONDARY),button('v896:queueTab:manage','Manage',active==='manage'?PRIMARY:SECONDARY)]);
}
function queueDrawer(s){
 if(s.panelQueueTab==='manage')return reorderDrawer(s,true);
 const full=s.queue?.snapshot?.()||[],mine=s.panelQueueTab==='mine';
 const tracks=mine?full.filter(x=>String(x.requestedBy)===String(s.panelUserId)):full;
 const count=tracks.length,images=queueThumbnailEnabled(s),pageSize=queuePageSize(s);
 const pages=Math.max(1,Math.ceil(count/pageSize)),page=Math.max(0,Math.min(pages-1,Math.floor(num(s.queuePanelPage))));
 const shown=tracks.slice(page*pageSize,(page+1)*pageSize);
 const body=[text(`### ${mine?'MY QUEUED SONGS':'VIEW QUEUE'} · ${count} ${mine?'yours':'upcoming'}\nPage **${page+1}/${pages}** · ${images?'Artwork visible':'Artwork hidden'} · Read-only`),queueTabs(mine?'mine':'queue')];
 if(!shown.length)body.push(text('The queue is empty. Close this view and select **Add Song** to request a track.'));
 else for(const [j,x] of shown.entries()){
   const position=page*pageSize+j+1;
   const absolute=full.findIndex(t=>t.id===x.id);
   const eta=queueWaitSeconds(s,absolute);
   const meta=`**${position}. ${visibleTitle(s,x,65)}**\n${artist(x)} · ${mine?`Queue #${absolute+1}`:`Requested by ${requestLabel(x)}`} · ETA ${eta===null?'unknown':`~${clock(eta)}`}${x.state==='pending'?' · Resolving link…':''}`;
   const cover=images?publicThumbnail(x.coverUrl):null;
   body.push(cover?{type:T.section,components:[text(meta)],accessory:{type:T.thumb,media:{url:cover}}}:text(meta));
 }
 body.push(row([button('v85:page:queue:prev','Previous',SECONDARY,page<=0),button('v85:page:queue:next','Next',SECONDARY,page>=pages-1),button('v85:page:queue:refresh','Refresh')]));
 body.push(nav());
 return container(s,body);
}
function reorderDrawer(s,fromHub=false){
 const tracks=s.queue?.snapshot?.()||[],count=tracks.length,pages=Math.max(1,Math.ceil(count/REORDER_PAGE_SIZE));
 const page=Math.max(0,Math.min(pages-1,Math.floor(num(s.reorderPanelPage))));
 const shown=tracks.slice(page*REORDER_PAGE_SIZE,(page+1)*REORDER_PAGE_SIZE);
 const selected=tracks.find(x=>x.id===s.panelSelectedId)||shown[0]||null;
 const ix=selected?tracks.findIndex(x=>x.id===selected.id):-1;
 const body=[text(`### MANAGE SONGS · ${count} upcoming tracks\nPage **${page+1}/${pages}** · Remove or replace **your own** queued songs. Order is locked.`),...(fromHub?[queueTabs('manage')]:[]),separator()];
 if(!shown.length)body.push(text('Nothing to manage. Close this view and add a song.'));
 else{
   body.push(choice('v85:select:reorder','Select a queued track',shown.map((x,j)=>({value:String(x.id),label:`${page*REORDER_PAGE_SIZE+j+1}. ${String(x.title||'Resolving link…').slice(0,72)}`,description:String(x.artist||'Suno creator').slice(0,95),default:x.id===selected?.id}))));
   body.push(text(`**Selected: #${ix+1} · ${visibleTitle(s,selected,70)}**\n${artist(selected)} · Requested by ${requestLabel(selected)}${selected.state==='pending'?' · Resolving link…':''}`));
   body.push(row([button(`v85:edit:replace:${selected.id}:${songFingerprint(selected.url)}`,'Replace My Song',PRIMARY),button(`v85:move:remove:${selected.id}:${songFingerprint(selected.url)}`,'Remove My Song',DANGER)]));
 }
 body.push(row([button('v85:page:reorder:prev','Previous',SECONDARY,page<=0),button('v85:page:reorder:next','Next',SECONDARY,page>=pages-1),button('v85:page:reorder:refresh','Refresh')]));
 body.push(nav());
 return container(s,body);
}
function settingsDrawer(s){
 return container(s,[text(`### SETTINGS · STAFF ONLY\nAUTO **${s.autoEnabled?'ON':'OFF'}** · 24/7 **${s.alwaysOn?'ON':'OFF'}** · ${s.layout==='expanded'?'Expanded':'Minimal'} view`),separator(),
   row([button('v82:auto',`AUTO ${s.autoEnabled?'ON':'OFF'}`,s.autoEnabled?SUCCESS:SECONDARY),button('v82:always',`24/7 ${s.alwaysOn?'ON':'OFF'}`,s.alwaysOn?SUCCESS:SECONDARY),button('v82:stop','Stop Radio',DANGER,!s.current&&!s.connection),button('v82:refresh','Refresh')]),
   row([button('v82:appearance','Appearance'),button('v82:dj','AUTO DJ'),button('v82:audio','Audio Lab'),button('v82:library','Library / Logs')]),nav()]);
}
function appearanceDrawer(s){
 const mode=s.coverMode || (s.settings?.cover===false?'off':s.layout==='expanded'?'large':'thumbnail');
 return container(s,[text('### APPEARANCE · STAFF ONLY\nPlayer cover art and queue thumbnails are separate controls.'),separator(),
   choice('v82:layout','Player layout',LAYOUT_OPTIONS.map(x=>({...x,default:s.layout===x.value}))),
   choice('v82:theme','Player accent',THEME_OPTIONS.map(x=>({...x,default:s.theme===x.value}))),
   choice('v84:covermode','Now Playing artwork',[{value:'thumbnail',label:'Small thumbnail · beside details',default:mode==='thumbnail'},{value:'large',label:'Large artwork · below details',default:mode==='large'},{value:'off',label:'Artwork hidden',default:mode==='off'}]),
   row([button('v85:queueArt',`Queue Thumbnails ${queueThumbnailEnabled(s)?'ON':'OFF'}`),button('v82:progress',s.settings?.progress===false?'Progress OFF':'Progress ON')]),nav(true)]);
}
function djDrawer(s){
 const modes=[['smart','Smart rotation'],['random','Random'],['discover','Discovery'],['favorites','Community favorites']].map(([value,label])=>({value,label,default:s.autoMode===value}));
 const moods=[['all','All genres'],['heavy','Heavy'],['industrial','Industrial'],['melodic','Melodic'],['chill','Chill']].map(([value,label])=>({value,label,default:(s.autoMood||'all')===value}));
 return container(s,[text(`### AUTO DJ · STAFF ONLY\nMode: **${String(s.autoMode||'smart').toUpperCase()}** · Mood: **${String(s.autoMood||'all').toUpperCase()}**\nStation ident: ${s.jingleUrl?'ON':'OFF'} · Spotlight: ${safeText(s.spotlightArtist||'Automatic',45)}`),separator(),
   choice('v82:mode','AUTO selection strategy',modes),choice('v82:mood','AUTO mood',moods),
   row([button('v82:jingle','Station Ident'),button('v82:spotlight','Creator Spotlight')]),nav(true)]);
}
function libraryDrawer(s){
 const history=(s.played||[]).slice(0,5).map((t,i)=>`${i+1}. ${visibleTitle(s,t,45)} — ${artist(t)}`).join('\n')||'_No recent plays._';
 const saved=(s.history||[]).slice(-5).reverse().map((t,i)=>`${i+1}. ${visibleTitle(s,t,45)} — ${artist(t)}`).join('\n')||'_No saved tracks._';
 return container(s,[text(`### LIBRARY · STAFF ONLY\n**RECENTLY PLAYED**\n${history}\n\n**SAVED SONGS**\n${saved}`),row([button('v82:failures','Recent Errors'),button('v896:export','Export Charts / Likes')]),nav(true)]);
}
function failuresDrawer(s){
 const lines=(s.recentFailures||[]).slice(0,8).map((x,i)=>`${i+1}. ${visibleTitle(s,x,40)} · ${safeText(x.reason,80)}`).join('\n')||'_No recent failures._';
 return container(s,[text(`### PLAYBACK DIAGNOSTICS · STAFF ONLY\n${lines}`),row([button('v82:library','Back to Library')]),nav(true)]);
}
export function audioLabDrawer(s){
 const a=s.audioSettings||{},eq=Array.isArray(a.eq)?a.eq:Array(7).fill(0);
 const summary=`### AUDIO LAB · REFERENCE SOUND · STAFF ONLY\n**7-BAND EQ:** ${EQ_FREQUENCIES.map((f,i)=>`${f>=1000?`${f/1000}k`:f}Hz ${eq[i]>0?'+':''}${eq[i]||0}`).join(' · ')} dB\nBass ${a.bass||0} · Treble ${a.treble||0} · Sub ${a.subBass||0} dB · Volume ${Math.round((s.volume??1)*100)}%\nOpus target ${Math.round((a.bitrate||96000)/1000)} kbps · Effective ${Math.round((s.audioHealth?.bitrate||96000)/1000)} kbps · Prebuffer ${a.bufferMs||500} ms · Crossfade ${a.crossfadeSeconds||0}s`;
 const bands=EQ_FREQUENCIES.map((f,i)=>({label:`${f>=1000?`${f/1000} kHz`:`${f} Hz`} · ${eq[i]>0?'+':''}${eq[i]||0} dB`,value:String(i)}));
 return container(s,[text(summary),separator(),
   choice('v82:preset','Reference quality or live EQ preset',Object.keys(AUDIO_PRESETS).map(value=>({value,label:`${value.replace(/-/g,' ').toUpperCase()}${a.preset===value?' ✓':''}`,default:a.preset===value}))),
   choice('v82:eqband','Select a frequency band to enter its gain',bands),
   row([button('v82:tone','Bass / Treble / Sub'),button('v82:output','Volume / Quality'),button('v82:health','Audio Health')]),
   row([button('v82:limiter',`Limiter ${a.limiter?'ON':'OFF'}`,a.limiter?SUCCESS:SECONDARY),button('v82:leveling',`Level ${a.leveling?'ON':'OFF'}`,a.leveling?SUCCESS:SECONDARY),button('v82:prefetch',`Prefetch ${a.prefetch?'ON':'OFF'}`,a.prefetch?SUCCESS:SECONDARY),button('v82:crossfade',`Fade ${a.crossfadeSeconds||0}s`)]),nav(true)]);
}
function songLink(track,station){
 if(isPrivateSong(station,track))return nonClickableText(safeText(track.title,65));
 try{const u=new URL(track.url);if(u.protocol==='https:'&&['suno.com','www.suno.com'].includes(u.hostname))return `[${safeLinkTitle(track.title)}](${u.href})`;}catch{}
 return safeText(track.title,65);
}
function top20Drawer(s){
 const songs=topLikedTracks(s,20),pages=Math.max(1,Math.ceil(songs.length/TOP_PAGE_SIZE));
 const page=Math.max(0,Math.min(pages-1,Math.floor(num(s.topPanelPage))));
 const items=songs.slice(page*TOP_PAGE_SIZE,(page+1)*TOP_PAGE_SIZE);
 const lines=items.map((x,j)=>`**${page*TOP_PAGE_SIZE+j+1}.** ${songLink(x.track,s)} — ${artist(x.track)} · ${x.count} ❤️`).join('\n');
 return container(s,[text(`### TOP 20 · COMMUNITY FAVORITES\nEach listener contributes one like per song. Page **${page+1}/${pages}**.`),separator(),text(lines||'No liked songs yet. Listen and press **Like** on the main player.'),row([button('v85:page:top20:prev','Previous',SECONDARY,page<=0),button('v85:page:top20:next','Next',SECONDARY,page>=pages-1),button('v85:page:top20:refresh','Refresh')]),row([button('v85:open:topartists','Top 20 Artists')]),nav()]);
}
function topArtistsDrawer(s){
 const rows=topLikedArtists(s,20);
 const lines=rows.map((x,j)=>`**${j+1}.** ${safeText(x.artist,75)} · ${x.count} ❤️`).join('\n');
 return container(s,[text('### TOP 20 ARTISTS\nTotal ❤️ across every liked song by each creator.'),separator(),text(lines||'No artist likes yet.'),row([button('v85:open:top20','Top 20 Songs')]),nav()]);
}

function chartsDrawer(s){
 const active=CHART_TABS.includes(s.panelChartTab)?s.panelChartTab:'alltime';
 const now=Date.now();
 const chartNames={alltime:'All Time',weekly:'Weekly Hot 20',rising:'Rising 20',artists:'Top Artists',fans:'Unique Fans',underrated:'Hidden Gems',fresh:'New Releases',hall:'Hall of Fame',genre:'Genre Top 10'};
 const tabButton=tab=>button(`v896:chartTab:${tab}`,chartNames[tab],active===tab?PRIMARY:SECONDARY);
 const rows=[row(CHART_TABS.slice(0,5).map(tabButton)),row(CHART_TABS.slice(5).map(tabButton))];
 const page=Math.max(0,Math.floor(num(s.topPanelPage))),from=page*TOP_PAGE_SIZE;
 let data=[],notice='',lines=[],total=0;
 if(active==='alltime'){data=topLikedTracks(s,20);notice='Permanent Likes · one vote per listener.';}
 if(active==='weekly'){data=weeklyHot(s,now);notice='Only Likes recorded since this Monday (South Africa time). Legacy votes remain All Time.';}
 if(active==='rising'){data=risingTracks(s,now);notice='Last 7 days, ranked by new Likes ÷ √(total plays); new release tracking only.';}
 if(active==='underrated'){data=underRadar(s);notice='At least 2 Likes and 3 plays; ranked by Likes per play.';}
 if(active==='fresh'){data=freshTracks(s,now);notice='Tracks first added in the last 48 hours.';}
 if(active==='genre'){data=genreTop(s,s.panelGenre||'heavy',10);notice=`Only creator/staff-tagged ${String(s.panelGenre||'heavy').toUpperCase()} tracks. Tagging is available with /tag.`;}
 if(['alltime','weekly','rising','underrated','fresh','genre'].includes(active)){
   total=data.length;
   lines=data.slice(from,from+TOP_PAGE_SIZE).map((x,j)=>{
     const movement=active==='weekly'?` ${chartMovement(from+j+1,previousWeekPosition(s,x.track.url,now))}`:'';
     const detail=active==='underrated'?` · ${x.plays} plays`:active==='rising'?` · score ${x.score.toFixed(2)}`:'';
     return `**${from+j+1}.** ${songLink(x.track,s)} — ${artist(x.track)} · ${x.count} ❤️${movement}${detail}`;
   });
 }
 if(active==='artists'||active==='fans'){
   data=active==='artists'?topLikedArtists(s,20):uniqueFanArtists(s,20);
   notice=active==='artists'?'Sum of unique song Likes across each creator’s catalog.':'One person counts once per creator, regardless of songs liked.';
   total=data.length;
   lines=data.slice(from,from+TOP_PAGE_SIZE).map((x,j)=>`**${from+j+1}.** ${safeText(x.artist,60)} · ${x.count} ${active==='fans'?'fans':'❤️'}${active==='fans'?` · ${x.tracks} liked tracks`:''}`);
 }
 if(active==='hall'){
   data=weeklyHallOfFame(s,now,12);total=data.length;
   notice='Completed calendar weeks only; historical chart history begins with v8.9.6.';
   lines=data.slice(from,from+TOP_PAGE_SIZE).map(x=>`🏆 **Week of ${new Date(x.weekStart+2*3600000).toISOString().slice(0,10)}** — ${songLink(x.track,s)} · ${artist(x.track)} · ${x.count} ❤️`);
 }
 const pages=Math.max(1,Math.ceil(total/TOP_PAGE_SIZE)),safePage=Math.min(page,pages-1);
 if(safePage!==page){lines=[];}
 const lastWinner=weeklyHallOfFame(s,now,1)[0];
 const winnerNote=lastWinner?`\n🏆 Last week's song: ${songLink(lastWinner.track,s)} — ${artist(lastWinner.track)}`:'';
 return container(s,[text(`### 📊 NOIZ CHARTS · ${chartNames[active]}\n${notice}${winnerNote}`),...rows,separator(),text(lines.join('\n')||'_Nothing here yet. Keep listening and liking tracks!_'),
   row([button('v896:chartPage:prev','Previous',SECONDARY,page<=0),button('v896:chartPage:next','Next',SECONDARY,page>=pages-1),button('v896:chartPage:refresh',`Page ${Math.min(page+1,pages)}/${pages}`)]),
   ...(active==='genre'?[choice('v896:genreSelect','Choose a tagged genre',['heavy','industrial','melodic','chill'].map(genre=>({label:genre.toUpperCase(),value:genre,default:(s.panelGenre||'heavy')===genre})))]:[]),
   row([button('v896:roulette','🎲 Surprise Me'),button('v896:open:explore','Explore Library')]),nav()]);
}
function personalDrawer(s){
 const id=s.panelUserId||'';
 const liked=personalLikedTracks(s,id,20),favorites=s.library?.userFavorites?.(id)||[];
 const mine=(s.queue?.snapshot?.()||[]).filter(x=>String(x.requestedBy)===String(id));
 const playing=s.current;
 const likedNow=playing?!!s.hasLiked?.(id,playing.url)||(s.likes?.[playing.url]||[]).includes(id):false;
 const yours=mine.map((x,j)=>`${j+1}. ${visibleTitle(s,x,48)} — ${artist(x)}`).join('\n')||'_No queued requests._';
 const likeLines=liked.slice(0,10).map((x,j)=>`${j+1}. ${songLink(x.track,s)} — ${artist(x.track)}`).join('\n')||'_Like a song to start your chart._';
 const favLines=favorites.slice(0,3).map((x,j)=>`${j+1}. ${songLink(x,s)} — ${artist(x)}`).join('\n')||'_Use /favorite on a song to save it._';
 return container(s,[text(`### 🖤 MY RADIO · PRIVATE\n**Now Playing:** ${playing?(likedNow?'❤️ You liked this song':'🤍 Not yet liked'):'No song is playing'}\n**Your queue:** ${mine.length}/2 · **Your liked songs:** ${Object.entries(s.likes||{}).filter(([,u])=>Array.isArray(u)&&u.includes(id)).length} · **Saved favorites:** ${favorites.length}`),separator(),text(`**YOUR UPCOMING REQUESTS**\n${yours}\n\n**YOUR TOP LIKES**\n${likeLines}`),text(`**SAVED FAVORITES**\n${favLines}`),
  row([button('v896:open:queue','My Queue'),button('v896:open:charts','Charts'),button('v896:roulette','🎲 Discover')]),nav()]);
}
function exploreDrawer(s){
 const term=String(s.panelSearchTerm||'').trim(),matches=(s.library?.find?.(term,20)||[]).filter(x=>x.provider==='suno').slice(0,10);
 const lines=matches.map((x,j)=>`${j+1}. ${songLink(x,s)} — ${artist(x)} · ${x.plays||0} plays`).join('\n')||'_No matches in the Suno music library._';
 return container(s,[text(`### 🔎 EXPLORE LIBRARY\n${term?`Searching for **${safeText(term,55)}**`:'Recently played and added songs'} · Public links only; Private track URLs remain hidden.`),separator(),text(lines),
  row([button('v896:search','Search by Title / Creator'),button('v896:roulette','🎲 Surprise Me')]),row([button('v896:open:charts','Charts')]),nav()]);
}

function vibeDrawer(s){
 const track=s.current;
 if(!track)return container(s,[text('### VIBE CHECK\nNothing is playing right now.'),nav()]);
 const choice=s.vibeReactions?.[track.url]?.[s.panelUserId]||null,tally=vibeTally(s.vibeReactions,track.url);
 const counts=Object.entries(VIBE_EMOJIS).map(([kind,emoji])=>`${emoji} ${tally[kind]}`).join(' · ');
 return container(s,[text(`### 🎉 VIBE CHECK · ${visibleTitle(s,track,65)}\nReactions are separate from permanent song Likes. One reaction per person per song; tap yours again to remove it.\n**Community:** ${counts}\n**You:** ${choice?VIBE_EMOJIS[choice]:'No reaction yet'}`),separator(),
  row(Object.entries(VIBE_EMOJIS).map(([kind,emoji])=>({type:T.button,style:choice===kind?SUCCESS:SECONDARY,custom_id:`v896:react:${songFingerprint(track.url)}:${kind}`,emoji:{name:emoji}}))),nav()]);
}
function autoDrawer(s){
 const upcoming=s.queue?.snapshot?.()||[],next=upcoming[0];
 const status=`### AUTO DJ · STATION STATUS\n**${s.autoEnabled?'ON':'OFF'}** · ${String(s.autoMode||'smart').toUpperCase()} mode · ${String(s.autoMood||'all').toUpperCase()} mood\n24/7: **${s.alwaysOn?'ON':'OFF'}** · ${upcoming.length} songs waiting\n${next?`Next queued: **${visibleTitle(s,next,70)}** — ${artist(next)}`:'The next AUTO choice will be made after the request queue empties.'}\n\nAUTO settings can be changed by moderators using **Settings**.`;
 return container(s,[text(status),nav()]);
}
function mainPlayer(s,{coverAttachment=null}={}){
 const settings={...DEFAULT_VISIBILITY,...s.settings},playing=s.current,paused=s.player?.state?.status==='paused';
 const coverMode=s.coverMode || (settings.cover===false?'off':s.layout==='expanded'?'large':'thumbnail');
 const upcoming=s.queue?.snapshot?.()||[],queued=upcoming.length,components=[];
 if(playing){
   const title=visibleTitle(s,playing,90),provider=playing.provider==='youtube'?'YOUTUBE':'SUNO';
   let heading=title;
   try{const u=new URL(playing.url);if(!isPrivateSong(s,playing)&&u.protocol==='https:'&&/^(?:suno\.com|www\.suno\.com|www\.youtube\.com|youtube\.com|youtu\.be)$/.test(u.hostname))heading=`[${safeLinkTitle(playing.title)}](${u.href})`;}catch{}
   components.push(text(`## ${heading}`));
   components.push(separator());
   const details=`**${artist(playing)}** · ${provider}\nRequested by ${requestLabel(playing)} · Length ${clock(playing.duration)}`;
   const cover=coverMode!=='off'?(coverAttachment?`attachment://${coverAttachment}`:publicThumbnail(playing.coverUrl)):null;
   if(cover&&coverMode==='thumbnail')components.push({type:T.section,components:[text(details)],accessory:{type:T.thumb,media:{url:cover}}});
   else{components.push(text(details));if(cover&&coverMode==='large')components.push({type:T.gallery,items:[{media:{url:cover},description:`Artwork for ${title}`}]});}
   if(settings.progress)components.push(text(timeline(Number(s.progress?.()||0),playing.duration,paused)));
 }else{
   const next=upcoming[0],last=s.played?.[0];components.push(text('## READY FOR THE NEXT TRACK'));components.push(separator());
   components.push(text(`${s.connection?'Connected and ready':'Join a voice channel to start the radio'}${next?`\nUp next: **${visibleTitle(s,next,70)}**`:last?`\nLast played: **${visibleTitle(s,last,70)}**`:'\nThe queue is empty — select **Add Song** to request a track.'}`));
 }
 components.push(text(`**${queued} in queue** · AUTO ${s.autoEnabled?'ON':'OFF'} (${String(s.autoMode||'smart').toUpperCase()}) · 24/7 ${s.alwaysOn?'ON':'OFF'}${s.loopTrack?' · LOOP ON':''}`));
 if(playing){
   const t=vibeTally(s.vibeReactions,playing.url);
   const summary=Object.entries(VIBE_EMOJIS).filter(([key])=>t[key]>0).map(([key,emoji])=>`${emoji} ${t[key]}`).join(' · ');
   if(summary)components.push(text(`**Community vibe:** ${summary}`));
 }
 if(s.layout==='expanded'&&upcoming.length){const preview=upcoming.slice(0,3).map((x,n)=>`${n+1}. ${visibleTitle(s,x,50)} — ${artist(x)}`).join('\n');components.push(text(`**UP NEXT**\n${preview}${upcoming.length>3?`\n+${upcoming.length-3} more`:''}`));}
 components.push(separator());
 components.push(row([
   iconButton('pause',paused?'▶️':'⏸️',PRIMARY,!playing),
   iconButton('skip','⏭️',SECONDARY,!playing),
   iconButton('loop','🔁',s.loopTrack?SUCCESS:SECONDARY)
 ]));
 components.push(separator());
 components.push(row([button('add','Add Song',SUCCESS),button('private','Private',PRIMARY),button('v896:open:queue','Queue',PRIMARY),button('v896:open:charts','Charts')]));
 components.push(separator());
 components.push(row([button(`v85:like:${songFingerprint(playing?.url)}`,'Like',SECONDARY,!playing),button('v896:open:vibe','Vibe'),button('v896:open:personal','My Radio'),button('v85:open:auto','Auto')]));
 components.push(row([...(s.fightClub?[{type:2,style:2,custom_id:'fc:submit',label:'Fight Club'},{type:2,style:2,custom_id:'fc:results',label:'Results'},{type:2,style:2,custom_id:'fc:host',label:'Host'}]:[]),iconButton('v82:toggleSettings','⚙️'),iconButton('bring','📍')]));
 // Keep each Discord V2 container under ten direct children; a single public
 // message can contain two styled containers without opening a new message.
 const split=components.findIndex(x=>x.type===T.row&&x.components?.some(b=>b.custom_id==='v32:add'));
 const head=components.slice(0,split),tail=components.slice(split);
 // The large-cover + queued-preview + reaction summary can exceed Discord's
 // ten-direct-children-per-container limit; shift its trailing separator.
 while(head.length>10)tail.unshift(head.pop());
 return [container(s,head),container(s,tail)];
}
function compactNowPlaying(s){
 const playing=s.current,heading=playing?`**${visibleTitle(s,playing,75)}** — ${artist(playing)}`:'No song currently playing';
 return container(s,[text(`**NOW PLAYING** · ${heading}\n${s.queue?.length??s.queue?.snapshot?.()?.length??0} in queue · AUTO ${s.autoEnabled?'ON':'OFF'}`)]);
}
export function panelPayload(station,{coverAttachment=null}={}){
 const s=station,drawer=s.panelDrawer||'closed';
 if(s.fightClub?.active)return {flags:FLAG_COMPONENTS_V2,components:[container(s,[text('## ⚔ NOIZ FIGHT CLUB LIVE'),text('Normal radio is temporarily suspended. Your queue is preserved. Join the arena or open Fight Club controls.'),row([{type:2,style:1,custom_id:'fc:host',label:'Host control'},{type:2,style:2,custom_id:'fc:results',label:'Results'}])])],allowedMentions:{parse:[]}};
 const drawers={queue:queueDrawer,reorder:reorderDrawer,settings:settingsDrawer,appearance:appearanceDrawer,dj:djDrawer,audiolab:audioLabDrawer,library:libraryDrawer,failures:failuresDrawer,community:top20Drawer,top20:top20Drawer,topartists:topArtistsDrawer,charts:chartsDrawer,personal:personalDrawer,vibe:vibeDrawer,explore:exploreDrawer,autoStatus:autoDrawer};
 const components=drawer==='closed'||!drawers[drawer]?mainPlayer(s,{coverAttachment}):[compactNowPlaying(s),drawers[drawer](s)];
 return {flags:FLAG_COMPONENTS_V2,components,allowedMentions:{parse:[]}};
}
