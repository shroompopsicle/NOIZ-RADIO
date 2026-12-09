/** Keep native static/animated cover attachments on the same Discord message across edits. */
import {panelPayload} from './view.mjs';
function findAttachment(message,name){
  const attachments=message?.attachments;if(!attachments||!name)return null;
  if(typeof attachments.find==='function')return attachments.find(a=>a.name===name)||null;
  if(Array.isArray(attachments))return attachments.find(a=>a.name===name)||null;
  return Object.values(attachments).find(a=>a?.name===name)||null;
}
function activeMedia(station){
  const mode=station.coverMode||(station.settings?.cover===false?'off':station.layout==='expanded'?'large':'thumbnail');
  if(mode==='off'||station.fightClub?.active)return null;
  const animation=station.panelAnimation;
  if(animation?.track===station.current&&animation.asset&&!animation.uploadFailed)return {kind:'cover',...animation.asset};
  const job=station.panelArtwork;
  if(job?.track===station.current&&job.asset&&!job.uploadFailed)return {kind:'cover',...job.asset};
  return null;
}
export function panelMediaPayload(station,oldMessage=null,{move=false,interaction=false}={}){
  let ready=activeMedia(station),existing=!move&&ready?findAttachment(oldMessage,ready.name):null;
  // A component interaction cannot upload a new file; keep the verified static
  // cover until the scheduled edit can replace it with the animation.
  if(interaction&&!existing&&ready){const fallback=station.panelArtwork;const retained=fallback?.track===station.current&&!fallback.uploadFailed&&findAttachment(oldMessage,fallback.asset?.name);if(retained){ready={kind:'cover',...fallback.asset};existing=retained;}}
  const uploading=!!ready&&!existing&&!interaction&&(!station.panelDrawer||station.panelDrawer==='closed');
  const visible=!!ready&&(!!existing||uploading);
  const payload=panelPayload(station,{coverAttachment:visible&&ready.kind==='cover'?ready.name:null});
  if(uploading)payload.files=[{attachment:ready.buffer,name:ready.name}];
  if(oldMessage&&!move)payload.attachments=existing?[{id:existing.id}]:[];
  return payload;
}
export function needsPanelVideoUpload(station,message){
  const ready=activeMedia(station);return !!ready&&(!station.panelDrawer||station.panelDrawer==='closed')&&!findAttachment(message,ready.name);
}
