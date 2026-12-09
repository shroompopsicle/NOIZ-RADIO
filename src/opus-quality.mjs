import {effectiveBitrate} from './audio-dsp.mjs';
/** Prism's public setter clamps at 128 kbps. The existing native binding
 * exposes setBitrate/getBitrate and Opus CTLs. Feature-detect the inner encoder;
 * if a future Prism release hides it, use its documented API and report cap.
 * A configured rate is not measured wire throughput (Opus uses VBR).
 */
export function configureOpus(encoder,requested,channelCap){
  const target=effectiveBitrate(requested,channelCap);
  if(!encoder||encoder.destroyed)return {bitrate:target,encoderMode:'pending',encoderVerified:false};
  const native=encoder.encoder;
  if(native&&typeof native.setBitrate==='function'&&typeof native.getBitrate==='function'){
    try{
      // OPUS_SET_COMPLEXITY(10), OPUS_SET_SIGNAL(OPUS_SIGNAL_MUSIC), constrained VBR.
      if(typeof native.applyEncoderCTL==='function'){
        native.applyEncoderCTL(4010,10);native.applyEncoderCTL(4024,3002);native.applyEncoderCTL(4020,1);
      }
      native.setBitrate(target);
      const bitrate=native.getBitrate();
      if(!Number.isFinite(bitrate)||bitrate<=0||bitrate>target)throw Error('Unexpected encoder bitrate');
      return {bitrate,encoderMode:'native-music',encoderVerified:true};
    }catch{/* use public compatibility API below */}
  }
  const fallback=Math.min(128000,target);
  encoder.setBitrate(fallback);
  return {bitrate:fallback,encoderMode:'prism-compatible',encoderVerified:false};
}
