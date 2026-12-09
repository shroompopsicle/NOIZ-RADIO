/** Private secondary controls, so the public on-air panel stays minimal. */
import { THEMES } from './themes.mjs';
const txt=content=>({type:10,content});
const btn=(id,label,emoji,style=2,disabled=false)=>({type:2,custom_id:`v70:tools:${id}`,label,emoji:{name:emoji},style,disabled});
const row=components=>({type:1,components});
export function toolbox(s,{notice=''}={}){
 const playing=Boolean(s.current),enabledAuto=Boolean(s.autoEnabled),alwaysOn=Boolean(s.alwaysOn);
 const theme=THEMES[s.theme]||THEMES.crimson;
 const panel=[txt(`## ⚙️ RADIO CONTROLS\nAUTO **${enabledAuto?'ON':'OFF'}** · 24/7 **${alwaysOn?'ON':'OFF'}** · ${s.layout==='expanded'?'Expanded':'Minimal'} view`),{type:14,divider:true,spacing:1}];
 if(notice)panel.push(txt(`**${String(notice).slice(0,250)}**`));
 panel.push(row([
  ...(s.settings?.auto===false?[]:[btn('auto',enabledAuto?'AUTO ON':'AUTO OFF','🤖',enabledAuto?3:2)]),
  ...(s.settings?.alwaysOn===false?[]:[btn('always',alwaysOn?'24/7 ON':'24/7 OFF','📡',alwaysOn?3:2)]),
  btn('layout',s.layout==='expanded'?'Minimal view':'Expanded view','🖼️'),
 ]));
 const extras=[
  ...(s.settings?.like===false?[]:[btn('like','Like','❤️',2,!playing)]),
  ...(s.settings?.history===false?[]:[btn('history','History','🕘')]),
  ...(s.settings?.playlist===false?[]:[btn('playlist','Playlist','📚')]),
  ...(s.settings?.bring===false?[]:[btn('bring','Bring here','📌')]),
 ];
 if(extras.length)panel.push(row(extras));
 panel.push(row([
  ...(s.settings?.stop===false?[]:[btn('stop','Stop','⏹️',4,!playing&&!s.connection)]),
  btn('settings','Display settings','🎨'),
  btn('audiolab','Audio Lab','🎚️'),
  btn('refresh','Refresh','🔄'),
  btn('close','Close','✖️'),
 ]));
 return {components:[{type:17,accent_color:parseInt(theme.hot.slice(1),16),components:panel}],allowedMentions:{parse:[]}};
}
export function privateToolbox(s,opts){return {flags:64|32768,...toolbox(s,opts)};}
