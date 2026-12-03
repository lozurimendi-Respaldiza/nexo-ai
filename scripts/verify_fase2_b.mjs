// ===========================================================================
// Verificacion en vivo de la Fase 2 (verticales) en el proyecto B.
//
// Comprueba, contra el servidor real y no contra el SQL:
//
//   1. El catalogo public.vertical_offers existe y lo define el titular.
//   2. El socio LEE el catalogo (es configuracion de red) pero no lo escribe.
//   3. El catalogo no expone datos de cartera: ni columnas personales ni
//      leads ajenos.
//   4. Los atributos sectoriales (sector_data) respetan la cartera: el socio B
//      no lee los atributos del lead ni del contacto del socio A.
//   5. La coherencia vertical-etapa la impone la BASE DE DATOS: no se puede
//      meter un lead de "energy" en una etapa de "security".
//   6. La FK compuesta sigue exigiendo la misma red (una etapa de otra red no
//      se puede usar).
//   7. sector_data tiene que ser un objeto JSON.
//
// Las cuentas son propias de esta verificacion (v2-*), no las del resto.
// Ningun valor de credencial se imprime.
//
// Uso: node scripts/verify_fase2_b.mjs
// ===========================================================================

import fs from 'node:fs';
import path from 'node:path';

const REF = 'ilnmpnmynuffbakviaia';
const PASSWORD = 'NexusTest!2026';
const OWNER_EMAIL = 'v2-owner@nexus-test.local';
const PARTNER_A_EMAIL = 'v2-socio-a@nexus-test.local';
const PARTNER_B_EMAIL = 'v2-socio-b@nexus-test.local';
const TEST_EMAILS = [OWNER_EMAIL, PARTNER_A_EMAIL, PARTNER_B_EMAIL];
const ROOT_CODE = 'V2-ROOT';
const CODE_A = 'V2-A';
const CODE_B = 'V2-B';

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
/**
 * Registra una comprobacion.
 *
 * Acepta los dos ordenes de argumentos para no depender de la posicion:
 *   check(nombre, condicion, detalle)
 *   check(condicion, nombre, detalle)
 */
function check(a, b, detail = '') {
  const name = typeof a === 'boolean' ? String(b) : String(a);
  const ok = typeof a === 'boolean' ? a : Boolean(b);
  results.push({ name, ok, detail });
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
  if (!res.ok) throw new Error(`SQL ${res.status}: ${text.slice(0, 400)}`);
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

/** Peticion REST con la clave publica, simulando a un usuario autenticado. */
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
console.log('VERIFICACION FASE 2 · VERTICALES (proyecto B, en vivo)');
console.log('='.repeat(72));

await sql(`
  delete from public.leads where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.contacts where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.vertical_offers where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  update public.partners set sponsor_id = null
   where partner_code like 'V2-%'
      or sponsor_id in (select id from public.partners where partner_code like 'V2-%');
  delete from public.partners
   where partner_code like 'V2-%'
      or owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.pipeline_stages where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
`);

await sql(`
  insert into private.account_registry (email, role, display_name) values
  ('${OWNER_EMAIL}', 'owner', 'Titular Fase 2'),
  ('${PARTNER_A_EMAIL}', 'partner', 'Socio A Fase 2'),
  ('${PARTNER_B_EMAIL}', 'partner', 'Socio B Fase 2')
  on conflict (email) do nothing;
`);

const ownerId = await ensureUser(OWNER_EMAIL, 'Titular Fase 2');
const partnerAId = await ensureUser(PARTNER_A_EMAIL, 'Socio A Fase 2');
const partnerBId = await ensureUser(PARTNER_B_EMAIL, 'Socio B Fase 2');

await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, status)
  values ('${ownerId}', '${ownerId}', 'Titular Fase 2', '${ROOT_CODE}', 'active')
  on conflict (owner_id, partner_code) do nothing;
`);

// El patrocinio apunta al NODO raiz (su id), no al owner_id: es lo que exige
// la FK compuesta partners_sponsor_same_owner_fk.
const rootNode = (await sql(`
  select id from public.partners
  where owner_id = '${ownerId}' and partner_code = '${ROOT_CODE}'
  limit 1;
`))[0];

const nodeRows = await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, sponsor_id, status)
  values
  ('${ownerId}', '${partnerAId}', 'Socio A Fase 2', '${CODE_A}', '${rootNode.id}', 'active'),
  ('${ownerId}', '${partnerBId}', 'Socio B Fase 2', '${CODE_B}', '${rootNode.id}', 'active')
  on conflict (owner_id, partner_code) do nothing
  returning id, auth_user_id;
`);

