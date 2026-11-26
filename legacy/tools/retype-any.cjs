// Tipado por inferencia: elimina `any` innecesarios de consultas Supabase.
// utf-8 puro, sin dependencias. Reporta cada sustitución aplicada.
const fs = require("fs");
const path = require("path");

const ROOT = "C:\\Users\\Usuario\\Desktop\\PROYECTOS_IA\\Proyectos__ia_miniMax\\nexus-network-crm\\src\\app";

const PLAN = [
  ["opportunities/page.tsx", [
    ["const db = supabase as any;", "const db = supabase;"],
    ["(c: any): [string, string] =>", "(c): [string, string] =>"],
    ["(o: any) => ![\"won\", \"lost\"].includes(o.stage)", "(o) => ![\"won\", \"lost\"].includes(o.stage)"],
    ["(sum: number, o: any) =>", "(sum, o) =>"],
    ["(o: any) => o.stage === stage", "(o) => o.stage === stage"],
    ["{items.map((o: any) => (", "{items.map((o) => ("],
  ]],
  ["opportunities/new/page.tsx", [
    ["const db = supabase as any;", "const db = supabase;"],
    ["{(contacts ?? []).map((contact: any) => (", "{(contacts ?? []).map((contact) => ("],
  ]],
  ["opportunities/[id]/page.tsx", [
    ["const db = supabase as any;", "const db = supabase;"],
    ["{(contacts ?? []).map((contact: any) => (", "{(contacts ?? []).map((contact) => ("],
  ]],
  ["nba-analytics/page.tsx", [
    ["const db = supabase as any;", "const db = supabase;"],
  ]],
  ["calendar/page.tsx", [
    ["const db = supabase as any;", "const db = supabase;"],
  ]],
  ["next-best-action/page.tsx", [
    ["await (supabase as any)", "await supabase"],
    ["(todaysEvents ?? []).map((event: any):", "(todaysEvents ?? []).map((event):"],
  ]],
  ["next-best-action/actions.ts", [
    ["supabase: any,", "supabase: SupabaseClient<Database>,"],
    ["const active = (activeOpportunities ?? []).filter((item: any) => !terminalStages.has(item.stage));",
     "const active = (activeOpportunities ?? []).filter((item) => !terminalStages.has(item.stage));"],
    ["const expectedValues = active.flatMap((item: any) => {",
     "const expectedValues = active.flatMap((item) => {"],
    ["(activities ?? []).find((item: any) => item.contact_id === opportunity.contact_id)?.occurred_at;",
     "(activities ?? []).find((item) => item.contact_id === opportunity.contact_id)?.occurred_at;"],
    ["    supabase as any,\n    workspaceId,", "    supabase,\n    workspaceId,"],
    ["await (supabase as any).from(\"nba_recommendation_events\")", "await supabase.from(\"nba_recommendation_events\")"],
    ["await (supabase as any).rpc(\"transition_nba_recommendation_event\", {",
     "await supabase.rpc(\"transition_nba_recommendation_event\", {"],
    ["import { getWorkspaceContext } from \"@/lib/workspace-context\";",
     "import type { SupabaseClient } from \"@supabase/supabase-js\";\nimport { getWorkspaceContext } from \"@/lib/workspace-context\";\nimport type { Database } from \"@/lib/supabase/database.types\";"],
  ]],
];

let total = 0;
for (const [rel, pairs] of PLAN) {
  const file = path.join(ROOT, rel);
  let src = fs.readFileSync(file, "utf8");
  const before = src;
  for (const [from, to] of pairs) {
    const occurrences = src.split(from).length - 1;
    if (occurrences === 0) {
      console.log(`  ! sin coincidencia en ${rel}: ${JSON.stringify(from.slice(0, 60))}`);
      continue;
    }
    src = src.split(from).join(to);
    total += occurrences;
    console.log(`  ok ${rel}: ${occurrences} x ${JSON.stringify(from.slice(0, 50))}`);
  }
  if (src !== before) {
    fs.writeFileSync(file, src, "utf8");
  }
}
console.log(`\nsustituciones totales: ${total}`);
