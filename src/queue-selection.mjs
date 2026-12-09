/** Validate the exact queued song a Discord editor button was drawn for.
 * A queue ID alone is insufficient after replacements or a process restart.
 */
import { songFingerprint } from './song-likes.mjs';
export function requireSelectedQueueTrack(queue,selectedId,id,fingerprint){
  if(!Number.isSafeInteger(id)||id<1)throw Error('Invalid song selection.');
  const track=queue.snapshot().find(x=>x.id===id);
  if(!track)throw Error('The selected song is no longer queued. Open Manage Songs again.');
  if(!fingerprint||songFingerprint(track.url)!==fingerprint)throw Error('The song link changed. Select it again before editing.');
  if(selectedId!==id)throw Error('The queue selection changed. Select that song again before editing.');
  return track;
}
export function requireModalQueueTrack(queue,id,fingerprint){
  if(!Number.isSafeInteger(id)||id<1)throw Error('Invalid song selection.');
  const track=queue.snapshot().find(x=>x.id===id);
  if(!track||!fingerprint||songFingerprint(track.url)!==fingerprint)
    throw Error('The queued song changed since you opened the form. Refresh Manage Songs and try again.');
  return track;
}