const nodeA = nodeRows.find((r) => r.auth_user_id === partnerAId);

// Etapas propias de la verificacion: energia y seguridad, con nombres
// deliberadamente identicos entre verticals para comprobar que la coherencia
// no depende del nombre sino del identificador.
const stageRows = await sql(`
  insert into public.pipeline_stages (owner_id, service_vertical, name, position, is_won, is_lost)
  values
  ('${ownerId}', 'energy', 'Contacto inicial', 0, false, false),
  ('${ownerId}', 'energy', 'Perdido', 1, false, true),
  ('${ownerId}', 'security', 'Contacto inicial', 0, false, false),
  ('${ownerId}', 'security', 'Perdido', 1, false, true)
  on conflict (owner_id, service_vertical, position) do update
    set name = excluded.name
  returning id, service_vertical, name, position;
`);

const energyStage = stageRows.find((s) => s.service_vertical === 'energy' && s.position === 0);
const securityStage = stageRows.find((s) => s.service_vertical === 'security' && s.position === 0);

console.log(`\nEscenario montado: red con dos socios y etapas de energia y seguridad.`);

// ===========================================================================
// 1. El catalogo existe y lo define el titular
// ===========================================================================
console.log('\n1. CATALOGO DE OFERTAS POR VERTICAL');

const offerCode = 'V2-ELEC-001';
await sql(`
  insert into public.vertical_offers
    (owner_id, service_vertical, code, name, description, category, reference_price, currency, attributes)
  values
    ('${ownerId}', 'energy', '${offerCode}', 'Suministro electrico con instalacion',
     'Oferta de prueba de la verificacion de la Fase 2', 'Suministro', 1250.50, 'EUR',
     '{"potencia_kw": 4.5, "incluye_instalacion": true}'::jsonb)
  on conflict (owner_id, service_vertical, code) do nothing;
`);

const offer = (await sql(`
  select id, service_vertical, code, name, reference_price, attributes
  from public.vertical_offers
  where owner_id = '${ownerId}' and code = '${offerCode}'
  limit 1;
`))[0];

check('el titular crea una oferta en el catalogo', Boolean(offer?.id), offer ? offer.code : 'no creada');
check(
  'reference_price' in (offer ?? {}) && offer?.attributes?.potencia_kw === 4.5,
  'la oferta guarda precio de referencia y atributos',
  offer ? `precio ${offer.reference_price}, potencia ${offer.attributes?.potencia_kw}` : '',
);

const duplicate = await sql(`
  insert into public.vertical_offers (owner_id, service_vertical, code, name)
  values ('${ownerId}', 'energy', '${offerCode}', 'Duplicada a proposito')
  on conflict (owner_id, service_vertical, code) do nothing
  returning id;
`);
check(
  (duplicate ?? []).length === 0,
  'no se admiten dos ofertas con el mismo codigo en el mismo vertical',
);

const otherVerticalSameCode = await sql(`
  insert into public.vertical_offers (owner_id, service_vertical, code, name)
  values ('${ownerId}', 'security', '${offerCode}', 'Mismo codigo, otro vertical')
  on conflict (owner_id, service_vertical, code) do nothing
  returning id;
`);
check(
  (otherVerticalSameCode ?? []).length === 1,
  'el mismo codigo SÍ puede existir en otro vertical',
);

// ===========================================================================
// 2. El socio lee el catalogo pero no lo escribe
// ===========================================================================
console.log('\n2. EL SOCIO LEE EL CATALOGO (configuracion de red)');

const tokenA = await signIn(PARTNER_A_EMAIL);
const tokenB = await signIn(PARTNER_B_EMAIL);
check('el socio A puede autenticarse', Boolean(tokenA));
check('el socio B puede autenticarse', Boolean(tokenB));

if (tokenA) {
  const read = await asUser(tokenA, 'GET', `/vertical_offers?select=id,name&owner_id=eq.${ownerId}`);
  check(
    read.status === 200 && (read.data ?? []).length >= 1,
    'el socio A lee el catalogo de la red',
    `HTTP ${read.status}, ${(read.data ?? []).length} oferta(s)`,
  );

  const write = await asUser(tokenA, 'POST', '/vertical_offers', {
    owner_id: ownerId,
    service_vertical: 'energy',
    code: 'V2-INTENTO',
    name: 'Intento de escritura no autorizado',
  });
  check(
    write.status === 403 || write.status === 401,
    'el socio NO puede escribir en el catalogo (solo el titular)',
    `HTTP ${write.status}`,
  );
}

