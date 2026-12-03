import fs from "node:fs";
const env={};
for (const raw of fs.readFileSync(".env.local","utf8").split(/\r?\n/)) {
  const line=raw.trim(); if(!line) continue; const eq=line.indexOf("="); if(eq===-1) continue;
  const k=line.slice(0,eq).trim().replace(/^#/,""); let v=line.slice(eq+1).trim();
  if((v.startsWith("\"")&&v.endsWith("\""))||(v.startsWith("'")&&v.endsWith("'"))) v=v.slice(1,-1);
  env[k]=v;
}
for (const k of ["NEXT_PUBLIC_SUPABASE_URL","NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY","SUPABASE_SECRET_KEY","SUPABASE_SECRET_KEY_PROJECT_B","SUPABASE_PROJECT_REF"]) {
  const v=env[k]||"";
  console.log(k, "| largo:", v.length, "| prefijo:", v.slice(0,12)+"...", "| termina:", v.slice(-4));
}
