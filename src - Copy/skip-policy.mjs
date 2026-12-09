/** Ordinary listeners may skip only the manually requested song they own.
 * Staff retain moderation skip; AUTO DJ has no member owner.
 */
export function assertCanSkip(current,userId,isStaff=false){
  if(!current)throw Error('Nothing is currently playing.');
  if(!isStaff&&(current.auto||!userId||current.requestedBy!==userId))
    throw Error('You may only skip a song that you requested. AUTO DJ tracks and other members’ songs cannot be skipped.');
  return true;
}
