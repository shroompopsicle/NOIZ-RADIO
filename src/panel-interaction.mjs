/** FAKE IT RADIO 8.4: update the clicked V2 panel in the interaction response.
 * Using deferUpdate() followed by a separate REST edit can leave Discord displaying
 * stale state while interval, persistence, and queued edits overtake each other.
 * A component UPDATE response acknowledges the click and replaces that same message.
 */
import { panelMediaPayload, needsPanelVideoUpload } from './panel-media-payload.mjs';
export async function updateInteractivePanel(interaction, station) {
  // Cancel the pending burst edit: this interaction already renders the latest state.
  if (station.panelTimer) {
    clearTimeout(station.panelTimer);
    station.panelTimer = null;
  }
  // Mark an interactive revision so a background message edit in flight can
  // detect that it was overtaken by the user's click.
  station.panelRevision=(station.panelRevision||0)+1;
  // Do not point an interaction at a video not yet attached to this message.
  const payload = panelMediaPayload(station,interaction.message,{interaction:true});
  const { flags: _v2Flag, ...edit } = payload;
  // A Components V2 message stays V2; editing doesn't need a new flag.
  await interaction.update(edit);
  // The clicked message reflects Discord’s current attachment list. If the
  // interaction removed any attachment, force the next REST edit to fetch it.
  if(station.panelMessage?.id===interaction.message.id){
    const retained=new Set((payload.attachments||[]).map(a=>a.id));
    if(interaction.message.attachments?.some?.(a=>!retained.has(a.id)))station.panelMessage=null;
  }
  if(needsPanelVideoUpload(station,interaction.message))station.changed();
  // A background refresh may have started before the click; redraw after it ends.
  if (station.panelBusy) station.panelAgain = true;
}
