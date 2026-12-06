// Sonda de estado: que queda realmente en B despues de la ejecucion fallida
// de la migracion 19, y que objetos de las migraciones 19, 20 y 21 existen.
//
// SOLO LECTURA.
import fs from 'node:fs';

const env = {};
for (const raw of fs.readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    v = v.slice(1, -1);
  }
  env[line.slice(0, eq).trim()] = v;
}

const REF = env.SUPABASE_PROJECT_REF;
const headers = {
  Authorization: `Bearer ${env.SUPABASE_PAT}`,
  'Content-Type': 'application/json',
};

async function q(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query: sql }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text.slice(0, 400));
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

console.log('=== Datos ===');
const counts = await q(`
  select 'partners' as t, count(*)::int as n from public.partners
  union all select 'profiles', count(*)::int from public.profiles
  union all select 'leads', count(*)::int from public.leads
  union all select 'contacts', count(*)::int from public.contacts
  union all select 'pipeline_stages', count(*)::int from public.pipeline_stages
  union all select 'vertical_offers', count(*)::int from public.vertical_offers
  union all select 'activity_templates', count(*)::int from public.activity_templates
  union all select 'auth.users', count(*)::int from auth.users
`);
for (const c of counts) console.log(`  ${c.t}: ${c.n}`);

console.log('\n=== Objetos de la migracion 19 (vertical_catalog) ===');
const m19 = {
  'columna vertical_offers.service_vertical': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='vertical_offers' and column_name='service_vertical'`,
  'columna leads.sector_data': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='leads' and column_name='sector_data'`,
  'columna leads.offer_id': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='leads' and column_name='offer_id'`,
  'columna contacts.sector_data': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='contacts' and column_name='sector_data'`,
  'unique vertical_offers_code_unique': `select count(*)::int as n from pg_constraint where conrelid='public.vertical_offers'::regclass and conname='vertical_offers_code_unique'`,
  'unique vertical_offers_owner_id_id_unique': `select count(*)::int as n from pg_constraint where conrelid='public.vertical_offers'::regclass and conname='vertical_offers_owner_id_id_unique'`,
  'indice vertical_offers_vertical_idx': `select count(*)::int as n from pg_indexes where schemaname='public' and tablename='vertical_offers' and indexname='vertical_offers_vertical_idx'`,
  'indice leads_offer_idx': `select count(*)::int as n from pg_indexes where schemaname='public' and tablename='leads' and indexname='leads_offer_idx'`,
  'FK leads_offer_same_owner_fk': `select count(*)::int as n from pg_constraint where conrelid='public.leads'::regclass and conname='leads_offer_same_owner_fk'`,
  'FK leads_stage_same_vertical_fk': `select count(*)::int as n from pg_constraint where conrelid='public.leads'::regclass and conname='leads_stage_same_vertical_fk'`,
  'unique pipeline_stages_owner_id_id_vertical_unique': `select count(*)::int as n from pg_constraint where conrelid='public.pipeline_stages'::regclass and conname='pipeline_stages_owner_id_id_vertical_unique'`,
  'check leads_sector_data_is_object': `select count(*)::int as n from pg_constraint where conrelid='public.leads'::regclass and conname='leads_sector_data_is_object'`,
  'check contacts_sector_data_is_object': `select count(*)::int as n from pg_constraint where conrelid='public.contacts'::regclass and conname='contacts_sector_data_is_object'`,
  'check activity_templates_service_vertical_check': `select count(*)::int as n from pg_constraint where conrelid='public.activity_templates'::regclass and conname='activity_templates_service_vertical_check'`,
  'policy vertical_offers_select_network': `select count(*)::int as n from pg_policies where schemaname='public' and tablename='vertical_offers' and policyname='vertical_offers_select_network'`,
  'policy vertical_offers_insert_owner': `select count(*)::int as n from pg_policies where schemaname='public' and tablename='vertical_offers' and policyname='vertical_offers_insert_owner'`,
  'trigger vertical_offers_touch_updated_at': `select count(*)::int as n from pg_trigger where tgname='vertical_offers_touch_updated_at' and not tgisinternal`,
};
for (const [label, sql] of Object.entries(m19)) {
  const r = await q(sql);
  const n = Number(r[0]?.n ?? 0);
  console.log(`  ${n > 0 ? 'OK   ' : 'FALTA'} ${label}`);
}

console.log('\n=== Objetos de la migracion 20 (vertical_metrics) ===');
const m20 = {
  'columna network_metrics.service_vertical': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='network_metrics' and column_name='service_vertical'`,
  'columna network_metrics.cell_key': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='network_metrics' and column_name='cell_key'`,
  'funcion private.enforce_complementary_suppression': `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='enforce_complementary_suppression'`,
  'funcion public.refresh_network_metrics': `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='refresh_network_metrics'`,
  'trigger network_metrics_complementary_suppression': `select count(*)::int as n from pg_trigger where tgname='network_metrics_complementary_suppression' and not tgisinternal`,
  'indice network_metrics_cell_idx': `select count(*)::int as n from pg_indexes where schemaname='public' and tablename='network_metrics' and indexname='network_metrics_cell_idx'`,
};
for (const [label, sql] of Object.entries(m20)) {
  const r = await q(sql);
  const n = Number(r[0]?.n ?? 0);
  console.log(`  ${n > 0 ? 'OK   ' : 'FALTA'} ${label}`);
}

console.log('\n=== Objetos de la migracion 21 (group_admin) ===');
const m21 = {
  'columna partners.is_group_admin': `select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='partners' and column_name='is_group_admin'`,
  'funcion private.admin_scope_partner_ids': `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='admin_scope_partner_ids'`,
  'funcion private.managed_partner_ids': `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='managed_partner_ids'`,
  'funcion private.viewer_network_owner_id': `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='viewer_network_owner_id'`,
  'funcion private.guard_partner_admin_write': `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='private' and p.proname='guard_partner_admin_write'`,
  'trigger partners_guard_admin_write': `select count(*)::int as n from pg_trigger where tgname='partners_guard_admin_write' and not tgisinternal`,
  'policy partners_insert_group_admin': `select count(*)::int as n from pg_policies where schemaname='public' and tablename='partners' and policyname='partners_insert_group_admin'`,
  'policy partners_update_manage': `select count(*)::int as n from pg_policies where schemaname='public' and tablename='partners' and policyname='partners_update_manage'`,
  'funcion public.invite_partner': `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='invite_partner'`,
  'funcion public.list_partner_invitations': `select count(*)::int as n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='list_partner_invitations'`,
};
for (const [label, sql] of Object.entries(m21)) {
  const r = await q(sql);
  const n = Number(r[0]?.n ?? 0);
  console.log(`  ${n > 0 ? 'OK   ' : 'FALTA'} ${label}`);
}

console.log('\n=== Historial de migraciones registrado ===');
const hist = await q(`select version, name from supabase_migrations.schema_migrations order by version asc`);
for (const h of hist) console.log(`  ${h.version} ${h.name}`);

console.log('\n=== Tablas publicas ===');
const tbls = await q(`
  select c.relname, c.oid
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname='public' and c.relkind='r'
  order by c.oid asc
`);
for (const t of tbls) console.log(`  ${t.oid} ${t.relname}`);
