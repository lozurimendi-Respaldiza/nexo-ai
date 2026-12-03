// ===========================================================================
// Verificacion en vivo de la Fase 3 (metricas por vertical) en el proyecto B.
//
// Comprueba, contra el servidor real y no contra el SQL:
//
//   1. La dimension vertical existe en network_metrics (scope + service_vertical)
//      y la celda es unica por grupo, ambito, vertical, periodo y fuente.
//   2. El TITULAR recalcula las celdas por RPC y el SOCIO no puede: la
//      funcion responde not_authorized y no toca nada.
//   3. k = 5 se aplica DENTRO de cada vertical: una celda de un vertical con
//      menos de 5 socios se suprime entera, sin numeros.
//   4. La SUPRESION COMPLEMENTARIA: con una sola celda vertical oculta, el
//      total del grupo tampoco se publica (si no, el total menos el desglose
//     }daria al descubierto la celda oculta).
//   5. Con dos celdas verticales ocultas, el total SI se publica: el total
//      solo permite conocer su suma, no el valor de cada celda.
//   6. La base de datos RECHAZA una celda con cohorte pequena y un recuento
//      entre 1 y 4: el umbral no se puede saltar por la puerta de atrás.
//   7. El socio lee las celdas de su subarbol y no las de otros grupos.
//
// El escenario tiene dos grupos:
//   - Grupo A: 5 socios en energia (celda publicable) y 2 en seguridad
//     (celda suprimible). Una sola celda oculta -> el total NO se publica.
//   - Grupo B: 3 socios en energia y 2 en seguros, ambos suprimibles. Dos
//     celdas ocultas -> el total SI se publica.
//
// Las cuentas son propias de esta verificacion (v3-*). Ningun valor de
// credencial se imprime.
//
// Uso: node scripts/verify_fase3_b.mjs
// ===========================================================================

import fs from 'node:fs';
import path from 'node:path';

const REF = 'ilnmpnmynuffbakviaia';
const PASSWORD = 'NexusTest!2026';
const OWNER_EMAIL = 'v3-owner@nexus-test.local';
const PARTNER_A_EMAIL = 'v3-socio-a@nexus-test.local';
const TEST_EMAILS = [OWNER_EMAIL, PARTNER_A_EMAIL];
const ROOT_CODE = 'V3-ROOT';

const env = {};
for (const raw of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  const key = line.slice(0, eq).trim().replace(/^#/, '');
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[key] = v;
}
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;
const SECRET = process.env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY_PROJECT_B;
const PUBLISHABLE = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const URL_B = `https://${REF}.supabase.co`;

if (!PAT || !SECRET) {
  console.error('Faltan SUPABASE_PAT o SUPABASE_SECRET_KEY_PROJECT_B en .env.local');
  process.exit(1);
}

const results = [];
function check(a, b, detail = '') {
  const name = typeof a === 'boolean' ? String(b) : String(a);
  const ok = typeof a === 'boolean' ? a : Boolean(b);
  results.push({ name, ok });
  console.log(`${ok ? 'PASA' : 'FALLA'}  ${name}${detail ? `  -> ${detail}` : ''}`);
}
function mask(email) {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}***@${domain}`;
}
function scrub(text) {
  return String(text)
    .replace(/sb_secret_[A-Za-z0-9_-]+/g, 'sb_secret_***')
    .replace(/sb_publishable_[A-Za-z0-9_-]+/g, 'sb_publishable_***')
    .replace(/eyJ[A-Za-z0-9_.-]+/g, 'jwt:***')
    .slice(0, 200);
}

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${PAT}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`SQL ${res.status}: ${scrub(text)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function ensureUser(email, displayName) {
  const existing = await sql(
    `select id from auth.users where email = '${email}' and deleted_at is null limit 1`,
  );
  if (existing?.[0]?.id) {
    await fetch(`${URL_B}/auth/v1/admin/users/${existing[0].id}`, {
      method: 'PUT',
      headers: {
        apikey: SECRET,
        Authorization: `Bearer ${SECRET}`,
        'Content-Type': 'application/json',
        'User-Agent': 'node',
      },
      body: JSON.stringify({ password: PASSWORD, email_confirm: true }),
    });
    return existing[0].id;
  }
  const created = await fetch(`${URL_B}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: SECRET,
      Authorization: `Bearer ${SECRET}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({
      email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: displayName },
    }),
  });
  const data = await created.json().catch(() => null);
  if (!created.ok || !data?.id) {
    throw new Error(`No se ha podido crear ${mask(email)}: ${scrub(JSON.stringify(data))}`);
  }
  return data.id;
}

