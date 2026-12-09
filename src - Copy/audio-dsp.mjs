import { Transform } from 'node:stream';

/** Stereo 48 kHz signed-16 PCM processor. This operates on the actual samples
 * passed to the Discord Opus encoder, not on a cosmetic visualizer.
 */
export const EQ_FREQUENCIES = Object.freeze([60,150,400,1000,3000,8000,14000]);
export const AUDIO_PRESETS = Object.freeze({
  flat:[0,0,0,0,0,0,0],
  reference:[0,0,0,0,0,0,0],
  'deep-bass':[4,3,1,0,0,0,0],
  rock:[2,1,-1,0,1,2,1],
  vocal:[-2,-1,0,2,3,1,0],
  warm:[2,2,1,0,-1,-1,-1],
});
export const BITRATES = Object.freeze([64000,96000,128000,192000,256000,384000]);
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
function number(value,from,to,name){
  const n=Number(value);
  if(!Number.isFinite(n)||n<from||n>to)throw Error(`${name} must be between ${from} and ${to}.`);
  return Math.round(n*10)/10;
}
export const DEFAULT_DSP=Object.freeze({
  preset:'flat',eq:Object.freeze([0,0,0,0,0,0,0]),bass:0,treble:0,subBass:0,bitrate:384000,bufferMs:1500,limiter:true,
});
export function validateDSP(raw={}){
  const s={...DEFAULT_DSP,...raw};
  if(!Array.isArray(s.eq)||s.eq.length!==7)throw Error('Equalizer requires exactly seven bands.');
  const eq=s.eq.map((v,i)=>number(v,-9,9,`EQ band ${i+1}`));
  const preset=String(s.preset||'custom');
  if(preset!=='custom'&&!Object.hasOwn(AUDIO_PRESETS,preset))throw Error('Unknown EQ preset.');
  const bass=number(s.bass,-9,9,'Bass'),treble=number(s.treble,-9,9,'Treble'),subBass=number(s.subBass,0,6,'Sub-bass');
  const bitrate=Number(s.bitrate),bufferMs=Number(s.bufferMs);
  if(!BITRATES.includes(bitrate))throw Error('Bitrate must be 64, 96, 128, 192, 256 or 384 kbps.');
  if(![250,500,750,1000,1500,2000,3000].includes(bufferMs))throw Error('Prebuffer must be 250, 500, 750, 1000, 1500, 2000 or 3000 ms.');
  return {preset,eq,bass,treble,subBass,bitrate,bufferMs,limiter:s.limiter!==false};
}
export function selectPreset(preset,current){
  if(!Object.hasOwn(AUDIO_PRESETS,preset))throw Error('Unknown EQ preset.');
  return validateDSP({...current,...(preset==='reference'?{bitrate:384000,bufferMs:1500,limiter:true}:{}),preset,eq:[...AUDIO_PRESETS[preset]],bass:0,treble:0,subBass:0});
}
/** RBJ Audio EQ Cookbook coefficients, normalized by a0. */
function biquad(type,freq,gain,rate=48000,q=1){
  const A=10**(gain/40),w=2*Math.PI*freq/rate,c=Math.cos(w),s=Math.sin(w),alpha=s/(2*q),sqrt=Math.sqrt(A);
  let b0,b1,b2,a0,a1,a2;
  if(type==='peak'){
    b0=1+alpha*A;b1=-2*c;b2=1-alpha*A;a0=1+alpha/A;a1=-2*c;a2=1-alpha/A;
  }else if(type==='low'){
    const x=2*sqrt*alpha;
    b0=A*((A+1)-(A-1)*c+x);b1=2*A*((A-1)-(A+1)*c);b2=A*((A+1)-(A-1)*c-x);
    a0=(A+1)+(A-1)*c+x;a1=-2*((A-1)+(A+1)*c);a2=(A+1)+(A-1)*c-x;
  }else{
    const x=2*sqrt*alpha;
    b0=A*((A+1)+(A-1)*c+x);b1=-2*A*((A-1)+(A+1)*c);b2=A*((A+1)+(A-1)*c-x);
    a0=(A+1)-(A-1)*c+x;a1=2*((A-1)-(A+1)*c);a2=(A+1)-(A-1)*c-x;
  }
  return {b0:b0/a0,b1:b1/a0,b2:b2/a0,a1:a1/a0,a2:a2/a0,z1:[0,0],z2:[0,0]};
}
function filterbank(settings){
  const bank=[];
  settings.eq.forEach((gain,i)=>{if(gain!==0)bank.push(biquad('peak',EQ_FREQUENCIES[i],gain,48000,1.05));});
  if(settings.bass)bank.push(biquad('low',120,settings.bass));
  if(settings.treble)bank.push(biquad('high',4200,settings.treble));
  if(settings.subBass)bank.push(biquad('peak',48,settings.subBass,48000,0.85));
  return bank;
}
function processSample(x,ch,bank){
  for(const f of bank){
    const y=f.b0*x+f.z1[ch];
    f.z1[ch]=f.b1*x-f.a1*y+f.z2[ch];f.z2[ch]=f.b2*x-f.a2*y;x=y;
  }
  return x;
}
// Sample-peak ceiling, not a true-peak meter. Linked gain preserves stereo image.
export const PEAK_CEILING=10**(-1/20);
const RELEASE=1-Math.exp(-1/(48000*0.080));
export function linkedPeakGain(previous,peak){
  const target=peak>PEAK_CEILING?PEAK_CEILING/peak:1;
  return target<previous?target:Math.min(target,previous+(1-previous)*RELEASE);
}
export class LiveAudioDSP extends Transform{
  constructor(settings=DEFAULT_DSP,volume=1){
    super({readableHighWaterMark:524288,writableHighWaterMark:524288});
    this.settings=validateDSP(settings);this.bank=filterbank(this.settings);
    this.prevBank=null;this.fadeRemaining=0;this.fadeTotal=4800;
    this.currentVolume=Number(volume);this.targetVolume=Number(volume);
    this.leftover=Buffer.alloc(0);this.processedBytes=0;this.peaks=0;this.limiterGain=1;this.minGain=1;this.limitedFrames=0;this.inputPeak=0;this.outputPeak=0;this.clippedFrames=0;
  }
  update(settings){
    const next=validateDSP(settings);
    this.prevBank=this.bank;this.bank=filterbank(next);this.settings=next;
    this.fadeRemaining=this.fadeTotal; // 100 ms smoothing for an on-air EQ change.
  }
  setVolume(volume){const v=Number(volume);if(!Number.isFinite(v)||v<0||v>1.5)throw Error('Invalid volume.');this.targetVolume=v;}
  _transform(chunk,enc,cb){
    try{
      const data=this.leftover.length?Buffer.concat([this.leftover,chunk]):chunk;
      const len=data.length-(data.length%4);
      if(len<data.length)this.leftover=Buffer.from(data.subarray(len));else this.leftover=Buffer.alloc(0);
      const out=Buffer.allocUnsafe(len);let volume=this.currentVolume;
      for(let i=0;i<len;i+=4){
        volume+=(this.targetVolume-volume)*0.001;
        const blend=this.fadeRemaining>0?1-this.fadeRemaining/this.fadeTotal:1;
        const left=data.readInt16LE(i)/32768,right=data.readInt16LE(i+2)/32768;
        let l=processSample(left,0,this.bank),r=processSample(right,1,this.bank);
        if(this.fadeRemaining>0&&this.prevBank){
          l=processSample(left,0,this.prevBank)*(1-blend)+l*blend;
          r=processSample(right,1,this.prevBank)*(1-blend)+r*blend;
        }
        l*=volume;r*=volume;
        const peak=Math.max(Math.abs(l),Math.abs(r));
        this.inputPeak=Math.max(this.inputPeak,peak);
        if(this.settings.limiter){
          this.limiterGain=linkedPeakGain(this.limiterGain,peak);
          this.minGain=Math.min(this.minGain,this.limiterGain);
          if(this.limiterGain<0.999)this.limitedFrames++;
          l*=this.limiterGain;r*=this.limiterGain;
        }else{this.limiterGain=1;if(peak>1)this.clippedFrames++;}
        l=clamp(l,-1,32767/32768);r=clamp(r,-1,32767/32768);
        this.outputPeak=Math.max(this.outputPeak,Math.abs(l),Math.abs(r));
        if(Math.max(Math.abs(l),Math.abs(r))>=0.985)this.peaks++;
        out.writeInt16LE(Math.round(l*32768),i);
        out.writeInt16LE(Math.round(r*32768),i+2);
        if(this.fadeRemaining>0){this.fadeRemaining--;if(!this.fadeRemaining)this.prevBank=null;}
      }
      this.currentVolume=volume;this.processedBytes+=len;
      cb(null,out);
    }catch(e){cb(e);}
  }
  metrics(){const db=v=>v>0?Math.round(200*Math.log10(v))/10:null;return {inputPeakDb:db(this.inputPeak),outputPeakDb:db(this.outputPeak),maxReductionDb:Math.round(-200*Math.log10(this.minGain))/10||0,limitedFrames:this.limitedFrames,clippedFrames:this.clippedFrames};}
  _flush(cb){if(this.leftover.length)console.warn('[DSP] Discarded incomplete PCM sample');this.leftover=Buffer.alloc(0);cb();}
}
/** Bounded, non-blocking PCM reserve. Does not feed Discord until primed.
 * Buffering occurs before the Opus encoder; never inserts artificial silence.
 */