// ===========================================================================
// 3. El catalogo no expone datos de cartera
// ===========================================================================
console.log('\n3. EL CATALOGO NO EXPONE DATOS DE CARTERA');

const offerColumns = await sql(`
  select column_name from information_schema.columns
  where table_schema = 'public' and table_name = 'vertical_offers';
`);
const columnNames = offerColumns.map((c) => c.column_name);
const suspicious = columnNames.filter((c) =>
  /lead|contact|partner|customer|email|phone|note|sector_data/i.test(c),
);
check(
  suspicious.length === 0,
  'la tabla del catalogo no tiene columnas de datos personales',
  suspicious.length ? suspicious.join(', ') : `${columnNames.length} columnas`,
);

const rlsCount = await sql(`
  select count(*)::int as total from pg_policies
  where schemaname = 'public' and tablename = 'vertical_offers';
`);
check(
  (rlsCount?.[0]?.total ?? 0) >= 4,
  'el catalogo tiene politicas RLS propias',
  `${rlsCount?.[0]?.total ?? 0} politicas`,
);

// ===========================================================================
// 4. Atributos sectoriales y aislamiento de cartera
// ===========================================================================
console.log('\n4. ATRIBUTOS SECTORIALES (sector_data) Y AISLAMIENTO DE CARTERA');

await sql(`
  insert into public.contacts
    (owner_id, partner_id, full_name, email, service_vertical, sector_data)
  values
  ('${ownerId}', '${nodeA.id}', 'Contacto V2 A', 'v2-contacto-a@nexus-test.local', 'energy',
   '{"potencia_kw": 4.5, "cups": "ES0000000000000000"}'::jsonb)
  on conflict do nothing;
`);

const contactA = (await sql(`
  select id from public.contacts
  where owner_id = '${ownerId}' and email = 'v2-contacto-a@nexus-test.local'
  limit 1;
`))[0];

const leadA = (await sql(`
  insert into public.leads
    (owner_id, partner_id, contact_id, stage_id, title, service_vertical, estimated_value, offer_id, sector_data)
  values
    ('${ownerId}', '${nodeA.id}', '${contactA?.id}', '${energyStage.id}', 'Lead de energia del socio A',
     'energy', 900.00, '${offer?.id}', '{"potencia_kw": 4.5, "cups": "ES0000000000000000"}'::jsonb)
  returning id, sector_data, offer_id;
`))[0];

check('el socio A da de alta un lead de energia con atributos sectoriales', Boolean(leadA?.id));

if (tokenB && leadA?.id) {
  const readLead = await asUser(tokenB, 'GET', `/leads?id=eq.${leadA.id}&select=id,sector_data,offer_id`);
  check(
    (readLead.data ?? []).length === 0,
    'el socio B NO lee los atributos sectoriales del lead del socio A',
    `${(readLead.data ?? []).length} lead(s) visible(s)`,
  );

  const readContact = await asUser(tokenB, 'GET', `/contacts?id=eq.${contactA?.id}&select=id,sector_data`);
  check(
    (readContact.data ?? []).length === 0,
    'el socio B NO lee los atributos sectoriales del contacto del socio A',
    `${(readContact.data ?? []).length} contacto(s) visible(s)`,
  );
}

if (tokenA && leadA?.id) {
  const readOwn = await asUser(tokenA, 'GET', `/leads?id=eq.${leadA.id}&select=id,sector_data,offer_id`);
  const row = (readOwn.data ?? [])[0];
  check(
    (readOwn.data ?? []).length === 1,
    'el socio A si lee su propio lead con atributos',
    `${(readOwn.data ?? []).length} lead(s)`,
  );
  check(
    row?.sector_data?.potencia_kw === 4.5 && row?.sector_data?.cups === 'ES0000000000000000',
    'los atributos sectoriales se guardan y se devuelven',
    row?.sector_data ? Object.keys(row.sector_data).join(', ') : 'sin sector_data',
  );
  check('el lead apunta a la oferta del catalogo', row?.offer_id === offer?.id);
}

// ===========================================================================
// 5. Coherencia vertical-etapa impuesta por la base de datos
// ===========================================================================
console.log('\n5. COHERENCIA VERTICAL-ETAPA IMPUESTA POR LA BASE DE DATOS');

let crossRejected = false;
let crossDetail = '';
try {
  await sql(`
    insert into public.leads (owner_id, partner_id, stage_id, title, service_vertical)
    values ('${ownerId}', '${nodeA.id}', '${securityStage.id}',
            'Lead de energia en etapa de seguridad (debe fallar)', 'energy');
  `);
  crossDetail = 'la insercion NO fue rechazada';
} catch {
  crossRejected = true;
  crossDetail = 'FK compuesta activa';
}
check(
  crossRejected,
  'la base de datos RECHAZA un lead de energia en una etapa de seguridad',
  crossDetail,
);

