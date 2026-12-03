import fs from "node:fs";
const env={};
for (const raw of fs.readFileSync(".env.local","utf8").split(/\r?\n/)) {
  const line=raw.trim(); if(!line) continue; const eq=line.indexOf("="); if(eq===-1) continue;
  const k=line.slice(0,eq).trim().replace(/^#/,""); let v=line.slice(eq+1).trim();
  if((v.startsWith("\"")&&v.endsWith("\""))||(v.startsWith("'")&&v.endsWith("'"))) v=v.slice(1,-1);
  env[k]=v;
}
const REF=env.SUPABASE_PROJECT_REF||"ilnmpnmynuffbakviaia";
const H={Authorization:`Bearer ${env.SUPABASE_PAT}`,"Content-Type":"application/json","User-Agent":"node"};
const list=await (await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys`,{headers:H})).json();
const keep=process.argv[2];
for (const k of list.filter(x=>x.type==="secret")) {
  if (k.name.startsWith("nexus_network_crm_rotacion")||k.name.startsWith("nexus_network_crm_sonda")) {
    const r=await fetch(`https://api.supabase.com/v1/projects/${REF}/api-keys/${k.id}`,{method:"DELETE",headers:H});
    console.log("eliminada clave de prueba:",k.name,"->",r.status);
  } else {
    console.log("se conserva:",k.name,"(",k.id,")");
  }
}
