/** A conservative queue ETA. Unknown song durations are never fabricated. */
export function queueWaitSeconds(station,index){
  const upcoming=station?.queue?.snapshot?.()||[];
  if(!Number.isInteger(index)||index<0||index>=upcoming.length)return null;
  let seconds=0;
  if(station?.current){
    const d=Number(station.current.duration);
    if(!Number.isFinite(d)||d<=0)return null;
    seconds+=Math.max(0,d-(Number(station.progress?.())||0));
  }
  for(let i=0;i<index;i++){
    const d=Number(upcoming[i].duration);
    if(!Number.isFinite(d)||d<=0)return null;
    seconds+=d;
  }
  return seconds;
}