const sameNameOk = await sql(`
  insert into public.leads (owner_id, partner_id, stage_id, title, service_vertical)
  values ('${ownerId}', '${nodeA.id}', '${energyStage.id}',
          'Lead de energia en etapa de energia (debe pasar)', 'energy')
  on conflict do nothing
  returning id;
`);
check(
  (sameNameOk ?? []).length === 1,
  'la base de datos ACEPTA un lead de energia en una etapa de energia',
);

// Nombre de etapa identico en otro vertical: la coherencia no depende del nombre
const sameNameOther = await sql(`
  insert into public.leads (owner_id, partner_id, stage_id, title, service_vertical)
  values ('${ownerId}', '${nodeA.id}', '${securityStage.id}',
          'Lead de seguridad en etapa de seguridad (debe pasar)', 'security')
  on conflict do nothing
  returning id;
`);
check(
  (sameNameOther ?? []).length === 1,
  'una etapa con el MISMO nombre en otro vertical si vale (coherencia por id, no por nombre)',
);

// ===========================================================================
// 6. La FK compuesta sigue exigiendo la misma red
// ===========================================================================
console.log('\n6. AISLAMIENTO DE RED EN LAS REFERENCIAS');

const otherOwnerStage = await sql(`
  insert into public.pipeline_stages (owner_id, service_vertical, name, position)
  values ((select id from auth.users where email = 'v2-socio-b@nexus-test.local'),
          'energy', 'Etapa de otra red', 0)
  on conflict do nothing
  returning id;
`);

if ((otherOwnerStage ?? [])[0]?.id) {
  let crossNetworkRejected = false;
  try {
    await sql(`
      insert into public.leads (owner_id, partner_id, stage_id, title, service_vertical)
      values ('${ownerId}', '${nodeA.id}', '${(otherOwnerStage ?? [])[0].id}',
              'Lead con etapa de otra red (debe fallar)', 'energy');
    `);
  } catch {
    crossNetworkRejected = true;
  }
  check(
    crossNetworkRejected,
    'la base de datos RECHAZA un lead que apunte a una etapa de otra red',
  );
}

// ===========================================================================
// 7. sector_data tiene que ser un objeto
// ===========================================================================
console.log('\n7. INTEGRIDAD DE LOS ATRIBUTOS SECTORIALES');

let badSectorRejected = false;
try {
  await sql(`
    insert into public.leads (owner_id, partner_id, stage_id, title, service_vertical, sector_data)
    values ('${ownerId}', '${nodeA.id}', '${energyStage.id}',
            'Lead con sector_data invalido', 'energy', '"no-es-un-objeto"'::jsonb);
  `);
} catch {
  badSectorRejected = true;
}
check(
  badSectorRejected,
  'la base de datos rechaza un sector_data que no es un objeto JSON',
);

const defaultSector = await sql(`
  select sector_data from public.leads
  where owner_id = '${ownerId}' and title = 'Lead de energia en etapa de energia (debe pasar)'
  limit 1;
`);
check(
  defaultSector?.[0]?.sector_data !== null && typeof defaultSector?.[0]?.sector_data === 'object',
  'sector_data por defecto es un objeto vacio, no null',
  JSON.stringify(defaultSector?.[0]?.sector_data ?? null),
);

// ===========================================================================
// Limpieza
// ===========================================================================
console.log('\nLimpieza del escenario...');
await sql(`
  delete from public.leads where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.contacts where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.vertical_offers where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  update public.partners set sponsor_id = null
   where partner_code like 'V2-%'
      or sponsor_id in (select id from public.partners where partner_code like 'V2-%');
  delete from public.partners
   where partner_code like 'V2-%'
      or owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
  delete from public.pipeline_stages where owner_id in (select id from auth.users where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')}));
`);
await sql(`delete from private.account_registry where email in (${TEST_EMAILS.map((e) => `'${e}'`).join(',')});`);

// ===========================================================================
// Resumen
// ===========================================================================
const failed = results.filter((r) => !r.ok);
console.log('');
console.log('='.repeat(72));
console.log(`Verificacion Fase 2: ${results.length - failed.length}/${results.length} reglas`);
if (failed.length) {
  console.log('');
  console.log('Fallos:');
  for (const f of failed) console.log(`  - ${f.name}${f.detail ? ` (${f.detail})` : ''}`);
}
console.log('='.repeat(72));

process.exit(failed.length === 0 ? 0 : 1);
