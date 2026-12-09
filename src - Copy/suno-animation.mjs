/** Discover optional public Suno animation URLs separately from stable audio resolving.
 * Never guess a video from a private audio URL or require browser cookies. */
import { parseSunoUrl } from './suno.mjs';
import {coverAnimationFromClip} from './panel-video.mjs';
const idPattern=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
export async function findSunoAnimation(raw, {fetchFn=fetch,signal}={}){
  let id;
  try{id=parseSunoUrl(raw).match(idPattern)?.[0];}catch{return null;}
  if(!id)return null;
  try{
    const response=await fetchFn(`https://studio-api.prod.suno.com/api/clip/${id}`,{headers:{accept:'application/json'},redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(6000)]):AbortSignal.timeout(6000)});
    if(!response.ok || Number(response.headers.get('content-length')||0)>400000)return null;
    const data=await response.json(),clip=data?.clip||data;
    return coverAnimationFromClip(clip);
  }catch{}
  return null;
}
