/** A prefetched asset has exactly one owner: pending queue job or active playback. */
export function createPrefetchJob(track,acquire,onError=()=>{}){
  const controller=new AbortController(),snapshot={...track};
  const job={id:track.id,url:track.url,controller,snapshot,asset:null,claimed:false,promise:null};
  job.promise=Promise.resolve().then(()=>acquire(snapshot,controller.signal)).then(async asset=>{
    if(controller.signal.aborted){await asset?.cleanup?.();return null;}
    job.asset=asset;return asset;
  }).catch(e=>{if(!controller.signal.aborted)onError(e);return null;});
  return job;
}
export function discardPrefetchJob(job){
  if(!job||job.claimed)return;
  job.controller.abort();const asset=job.asset;job.asset=null;
  if(asset?.cleanup)void Promise.resolve().then(()=>asset.cleanup()).catch(()=>{});
}
export async function claimPrefetchJob(job,signal){
  job.claimed=true;
  const cancel=()=>job.controller.abort();
  signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();
  try{const asset=await job.promise;job.asset=null;return asset;}
  finally{signal?.removeEventListener('abort',cancel);}
}
