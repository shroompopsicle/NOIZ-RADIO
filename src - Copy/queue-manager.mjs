/** FAKE IT RADIO 7 — native private Discord Components V2 queue manager.
 * Discord select options cannot display cover images. Each visible track has a
 * Section/Thumbnail, and every mutation is authorised against live queue IDs.
 */
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder, MessageFlags, PermissionFlagsBits, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { publicThumbnail, safeText, clock } from './view.mjs';
import { THEMES } from './themes.mjs';
import { actionPolicy, actionQueue } from './queue-actions.mjs';
export { actionPolicy, actionQueue } from './queue-actions.mjs';
export const MANAGER_SIZE = 5;
export const MANAGER_PREFIX = 'qm:';
const cap=(s,n)=>String(s??'Unknown').replace(/[\r\n\t]/g,' ').slice(0,n);
const pageOf=(page,count)=>Math.max(0,Math.min(Number.isInteger(Number(page))?Number(page):0,Math.max(0,Math.ceil(count/MANAGER_SIZE)-1)));
const txt=content=>({type:10,content});
const rgb=hex=>parseInt(hex.slice(1),16);
const button=(custom_id,label,emoji,style,disabled=false)=>new ButtonBuilder().setCustomId(custom_id).setLabel(label).setEmoji({name:emoji}).setStyle(style).setDisabled(Boolean(disabled));
export function managerView(s,{page=0,selectedId=null,ownerId,mod=false,notice=''}={}){
 const tracks=s.queue.snapshot(),count=tracks.length,p=pageOf(page,count);
 const shown=tracks.slice(p*MANAGER_SIZE,(p+1)*MANAGER_SIZE);
 const chosen=shown.find(t=>t.id===Number(selectedId))||shown[0]||null;
 const chosenId=chosen?.id??0,idx=tracks.findIndex(t=>t.id===chosenId);
 const theme=THEMES[s.theme]||THEMES.crimson;
 const panel=[txt(`## 🎚️ MANAGE MY SONGS\n**${count} tracks** · Page ${p+1} of ${Math.max(1,Math.ceil(count/MANAGER_SIZE))} · Your requests: **${s.queue.queuedBy(ownerId)}/2** · Private`),{type:14,divider:true,spacing:1}];
 if(notice)panel.push(txt(`✅ ${safeText(notice,200)}`));
 for(const [j,t] of shown.entries()){
   const selected=t.id===chosenId,mark=selected?'🔴':'▫️';
   const provider=t.provider==='youtube'?'YOUTUBE':'SUNO';
   const line=`${mark} **${p*MANAGER_SIZE+j+1}. ${safeText(t.title,70)}**\n${safeText(t.artist||'Unknown creator',52)} · ${provider}${Number.isFinite(t.duration)?` · ${clock(t.duration)}`:''}${t.votes?.length?` · ↑ ${t.votes.length}`:''}`;
   const cover=publicThumbnail(t.coverUrl);
   if(cover)panel.push({type:9,components:[txt(line)],accessory:{type:11,media:{url:cover},description:`Artwork for ${cap(t.title,70)}`}});
   else panel.push(txt(line));
 }
 if(!shown.length)panel.push(txt('**No upcoming requests.**\nUse Add or `/play` to queue a song.'));
 if(shown.length){
   panel.push({type:14,divider:true,spacing:1});
   panel.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
     .setCustomId(`qm:select:${p}:${ownerId}`).setPlaceholder('Select a track to manage')
     .addOptions(shown.map((t,j)=>({label:`${p*MANAGER_SIZE+j+1}. ${cap(t.title,75)}`,description:cap(t.artist||'Unknown creator',95),value:String(t.id),default:t.id===chosenId,emoji:{name:'🎵'}})))).toJSON());
   const policy=actionPolicy(chosen,ownerId,mod);
   panel.push(new ActionRowBuilder().addComponents(
    button(`qm:replace:${chosenId}:${p}:${ownerId}`,'Replace My Song','🔄',ButtonStyle.Primary,!policy.replace),
    button(`qm:remove:${chosenId}:${p}:${ownerId}`,'Remove My Song','🗑️',ButtonStyle.Danger,!policy.remove)
   ).toJSON());
 }
 panel.push(new ActionRowBuilder().addComponents(
   button(`qm:prev:0:${p}:${ownerId}`,'Back','◀️',ButtonStyle.Secondary,p===0),
   button(`qm:nextpage:0:${p}:${ownerId}`,'Next page','▶️',ButtonStyle.Secondary,p>=Math.ceil(count/MANAGER_SIZE)-1),
   button(`qm:refresh:0:${p}:${ownerId}`,'Refresh','🔄',ButtonStyle.Secondary),
   button(`qm:close:0:${p}:${ownerId}`,'Close','✖️',ButtonStyle.Secondary)
 ).toJSON());
 return {components:[{type:17,accent_color:rgb(theme.hot),components:panel}],allowedMentions:{parse:[]}};
}
export function privateManager(s,i){return {flags:MessageFlags.Ephemeral|MessageFlags.IsComponentsV2,...managerView(s,{ownerId:i.user.id,mod:Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)||i.memberPermissions?.has(PermissionFlagsBits.Administrator))})};}
export function positionModal(songId,page,ownerId,max){return new ModalBuilder().setCustomId(`qm:positionSubmit:${songId}:${page}:${ownerId}`).setTitle('Move track to queue position').addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('target').setLabel(`Position (1–${max})`).setPlaceholder('1').setRequired(true).setStyle(TextInputStyle.Short).setMaxLength(3)));}

export function replaceManagerModal(songId,page,ownerId){
 return new ModalBuilder().setCustomId(`qm:replaceSubmit:${songId}:${page}:${ownerId}`)
  .setTitle('Replace your queued song').addComponents(new ActionRowBuilder().addComponents(
   new TextInputBuilder().setCustomId('link').setLabel('New Suno song link').setMaxLength(500).setRequired(true).setStyle(TextInputStyle.Short)));
}
