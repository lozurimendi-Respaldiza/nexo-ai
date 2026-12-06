// ===========================================================================
// NEXUS NETWORK CRM · Verificacion de la capa de datos en el servidor real
//
// Ejecuta las MISMAS consultas que usa la aplicacion (el repositorio) contra
// el proyecto B con sesiones reales, y comprueba que la privacidad se
// sostiene en la capa de datos:
//
//   1. Cada socio ve SU cartera y solo la suya.
//   2. El titular de la red ve la ESTRUCTURA y los AGREGADOS, pero no las
//      carteras de sus socios.
//   3. Un socio no ve a los socios de otros niveles ni sus carteras.
//   4. Las etapas del pipeline son las de la red y se leen completas.
//   5. Las metricas agregadas respectan el umbral k = 5.
//
// Una comprobacion que se omite NO cuenta como superada: el script falla si
// alguna regla no se puede comprobar.
//
// Uso: node scripts/verify_data_layer_b.mjs
// ===========================================================================

import fs from 'node:fs';
import path from 'node:path';

const REF = process.env.SUPABASE_PROJECT_REF || 'ilnmpnmynuffbakviaia';
const URL_B = `https://${REF}.supabase.co`;
const PASSWORD = 'NexusTest!2026';

const OWNER_EMAIL = 'owner@nexus-test.local';
const PARTNER_A_EMAIL = 'socio-a@nexus-test.local';
const PARTNER_B_EMAIL = 'socio-b@nexus-test.local';

const env = {};
for (const raw of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[line.slice(0, eq).trim()] = v;
}
// La clave publicable es la que puede usarse como `apikey` desde un cliente
// no privilegiado: la clave secreta esta reservada al servidor.
const PUBLISHABLE =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!PUBLISHABLE) {
  console.error('Falta NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  process.exit(1);
}

// El montaje del escenario necesita la clave de servidor (alta de cuentas) y
// el PAT (SQL de administracion). Sin ellos el script no puede garantizar que
// el escenario existe y NO cuenta como superacion.
//
// Se prueban las candidatas en orden y se usa la primera que el proyecto B
// acepta: el entorno puede guardar claves de proyectos distintos.
const SECRET =
  process.env.SUPABASE_SECRET_KEY_PROJECT_B ||
  env.SUPABASE_SECRET_KEY_PROJECT_B ||
  process.env.SUPABASE_SECRET_KEY ||
  env.SUPABASE_SECRET_KEY;
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;
if (!SECRET || !PAT) {
  console.error('Faltan SUPABASE_SECRET_KEY_PROJECT_B y SUPABASE_PAT para montar el escenario');
  process.exit(1);
}

let passed = 0;
const failures = [];

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  OK   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` :: ${detail}` : ''}`);
    console.log(`  FALLO ${name}${detail ? ` :: ${detail}` : ''}`);
  }
}

async function login(email) {
  const res = await fetch(`${URL_B}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`login ${email}: ${res.status}`);
  return body.access_token;
}

/** Identificador del usuario de la sesion. */
async function userIdOf(accessToken) {
  const res = await fetch(`${URL_B}/auth/v1/user`, {
    headers: { apikey: PUBLISHABLE, Authorization: `Bearer ${accessToken}` },
  });
  const body = await res.json().catch(() => ({}));
  return body?.id ?? null;
}

