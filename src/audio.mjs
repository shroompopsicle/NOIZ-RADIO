/** FFmpeg PCM output, per-track levelling and optional TRUE two-track overlap.
 * All inputs must have been resolved via provider-specific access checks.
 * Crossfade is limited to two known-duration ready songs; the next pair is chosen
 * on the following playback cycle, allowing dynamic song requests between pairs.
 */
import {validateDSP} from './audio-dsp.mjs';
export const MAX_CROSSFADE_SECONDS = 5;
export function validateAudioSettings(s) {
  const fade=Number(s?.crossfadeSeconds ?? 0);
  if (!Number.isFinite(fade) || fade<0 || fade>MAX_CROSSFADE_SECONDS) throw Error('Crossfade must be 0–5 seconds.');
  return {leveling:Boolean(s?.leveling),crossfadeSeconds:fade,prefetch:s?.prefetch!==false,...validateDSP(s)};
}
export function ffmpegPcmArgs(first, { second=null, leveling=false, crossfadeSeconds=0, seekSeconds=0 } = {}) {
  if (typeof first !== 'string' || !first) throw Error('Missing audio input');
  const args=['-hide_banner','-loglevel','error','-nostdin'];
  function addInput(input) {
    if (/^https?:\/\//i.test(input)) args.push('-reconnect','1','-reconnect_streamed','1','-reconnect_delay_max','3');
    args.push('-i',input);
  }
  if(seekSeconds>0 && !second)args.push('-ss',String(Math.max(0,Math.floor(seekSeconds))));
  addInput(first);
  if (second && crossfadeSeconds>0) addInput(second);
  const resample='aresample=48000:filter_size=64:phase_shift=10:cutoff=0.97';
  const normalize=leveling?',dynaudnorm=f=150:g=15:p=0.94':'';
  if (second && crossfadeSeconds>0) {
    // TRUE overlap through FFmpeg acrossfade, not merely fade-out/fade-in.
    args.push('-filter_complex',`[0:a:0]${resample},aformat=channel_layouts=stereo${normalize}[a];[1:a:0]${resample},aformat=channel_layouts=stereo${normalize}[b];[a][b]acrossfade=d=${crossfadeSeconds}:c1=tri:c2=tri[out]`,'-map','[out]');
  } else args.push('-map','0:a:0','-af',`${resample}${normalize}`);
  args.push('-vn','-sn','-dn','-ac','2','-ar','48000','-f','s16le','pipe:1');
  return args;
}
