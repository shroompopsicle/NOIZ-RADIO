'use strict';
const $=id=>document.getElementById(id);
const fallback='/live-studio/logo.webp';
const fmt=t=>{let n=Math.max(0,Math.floor(Number(t)||0));return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`;};
async function api(route,body){const r=await fetch('/api/live-studio/'+route,{cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});const data=await r.json();if(!r.ok){const e=Error(data.error||'Request failed');e.status=r.status;throw e;}return data;}
function img(el,url){const src=url||fallback;if(el.getAttribute('src')!==src)el.src=src;}
