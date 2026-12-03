import fs from 'node:fs';
const env={};
for (const raw of fs.readFileSync('.env.local','utf8').split(/\r?\n/)) { const l=raw.trim(); if(!l||l.startsWith('#'))continue; const i=l.indexOf('='); if(i===-1)continue; let v=l.slice(i+1).trim(); if((v.startsWith('"')&&v.endsWith('"'))||(v.startsWith("'")&&v.endsWith("'")))v=v.slice(1,-1); env[l.slice(0,i).trim()]=v; }
const PUB=env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; const URL='https://ilnmpnmynuffbakviaia.supabase.co';
const t=await (await fetch(`${URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:PUB,'Content-Type':'application/json'},body:JSON.stringify({email:'socio-a@nexus-test.local',password:'NexusTest!2026'})})).json();
const res=await fetch(`${URL}/rest/v1/pipeline_stages?select=id,name,service_vertical,is_active`,{headers:{apikey:PUB,Authorization:`Bearer ${t.access_token}`}});
const rows=await res.json();
console.log('HTTP',res.status,'filas:',Array.isArray(rows)?rows.length:rows);
console.log('verticales:',[...new Set((rows||[]).map(r=>r.service_vertical))]);
console.log(JSON.stringify((rows||[]).slice(0,3)));
