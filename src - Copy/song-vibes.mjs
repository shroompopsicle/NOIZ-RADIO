/** One non-ranking expressive reaction per listener per track. */
export const VIBE_EMOJIS=Object.freeze({fire:'🔥',guitar:'🎸',dance:'💃',wow:'😮',heart:'🖤'});
export function reactToSong(vibes,userId,url,kind){
  if(!/^\d{15,25}$/.test(String(userId))||!url||!Object.hasOwn(VIBE_EMOJIS,kind))throw Error('Invalid reaction.');
  if(!vibes[url]||typeof vibes[url]!=='object')vibes[url]={};
  const previous=vibes[url][userId]||null;
  if(previous===kind)delete vibes[url][userId]; // tap again to remove
  else vibes[url][userId]=kind;
  if(!Object.keys(vibes[url]).length)delete vibes[url];
  return {kind:previous===kind?null:kind,changed:true};
}
export function vibeTally(vibes,url){
  const tally=Object.fromEntries(Object.keys(VIBE_EMOJIS).map(k=>[k,0]));
  for(const kind of Object.values(vibes?.[url]||{}))if(Object.hasOwn(tally,kind))tally[kind]++;
  return tally;
}
