/** Checks Lavalink /v4/loadtracks. Metadata resolution does NOT prove full playback. */
const raw=process.argv[2] || 'https://www.youtube.com/watch?v=f8nkHrv_4Mg';
let u;
try {u=new URL(raw);} catch {console.error('Provide a full HTTPS YouTube video URL.');process.exit(2);}
if(u.protocol!=='https:'|| !['www.youtube.com','youtube.com','music.youtube.com','youtu.be'].includes(u.hostname)) {
  console.error('Only ordinary HTTPS YouTube URLs are allowed in this local test.'); process.exit(2);
}
const secret=process.env.LAVALINK_PASSWORD;
if(!secret){console.error('Set LAVALINK_PASSWORD in the shell to match lavalink-lab/.env.'); process.exit(2);}
try {
  const endpoint='http://127.0.0.1:2333/v4/loadtracks?identifier='+encodeURIComponent(u.toString());
  const res=await fetch(endpoint,{headers:{Authorization:secret},signal:AbortSignal.timeout(25000)});
  if(!res.ok){console.error(`Lavalink HTTP ${res.status}. Check the password and logs.`);process.exitCode=1;}
  else {
    const result=await res.json();
    console.log('Load type:',result.loadType);
    if(result.loadType==='track'){
      console.log('Track:',result.data?.info?.title || 'Unknown');
      console.log('Source:',result.data?.info?.sourceName || 'Unknown');
      console.log('Resolution: successful. Actual audio playback NOT verified.');
    } else if(result.loadType==='error') {
      console.log('Source refused or could not load this video:',String(result.data?.message || 'Unknown').slice(0,300));
      process.exitCode=1;
    } else {console.log('No confirmed playable track from loadtracks.');process.exitCode=1;}
  }
} catch(e) {console.error('Could not connect to local Lavalink:',e.message);process.exitCode=1;}