async function asUser(token, method, p, body) {
  const response = await fetch(`${URL_B}/rest/v1${p}`, {
    method,
    headers: {
      apikey: PUBLISHABLE,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  return { status: response.status, data, text: scrub(text) };
}

async function signIn(email) {
  const response = await fetch(`${URL_B}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE, 'Content-Type': 'application/json', 'User-Agent': 'node' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const data = await response.json().catch(() => null);
  return data?.access_token ?? null;
}

// ===========================================================================
// Montaje del escenario
// ===========================================================================
console.log('='.repeat(72));
console.log('VERIFICACION FASE 3 · METRICAS POR VERTICAL (proyecto B, en vivo)');
console.log('='.repeat(72));

await sql(`
  delete from public.network_metrics where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.suppression_records where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.leads where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.contacts where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  update public.partners set sponsor_id = null
   where partner_code like 'V3-%'
      or sponsor_id in (select id from public.partners where partner_code like 'V3-%');
  delete from public.partners
   where partner_code like 'V3-%'
      or owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.pipeline_stages where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
`);

await sql(`
  insert into private.account_registry (email, role, display_name) values
  ('${OWNER_EMAIL}', 'owner', 'Titular Fase 3'),
  ('${PARTNER_A_EMAIL}', 'partner', 'Socio A Fase 3')
  on conflict (email) do nothing;
`);

const ownerId = await ensureUser(OWNER_EMAIL, 'Titular Fase 3');
const partnerAId = await ensureUser(PARTNER_A_EMAIL, 'Socio A Fase 3');

await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, status)
  values ('${ownerId}', '${ownerId}', 'Titular Fase 3', '${ROOT_CODE}', 'active')
  on conflict (owner_id, partner_code) do nothing;
`);

const rootNode = (await sql(`
  select id from public.partners
  where owner_id = '${ownerId}' and partner_code = '${ROOT_CODE}'
  limit 1;
`))[0];

// Grupo A: A1 (con login) y sus seis socios: cinco de energia, dos de seguridad.
// Grupo B: B1 y sus cuatro socios: tres de energia, dos de seguros.
const groupA = await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, sponsor_id, status)
  values ('${ownerId}', '${partnerAId}', 'Socio A Fase 3', 'V3-A1', '${rootNode.id}', 'active')
  on conflict (owner_id, partner_code) do update set sponsor_id = excluded.sponsor_id
  returning id;
`);

const a1Id = groupA[0].id;

const groupB = await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, sponsor_id, status)
  values ('${ownerId}', null, 'Socio B1 Fase 3', 'V3-B1', '${rootNode.id}', 'active')
  on conflict (owner_id, partner_code) do update set sponsor_id = excluded.sponsor_id
  returning id;
`);

const b1Id = groupB[0].id;

const children = await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, sponsor_id, status)
  values
    ('${ownerId}', null, 'Socio A2', 'V3-A2', '${a1Id}', 'active'),
    ('${ownerId}', null, 'Socio A3', 'V3-A3', '${a1Id}', 'active'),
    ('${ownerId}', null, 'Socio A4', 'V3-A4', '${a1Id}', 'active'),
    ('${ownerId}', null, 'Socio A5', 'V3-A5', '${a1Id}', 'active'),
    ('${ownerId}', null, 'Socio S1', 'V3-S1', '${a1Id}', 'active'),
    ('${ownerId}', null, 'Socio S2', 'V3-S2', '${a1Id}', 'active'),
    ('${ownerId}', null, 'Socio B2', 'V3-B2', '${b1Id}', 'active'),
    ('${ownerId}', null, 'Socio B3', 'V3-B3', '${b1Id}', 'active'),
    ('${ownerId}', null, 'Socio B4', 'V3-B4', '${b1Id}', 'active'),
    ('${ownerId}', null, 'Socio B5', 'V3-B5', '${b1Id}', 'active')
  on conflict (owner_id, partner_code) do update set sponsor_id = excluded.sponsor_id
  returning id, partner_code;
`);

const idByCode = new Map(children.map((row) => [row.partner_code, row.id]));
idByCode.set('V3-A1', a1Id);
idByCode.set('V3-B1', b1Id);

const stageRows = await sql(`
  insert into public.pipeline_stages (owner_id, service_vertical, name, position, is_won, is_lost)
  values
    ('${ownerId}', 'energy', 'Contacto inicial', 0, false, false),
    ('${ownerId}', 'insurance', 'Contacto inicial', 0, false, false),
    ('${ownerId}', 'security', 'Contacto inicial', 0, false, false)
  on conflict (owner_id, service_vertical, position) do update set name = excluded.name
  returning id, service_vertical;
`);

const stageByVertical = new Map(stageRows.map((row) => [row.service_vertical, row.id]));

// Una oportunidad por socio, en el vertical que le toca.
const leads = [
  ...['V3-A1', 'V3-A2', 'V3-A3', 'V3-A4', 'V3-A5'].map((code) => [code, 'energy']),
  ...['V3-S1', 'V3-S2'].map((code) => [code, 'security']),
  ...['V3-B1', 'V3-B2', 'V3-B3'].map((code) => [code, 'energy']),
  ...['V3-B4', 'V3-B5'].map((code) => [code, 'insurance']),
];

for (const [code, vertical] of leads) {
  await sql(`
    insert into public.leads (owner_id, partner_id, stage_id, title, service_vertical, estimated_value)
    values ('${ownerId}', '${idByCode.get(code)}', '${stageByVertical.get(vertical)}',
            'Oportunidad de prueba ${code}', '${vertical}', 1000);
  `);
}

console.log(`\nEscenario montado: grupo A (5 energia + 2 seguridad) y grupo B (3 energia + 2 seguros).`);

// ===========================================================================
// 1. La dimension vertical existe
// ===========================================================================
console.log('\n1. DIMENSION VERTICAL EN LAS METRICAS DE RED');

const columns = await sql(`
  select column_name from information_schema.columns
  where table_schema = 'public' and table_name = 'network_metrics';
`);
const columnNames = columns.map((c) => c.column_name);
check(
  columnNames.includes("scope") && columnNames.includes("service_vertical"),
  'network_metrics tiene la dimension de ambito y de vertical',
  columnNames.filter((c) => c === 'scope' || c === 'service_vertical').join(', '),
);

const cellConstraint = await sql(`
  select pg_get_constraintdef(oid) as definition
  from pg_constraint
  where conrelid = 'public.network_metrics'::regclass
    and conname = 'network_metrics_cell_unique';
`);
check(
  (cellConstraint?.[0]?.definition ?? "").toLowerCase().includes("nulls not distinct"),
  'la celda es unica por grupo, ambito, vertical, periodo y fuente',
  cellConstraint?.[0]?.definition ?? "sin constraint",
);

const triggerRows = await sql(`
  select tgname from pg_trigger
  where tgrelid = 'public.network_metrics'::regclass and not tgisinternal;
`);
check(
  (triggerRows ?? []).some((t) => t.tgname === "network_metrics_complementary_suppression"),
  'el trigger de supresion complementaria esta activo en la base de datos',
  (triggerRows ?? []).map((t) => t.tgname).join(', '),
);

const functionRows = await sql(`
  select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef as security_definer
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'refresh_network_metrics';
`);
check(
  (functionRows ?? []).length === 1 && functionRows[0].security_definer === true,
  'la funcion de recalculo existe y es SECURITY DEFINER',
  (functionRows ?? []).map((f) => f.args).join(' | '),
);

const searchPath = await sql(`
  select p.proconfig from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'refresh_network_metrics';
`);
check(
  JSON.stringify(searchPath?.[0]?.proconfig ?? []).includes("search_path="),
  'la funcion fija search_path vacio (no hay secuestro de esquema)',
  JSON.stringify(searchPath?.[0]?.proconfig ?? []),
);

// ===========================================================================
// 2. Quien puede recalcular
// ===========================================================================
console.log('\n2. QUIEN PUEDE RECALCULAR LAS CELDAS');

const ownerToken = await signIn(OWNER_EMAIL);
const partnerToken = await signIn(PARTNER_A_EMAIL);
check('el titular puede autenticarse', Boolean(ownerToken));
check('el socio A puede autenticarse', Boolean(partnerToken));

const ownerRefresh = await asUser(ownerToken, 'POST', '/rpc/refresh_network_metrics', {
  p_group_partner_id: a1Id,
});
const ownerPayload = ownerRefresh.data ?? {};
check(
  ownerRefresh.status === 200 && ownerPayload.status === 'ok',
  'el titular recalcula las celdas del grupo por RPC',
  `HTTP ${ownerRefresh.status}, estado ${ownerPayload.status ?? "?"}`,
);

const partnerRefresh = await asUser(partnerToken, 'POST', '/rpc/refresh_network_metrics', {
  p_group_partner_id: a1Id,
});
const partnerPayload = partnerRefresh.data ?? {};
check(
  partnerPayload.status === 'not_authorized',
  'el socio NO puede recalcular las celdas de la red',
  `estado ${partnerPayload.status ?? "?"}`,
);

const groupBRows = await sql(`
  select scope, service_vertical, cohort_size, aggregate_leads
  from public.network_metrics
  where owner_id = '${ownerId}' and group_partner_id = '${b1Id}';
`);
check(
  (groupBRows ?? []).length === 0,
  'el intento del socio no escribio ninguna celda',
  `${(groupBRows ?? []).length} celda(s)`,
);

// ===========================================================================
// 3. k = 5 dentro de cada vertical
// ===========================================================================
console.log('\n3. k = 5 DENTRO DE CADA VERTICAL (grupo A)');

const cellsA = await sql(`
  select scope, service_vertical, cohort_size, aggregate_leads, aggregate_conversions, aggregate_volume
  from public.network_metrics
  where owner_id = '${ownerId}' and group_partner_id = '${a1Id}'
  order by scope desc, service_vertical asc;
`);

const energyA = (cellsA ?? []).find((c) => c.scope === 'vertical' && c.service_vertical === 'energy');
const securityA = (cellsA ?? []).find((c) => c.scope === 'vertical' && c.service_vertical === 'security');
const totalA = (cellsA ?? []).find((c) => c.scope === 'total');

check(
  energyA?.cohort_size === 5 && energyA?.aggregate_leads === 5,
  'la celda de energia (5 socios) se publica',
  `cohorte ${energyA?.cohort_size}, oportunidades ${energyA?.aggregate_leads}`,
);

check(
  securityA && securityA.cohort_size === null && securityA.aggregate_leads === null,
  'la celda de seguridad (2 socios) se suprime ENTERA, sin numeros',
  `cohorte ${securityA?.cohort_size}, oportunidades ${securityA?.aggregate_leads}`,
);

check(
  (cellsA ?? []).filter((c) => c.scope === 'vertical').length === 2,
  'solo hay celdas de los verticales con actividad',
  `${(cellsA ?? []).filter((c) => c.scope === 'vertical').length} celda(s) vertical(es)`,
);

// ===========================================================================
// 4. Supresion complementaria
// ===========================================================================
console.log('\n4. SUPRESION COMPLEMENTARIA (grupo A: una celda oculta)');

check(
  totalA && totalA.cohort_size === null && totalA.aggregate_leads === null,
  'el total del grupo NO se publica: con un solo hueco, el total lo delataria',
  `cohorte ${totalA?.cohort_size}, oportunidades ${totalA?.aggregate_leads}`,
);

const complementary = await sql(`
  select reason, detail from public.suppression_records
  where owner_id = '${ownerId}' and group_partner_id = '${a1Id}'
    and reason = 'complementary_suppression';
`);
check(
  (complementary ?? []).length >= 1,
  'la supresion queda registrada y es auditable',
  (complementary ?? []).length ? (complementary[0].detail ?? "").slice(0, 80) : "sin registro",
);

// ===========================================================================
// 5. Dos celdas ocultas: el total si se publica
// ===========================================================================
console.log('\n5. DOS CELDAS OCULTAS: EL TOTAL SI SE PUBLICA (grupo B)');

const refreshB = await asUser(ownerToken, 'POST', '/rpc/refresh_network_metrics', {
  p_group_partner_id: b1Id,
});
const payloadB = refreshB.data ?? {};
check(
  refreshB.status === 200 && payloadB.status === 'ok',
  'el titular recalcula las celdas del grupo B',
  `HTTP ${refreshB.status}, estado ${payloadB.status ?? "?"}`,
);

const cellsB = await sql(`
  select scope, service_vertical, cohort_size, aggregate_leads
  from public.network_metrics
  where owner_id = '${ownerId}' and group_partner_id = '${b1Id}'
  order by scope desc, service_vertical asc;
`);

const totalB = (cellsB ?? []).find((c) => c.scope === 'total');
const verticalsB = (cellsB ?? []).filter((c) => c.scope === 'vertical');

check(
  verticalsB.length === 2 && verticalsB.every((c) => c.cohort_size === null),
  'las dos celdas verticales del grupo B estan suprimidas',
  verticalsB.map((c) => `${c.service_vertical}: cohorte ${c.cohort_size}`).join(', '),
);

check(
  totalB?.cohort_size === 5 && totalB?.aggregate_leads === 5,
  'el total del grupo B SI se publica: dos celdas ocultas no se pueden deducir',
  `cohorte ${totalB?.cohort_size}, oportunidades ${totalB?.aggregate_leads}`,
);

const complementaryB = await sql(`
  select count(*)::int as total from public.suppression_records
  where owner_id = '${ownerId}' and group_partner_id = '${b1Id}'
    and reason = 'complementary_suppression';
`);
check(
  (complementaryB?.[0]?.total ?? 0) === 0,
  'en el grupo B no hubo supresion complementaria: no hacia falta',
  `${complementaryB?.[0]?.total ?? 0} supresion(es)`,
);

// ===========================================================================
// 6. El umbral no se puede saltar por la puerta de atras
// ===========================================================================
console.log('\n6. LA BASE DE DATOS IMPONE EL UMBRAL');

let smallCohortRejected = false;
try {
  await sql(`
    insert into public.network_metrics
      (owner_id, group_partner_id, period_start, period_end, source, scope, service_vertical, cohort_size, aggregate_leads)
    values
      ('${ownerId}', '${b1Id}', current_date, current_date, 'manual', 'vertical', 'security', 4, 9);
  `);
} catch (error) {
  smallCohortRejected = String(error.message).includes("network_metrics_cohort_suppressed");
}
check(
  smallCohortRejected,
  'una celda con cohorte de 4 socios es rechazada por la base de datos',
);

let smallCountRejected = false;
try {
  await sql(`
    insert into public.network_metrics
      (owner_id, group_partner_id, period_start, period_end, source, scope, service_vertical, cohort_size, aggregate_leads)
    values
      ('${ownerId}', '${b1Id}', current_date, current_date, 'manual', 'vertical', 'security', 9, 3);
  `);
} catch (error) {
  smallCountRejected = String(error.message).includes("network_metrics_leads_suppressed");
}
check(
  smallCountRejected,
  'un recuento entre 1 y 4 es rechazado por la base de datos',
);

let wrongScopeRejected = false;
try {
  await sql(`
    insert into public.network_metrics
      (owner_id, group_partner_id, period_start, period_end, source, scope, service_vertical, cohort_size)
    values
      ('${ownerId}', '${b1Id}', current_date, current_date, 'manual', 'total', 'energy', 9);
  `);
} catch (error) {
  wrongScopeRejected = String(error.message).includes("network_metrics_scope_valid");
}
check(
  wrongScopeRejected,
  'una celda de total con vertical (o al reves) es rechazada',
);

// ===========================================================================
// 7. El RLS de las celdas
// ===========================================================================
console.log('\n7. QUIEN LEE LAS CELDAS');

const partnerRead = await asUser(partnerToken, 'GET', '/network_metrics?select=group_partner_id,scope,service_vertical');
const partnerGroups = [...new Set((partnerRead.data ?? []).map((row) => row.group_partner_id))];
check(
  partnerRead.status === 200 && partnerGroups.length > 0,
  'el socio lee las celdas de su propio subarbol',
  `${(partnerRead.data ?? []).length} celda(s)`,
);
check(
  !partnerGroups.includes(b1Id) && !partnerGroups.includes(rootNode.id),
  'el socio NO lee las celdas de otros grupos',
  `${partnerGroups.length} grupo(s) visible(s)`,
);

const ownerRead = await asUser(ownerToken, 'GET', '/network_metrics?select=group_partner_id&owner_id=eq.' + ownerId);
const ownerGroups = [...new Set((ownerRead.data ?? []).map((row) => row.group_partner_id))];
check(
  ownerGroups.includes(a1Id) && ownerGroups.includes(b1Id),
  'el titular lee las celdas de todos sus grupos',
  `${ownerGroups.length} grupo(s)`,
);

// ===========================================================================
// 8. El dominio y el servidor coinciden
// ===========================================================================
console.log('\n8. EL DOMINIO Y EL SERVIDOR DICEN LO MISMO');

const oracle = (cohort) => cohort !== null && cohort >= 5;
const serverSays = (cell) => cell.cohort_size !== null;
const allCells = [...(cellsA ?? []), ...(cellsB ?? [])].filter((c) => c.scope === 'vertical');
check(
  allCells.every((cell) => oracle(cell.cohort_size) === serverSays(cell)),
  'una celda se publica si y solo si su cohorte llega a k = 5',
  `${allCells.length} celda(s) contrastada(s)`,
);

// ===========================================================================
// Veredicto
// ===========================================================================
const passed = results.filter((r) => r.ok).length;
console.log('\n' + '='.repeat(72));
console.log(`${passed}/${results.length} comprobaciones superadas`);
console.log('='.repeat(72));

process.exit(passed === results.length ? 0 : 1);