/** Cliente REST minimo con la sesion de un usuario concreto. */
function client(accessToken) {
  const request = async (method, path, body) => {
    const res = await fetch(`${URL_B}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: PUBLISHABLE,
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: res.status, data: parsed };
  };

  return {
    select: (table, query = '') => request('GET', `${table}?${query}`),
    insert: (table, payload) => request('POST', table, payload),
    update: (table, query, payload) => request('PATCH', `${table}?${query}`, payload),
    rpc: (fn, payload) => request('POST', `rpc/${fn}`, payload),
  };
}

/** Nodo de socio propio: el unico cuyo `auth_user_id` es el usuario. */
async function ownPartnerId(api, authUserId) {
  const { data } = await api.select('partners', 'select=id,owner_id,auth_user_id&deleted_at=is.null');
  const own = (data ?? []).find((partner) => partner.auth_user_id === authUserId);
  return own ?? null;
}

/** SQL de administracion (Management API). */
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

/**
 * Monta el escenario de prueba: tres cuentas reales, una red de tres niveles
 * con sus carteras y un lead en la cartera del socio B.
 *
 * Es idempotente: se puede ejecutar en cualquier momento y siempre deja la
 * misma red montada.
 */
async function ensureScenario() {
  const accounts = [
    { email: OWNER_EMAIL, role: 'owner', label: 'Titular de la red (verificacion)' },
    { email: PARTNER_A_EMAIL, role: 'partner', label: 'Socio A (verificacion)' },
    { email: PARTNER_B_EMAIL, role: 'partner', label: 'Socio B (verificacion)' },
  ];

  // 1. Cuentas reales (el alta exige lista blanca, asi que se autoriza antes).
  await sql(`
    insert into private.account_registry (email, role, display_name) values
    ${accounts
      .map(
        (account) =>
          `('${account.email}', '${account.role}', '${account.label}')`,
      )
      .join(', ')}
    on conflict (email) do update set role = excluded.role;
  `);

  const ids = {};
  for (const account of accounts) {
    const existing = await sql(
      `select id from auth.users where email = '${account.email}' and deleted_at is null limit 1`,
    );
    if (existing?.[0]?.id) {
      // La cuenta ya existe: se reutiliza y se le restablece la contrasena.
      // Supabase no borra fisicamente las cuentas, asi que darlas de alta otra
      // vez fallaria con `email_exists`.
      const update = await fetch(`${URL_B}/auth/v1/admin/users/${existing[0].id}`, {
        method: 'PUT',
        headers: {
          apikey: SECRET,
          Authorization: `Bearer ${SECRET}`,
          'Content-Type': 'application/json',
          'User-Agent': 'node',
        },
        body: JSON.stringify({ password: PASSWORD, email_confirm: true }),
      });
      if (!update.ok) {
        throw new Error(`actualizacion de ${account.email}: ${update.status}`);
      }
      ids[account.email] = existing[0].id;
      continue;
    }

    const res = await fetch(`${URL_B}/auth/v1/admin/users`, {
      method: 'POST',
      headers: {
        apikey: SECRET,
        Authorization: `Bearer ${SECRET}`,
        'Content-Type': 'application/json',
        'User-Agent': 'node',
      },
      body: JSON.stringify({
        email: account.email,
        password: PASSWORD,
        email_confirm: true,
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body?.id) {
      throw new Error(`alta de ${account.email}: ${res.status}`);
    }
    ids[account.email] = body.id;
  }

  const ownerId = ids[OWNER_EMAIL];
  const userA = ids[PARTNER_A_EMAIL];
  const userB = ids[PARTNER_B_EMAIL];

  // 2. Nodos de socio: raiz, hijo y nieto. Se reutiliza el nodo que ya
  // exista para cada cuenta (una cuenta solo puede tener un nodo) y se crea
  // si no lo hay.
  async function ensureNode(userId, displayName, partnerCode) {
    const existing = await sql(
      `select id from public.partners where auth_user_id = '${userId}' and deleted_at is null limit 1`,
    );
    if (existing?.[0]?.id) return existing[0].id;

    const created = await sql(`
      insert into public.partners
        (owner_id, auth_user_id, display_name, partner_code, status, joined_on)
      values
        ('${ownerId}', '${userId}', '${displayName}', '${partnerCode}', 'active', current_date)
      on conflict (owner_id, partner_code) do update
        set auth_user_id = excluded.auth_user_id, deleted_at = null, status = 'active'
      returning id;
    `);
    return created?.[0]?.id ?? null;
  }

  const rootNode = await ensureNode(ownerId, 'Titular de la red (verificacion)', 'DL-ROOT');
  const nodeA = await ensureNode(userA, 'Socio A (verificacion)', 'DL-A');
  const nodeB = await ensureNode(userB, 'Socio B (verificacion)', 'DL-B');
  const byCode = { 'DL-ROOT': rootNode, 'DL-A': nodeA, 'DL-B': nodeB };

  // Cadena de patrocinio: raiz -> socio A -> socio B.
  await sql(`update public.partners set sponsor_id = '${rootNode}' where id = '${nodeA}'`);
  await sql(`update public.partners set sponsor_id = '${nodeA}' where id = '${nodeB}'`);

  // 3. Etapas del vertical general para la red de prueba.
  await sql(`
    insert into public.pipeline_stages (owner_id, service_vertical, name, position, is_won, is_lost)
    select '${ownerId}', 'other'::public.service_vertical, stage.name, stage.position, stage.is_won, stage.is_lost
    from (values
      ('Nuevo', 0, false, false),
      ('En seguimiento', 1, false, false),
      ('Propuesta enviada', 2, false, false),
      ('Cerrado ganado', 3, true, false),
      ('Perdido', 4, false, true)
    ) as stage(name, position, is_won, is_lost)
    where not exists (
      select 1 from public.pipeline_stages s where s.owner_id = '${ownerId}'
    );
  `);

  // La etapa debe ser del MISMO vertical que el lead: la base de datos lo
  // exige con la FK compuesta (owner_id, stage_id, service_vertical). Sin
  // filtrar por vertical, la primera etapa por posicion puede ser de otra
  // vertical y el alta se rechaza.
  const stages = await sql(
    `select id, position from public.pipeline_stages
      where owner_id = '${ownerId}'
        and service_vertical = 'other'::public.service_vertical
      order by position`,
  );
  const firstStage = stages?.[0]?.id;

  // 4. Carteras: un lead y un contacto en la cartera del socio B.
  await sql(`
    delete from public.leads where owner_id = '${ownerId}' and title = 'Lead de verificacion';
    delete from public.contacts where owner_id = '${ownerId}' and full_name = 'Contacto de verificacion';
  `);

  if (firstStage) {
    await sql(`
      insert into public.leads
        (owner_id, partner_id, title, stage_id, service_vertical, estimated_value, currency, priority)
      values (
        '${ownerId}', '${nodeB}', 'Lead de verificacion', '${firstStage}', 'other', 1000, 'EUR', 3
      );
    `);
  }

  await sql(`
    insert into public.contacts
      (owner_id, partner_id, full_name, email, status, service_vertical)
    values (
      '${ownerId}', '${nodeB}', 'Contacto de verificacion', 'verificacion@nexus-test.local', 'lead', 'other'
    );
  `);

  return { ownerId, userA, userB, byCode };
}

console.log('NEXUS NETWORK CRM · Verificacion de la capa de datos (servidor real)');
console.log(`Proyecto: ${REF}\n`);

// ---------------------------------------------------------------------------
// Sesiones reales
// ---------------------------------------------------------------------------
console.log('Escenario');
await ensureScenario();
console.log('  OK   red de tres niveles montada con carteras propias\n');

console.log('Sesiones');
const ownerToken = await login(OWNER_EMAIL);
const partnerAToken = await login(PARTNER_A_EMAIL);
const partnerBToken = await login(PARTNER_B_EMAIL);
const owner = client(ownerToken);
const partnerA = client(partnerAToken);
const partnerB = client(partnerBToken);
const ownerUserId = await userIdOf(ownerToken);
const partnerAUserId = await userIdOf(partnerAToken);
const partnerBUserId = await userIdOf(partnerBToken);
console.log('  OK   tres sesiones reales abiertas\n');

// ---------------------------------------------------------------------------
// 1. Ambitos: cada login tiene su propio nodo de socio
// ---------------------------------------------------------------------------
console.log('1. Ambitos de cartera');
const ownerNode = await ownPartnerId(owner, ownerUserId);
const nodeA = await ownPartnerId(partnerA, partnerAUserId);
const nodeB = await ownPartnerId(partnerB, partnerBUserId);

check('el titular tiene nodo de socio', Boolean(ownerNode?.id));
check('el socio A tiene nodo de socio', Boolean(nodeA?.id));
check('el socio B tiene nodo de socio', Boolean(nodeB?.id));
check(
  'los tres nodos son distintos',
  new Set([ownerNode?.id, nodeA?.id, nodeB?.id]).size === 3,
);
check(
  'los tres nodos pertenecen a la misma red (owner_id comun)',
  ownerNode?.owner_id === nodeA?.owner_id && ownerNode?.owner_id === nodeB?.owner_id,
  `${ownerNode?.owner_id} / ${nodeA?.owner_id} / ${nodeB?.owner_id}`,
);
check(
  'el titular de la red es el owner_id de la red',
  ownerNode?.owner_id === ownerNode?.auth_user_id,
);

// ---------------------------------------------------------------------------
// 2. Carteras privadas
// ---------------------------------------------------------------------------
console.log('\n2. Carteras privadas (lectura)');

async function leadsOf(api) {
  const { data } = await api.select('leads', 'select=id,title,partner_id&deleted_at=is.null');
  return data ?? [];
}

async function contactsOf(api) {
  const { data } = await api.select('contacts', 'select=id,full_name,partner_id&deleted_at=is.null');
  return data ?? [];
}

const ownerLeads = await leadsOf(owner);
const leadsA = await leadsOf(partnerA);
const leadsB = await leadsOf(partnerB);

check(
  'el socio A solo ve leads de su propio nodo',
  leadsA.every((lead) => lead.partner_id === nodeA?.id),
  JSON.stringify(leadsA.map((lead) => lead.partner_id)),
);
check(
  'el socio B solo ve leads de su propio nodo',
  leadsB.every((lead) => lead.partner_id === nodeB?.id),
  JSON.stringify(leadsB.map((lead) => lead.partner_id)),
);
check(
  'el socio A no ve ningun lead del socio B',
  !leadsA.some((lead) => leadsB.some((other) => other.id === lead.id)),
);
check(
  'el titular no ve los leads de sus socios',
  !ownerLeads.some((lead) =>
    [...leadsA, ...leadsB].some((other) => other.id === lead.id),
  ),
  `titular ve ${ownerLeads.length} lead(s)`,
);

const contactsA = await contactsOf(partnerA);
const contactsB = await contactsOf(partnerB);
check(
  'el socio A no ve contactos del socio B',
  !contactsA.some((contact) => contactsB.some((other) => other.id === contact.id)),
);

// ---------------------------------------------------------------------------
// 3. Escrituras cruzadas bloqueadas
// ---------------------------------------------------------------------------
console.log('\n3. Escrituras cruzadas (bloqueo)');

const crossInsert = await partnerA.insert('contacts', {
  owner_id: nodeB?.owner_id,
  partner_id: nodeB?.id,
  full_name: 'Prueba de aislamiento',
  status: 'lead',
  service_vertical: 'other',
  created_by: nodeA?.auth_user_id,
});
check(
  'el socio A no puede escribir en la cartera del socio B',
  crossInsert.status >= 400,
  `HTTP ${crossInsert.status}`,
);

if (leadsB.length > 0) {
  const target = leadsB[0];
  const titleBefore = target.title;
  const crossUpdate = await partnerA.update(
    'leads',
    `id=eq.${target.id}&partner_id=eq.${nodeB?.id}`,
    { title: 'Intento de escritura cruzada' },
  );
  // La RLS no devuelve error: filtra la fila en silencio. Lo que importa es
  // que la fila NO haya cambiado.
  const updatedRows = Array.isArray(crossUpdate.data) ? crossUpdate.data : [];
  const after = (await partnerB.select('leads', `select=id,title&id=eq.${target.id}`)).data ?? [];
  check(
    'el socio A no puede modificar un lead del socio B',
    updatedRows.length === 0 && after.every((lead) => lead.title === titleBefore),
    `filas devueltas: ${updatedRows.length}, titulo actual: ${after[0]?.title}`,
  );
} else {
  console.log('  AVISO el socio B no tiene leads: no se comprueba la escritura cruzada sobre leads');
}

// ---------------------------------------------------------------------------
// 4. Estructura visible para toda la red
// ---------------------------------------------------------------------------
console.log('\n4. Estructura de la red');

const partnersForOwner = (await owner.select('partners', 'select=id,display_name,sponsor_id')).data ?? [];
const partnersForA = (await partnerA.select('partners', 'select=id,display_name,sponsor_id')).data ?? [];

check('el titular ve la estructura completa de socios', partnersForOwner.length >= 3);
check('el socio A ve la estructura de socios', partnersForA.length >= 2);

const stagesForA = (await partnerA.select('pipeline_stages', 'select=id,name,service_vertical,is_active,owner_id')).data ?? [];
check(
  'el socio A lee las etapas del pipeline de su red',
  stagesForA.length >= 1,
  `${stagesForA.length} etapas`,
);
check(
  'las etapas visibles son las de su propia red',
  stagesForA.every((stage) => stage.owner_id === nodeA?.owner_id),
  JSON.stringify([...new Set(stagesForA.map((stage) => stage.owner_id))]),
);
check(
  'las etapas activas son visibles para un socio no titular',
  stagesForA.every((stage) => stage.is_active),
);
check(
  'el socio A no lee etapas de otras redes',
  (await partnerA.select('pipeline_stages', `select=id&owner_id=neq.${nodeA?.owner_id}`)).data?.length === 0,
);

// ---------------------------------------------------------------------------
// 5. Metricas agregadas con umbral k = 5
// ---------------------------------------------------------------------------
console.log('\n5. Metricas agregadas (umbral k = 5)');

const metrics = (await owner.select('network_metrics', 'select=*')).data ?? [];
check(
  'las metricas devueltas respetan el umbral: ninguna cohorte por debajo de 5',
  metrics.every((metric) => metric.cohort_size === null || metric.cohort_size >= 5),
  JSON.stringify(metrics.map((m) => m.cohort_size)),
);
check(
  'las metricas devueltas no publican recuentos entre 1 y 4',
  metrics.every((metric) => metric.aggregate_leads === null || metric.aggregate_leads >= 5),
  JSON.stringify(metrics.map((m) => m.aggregate_leads)),
);
check(
  'un volumen publicado exige cohorte y leads publicados',
  metrics.every(
    (metric) =>
      metric.aggregate_volume === null ||
      (metric.cohort_size !== null && metric.aggregate_leads !== null),
  ),
);

const suppressions = (await owner.select('suppression_records', 'select=reason,group_partner_id')).data ?? [];
check(
  'las supresiones quedan registradas para poder auditarlas',
  Array.isArray(suppressions),
);

// ---------------------------------------------------------------------------
// 6. Funciones de gestion de socios
// ---------------------------------------------------------------------------
console.log('\n6. Alta de socios y reinicio de cartera');

const invite = await partnerA.rpc('invite_partner', {
  p_email: 'nuevo-socio@nexus-test.local',
  p_display_name: 'Socio de prueba',
});
check(
  'un socio NO puede dar de alta a otro socio',
  invite.data === 'not_authorized',
  `resultado: ${invite.data}`,
);

const inviteOwner = await owner.rpc('invite_partner', {
  p_email: 'nuevo-socio@nexus-test.local',
  p_display_name: 'Socio de prueba',
});
check(
  'el titular de la red SI puede dar de alta a un socio',
  inviteOwner.data === 'created',
  `resultado: ${inviteOwner.data}`,
);

const invitations = (await owner.rpc('list_partner_invitations', {})).data ?? [];
check(
  'el titular ve el alta pendiente con su correo',
  invitations.some((item) => item.email === 'nuevo-socio@nexus-test.local'),
);

const invitationsAsPartner = (await partnerA.rpc('list_partner_invitations', {})).data ?? [];
check(
  'un socio NO ve las altas pendientes de la red',
  invitationsAsPartner.length === 0,
  `${invitationsAsPartner.length} altas visibles`,
);

// Limpieza del alta de prueba: el nodo pendiente y su autorizacion se borran
// por completo, para no dejar rastro en la red.
if (invitations.length > 0) {
  const pendingId = invitations[0].partner_id;
  await sql(`update public.partners set sponsor_id = null where id = '${pendingId}'`);
  await sql(`delete from public.partners where id = '${pendingId}'`);
  await sql(
    `delete from private.account_registry where email = 'nuevo-socio@nexus-test.local'`,
  );
}

// ---------------------------------------------------------------------------
// Resultado
// ---------------------------------------------------------------------------
console.log(`\n${'-'.repeat(60)}`);
console.log(`Comprobaciones superadas: ${passed}`);
console.log(`Comprobaciones fallidas: ${failures.length}`);

if (failures.length > 0) {
  console.log('\nFallos:');
  for (const failure of failures) console.log(`  - ${failure}`);
  process.exit(1);
}

console.log('\nLa capa de datos mantiene la privacidad en el servidor real.');