export class PcmPrebuffer extends Transform{
  constructor(ms=500){
    super({readableHighWaterMark:524288,writableHighWaterMark:524288});
    this.targetBytes=48000*2*2*ms/1000;this.buffers=[];this.stored=0;this.primed=false;
  }
  _transform(chunk,enc,cb){
    if(!this.primed){
      this.buffers.push(chunk);this.stored+=chunk.length;
      if(this.stored>=this.targetBytes)this.release();
      cb();
    }else cb(null,chunk);
  }
  release(){
    if(this.primed)return;this.primed=true;
    for(const chunk of this.buffers)this.push(chunk);
    this.buffers=[];this.emit('primed');
  }
  _flush(cb){this.release();cb();}
}
export function waitForPcmPrebuffer(prebuffer,{signal,timeoutMs=15000}={}){
  if(prebuffer.primed)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);prebuffer.off('primed',ready);prebuffer.off('error',fail);prebuffer.off('close',closed);signal?.removeEventListener('abort',aborted);};
    const ready=()=>{cleanup();resolve();},fail=e=>{cleanup();reject(e);};
    const closed=()=>fail(Error('PCM stream ended before prebuffer completed.'));
    const aborted=()=>fail(Error('Playback preparation cancelled.'));
    const timer=setTimeout(()=>fail(Error('Timed out while filling startup audio buffer.')),timeoutMs);
    prebuffer.on('primed',ready);prebuffer.on('error',fail);prebuffer.on('close',closed);
    signal?.addEventListener('abort',aborted,{once:true});
    if(signal?.aborted)aborted();
  });
}
export function effectiveBitrate(requested,channelBitrate){
  const cap=Number(channelBitrate)||96000;
  return Math.max(16000,Math.min(requested,cap));
}
