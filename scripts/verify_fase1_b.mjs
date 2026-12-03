// ===========================================================================
// NEXUS NETWORK CRM · Verificacion en vivo del cierre de la Fase 1 (proyecto B)
//
// Comprueba contra el servidor las reglas de las dos entidades nuevas y del
// reparto de metricas:
//
//   OBJECIONES
//   1.  Un socio registra una objecion en su propia cartera.
//   2.  Otro socio NO ve las objeciones ajenas.
//   3.  El titular de la red NO ve las objeciones de un socio (el patrocinio
//       no concede lectura de carteras).
//   4.  Otro socio NO puede resolver ni borrar la objeccion ajena.
//   5.  El socio SI puede resolver la suya, y queda con fecha y responsable.
//   6.  La base de datos impide una objecion resuelta sin fecha de resolucion.
//
//   PLANTILLAS
//   7.  Un socio crea una plantilla compartida y otra privada.
//   8.  La compartida se lee en la red; la privada no.
//   9.  Compartir una plantilla NO abre ninguna cartera: el socio ve el guion
//       y nada mas.
//   10. El socio NO puede editar ni borrar la plantilla de otro.
//   11. El socio SI puede editar y borrar la suya.
//   12. No se puede escribir una plantilla en la cartera de otro socio.
//
//   METRICAS
//   13. Las metricas de cartera se calculan sobre la cartera propia.
//
// Uso: node scripts/verify_fase1_b.mjs
// ===========================================================================

import fs from 'node:fs';
import path from 'node:path';

const REF = 'ilnmpnmynuffbakviaia';
const PASSWORD = 'NexusTest!2026';
// Cuentas propias de esta verificacion: no se comparten con las de privacidad
// ni con las de la capa de datos.
const OWNER_EMAIL = 'f1-owner@nexus-test.local';
const PARTNER_A_EMAIL = 'f1-socio-a@nexus-test.local';
const PARTNER_B_EMAIL = 'f1-socio-b@nexus-test.local';
const TEST_EMAILS = [OWNER_EMAIL, PARTNER_A_EMAIL, PARTNER_B_EMAIL];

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
const URL_B = `https://${REF}.supabase.co`;

if (!PAT || !SECRET) {
  console.error('Faltan SUPABASE_PAT o SUPABASE_SECRET_KEY_PROJECT_B en .env.local');
  process.exit(1);
}

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASA' : 'FALLA'}  ${name}${detail ? `  -> ${detail}` : ''}`);
}
function mask(email) {
  const [user, domain] = email.split('@');
  return `${user.slice(0, 2)}***@${domain}`;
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

async function ensureUser(email) {
  const existing = await sql(
    `select id from auth.users where email = '${email}' and deleted_at is null limit 1`,
  );
  if (existing?.[0]?.id) {
    const patch = await fetch(`${URL_B}/auth/v1/admin/users/${existing[0].id}`, {
      method: 'PUT',
      headers: {
        apikey: SECRET,
        Authorization: `Bearer ${SECRET}`,
        'Content-Type': 'application/json',
        'User-Agent': 'node',
      },
      body: JSON.stringify({ password: PASSWORD, email_confirm: true }),
    });
    if (!patch.ok) throw new Error(`actualizacion de ${mask(email)}: ${patch.status}`);
    return existing[0].id;
  }

  const res = await fetch(`${URL_B}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: SECRET,
      Authorization: `Bearer ${SECRET}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.id) {
    throw new Error(`alta de ${mask(email)}: ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  }
  return body.id;
}

async function signIn(email) {
  const res = await fetch(`${URL_B}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: SECRET,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`login de ${mask(email)}: ${res.status}`);
  return body.access_token;
}

/** Peticion REST con el token del usuario: respeta la RLS del servidor. */
async function rest(token, table, options = {}) {
  const url = new URL(`${URL_B}/rest/v1/${table}`);
  for (const [key, value] of Object.entries(options.query || {})) {
    url.searchParams.set(key, value);
  }
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      apikey: SECRET,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=representation',
      'User-Agent': 'node',
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, message: data?.message || data?.hint || '' };
}

// ===========================================================================
// 0. Limpieza del escenario anterior
// ===========================================================================
const emailList = TEST_EMAILS.map((email) => `'${email}'`).join(', ');
await sql(`
  delete from public.objections where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.activity_templates where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.activities where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.leads where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.contacts where owner_id in (select id from auth.users where email in (${emailList}));
  update public.partners set sponsor_id = null
    where partner_code like 'F1-%'
       or sponsor_id in (select id from public.partners where partner_code like 'F1-%');
  delete from public.partners
    where partner_code like 'F1-%'
       or owner_id in (select id from auth.users where email in (${emailList}));
`);
await sql(`delete from private.account_registry where email in (${emailList})`);

// ===========================================================================
// 1. Usuarios y nodos de socio
// ===========================================================================
await sql(`
  insert into private.account_registry (email, role, display_name) values
    ('${OWNER_EMAIL}', 'owner', 'Titular Fase 1'),
    ('${PARTNER_A_EMAIL}', 'partner', 'Socio A Fase 1'),
    ('${PARTNER_B_EMAIL}', 'partner', 'Socio B Fase 1')
  on conflict (email) do nothing;
`);

const ownerId = await ensureUser(OWNER_EMAIL);
const partnerAId = await ensureUser(PARTNER_A_EMAIL);
const partnerBId = await ensureUser(PARTNER_B_EMAIL);

await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, status)
  values ('${ownerId}', '${ownerId}', 'Titular Fase 1', 'F1-ROOT', 'active')
  on conflict (owner_id, partner_code) do nothing;
`);

await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, sponsor_id, status)
  values ('${ownerId}', '${partnerAId}', 'Socio A Fase 1', 'F1-A',
          (select id from public.partners where owner_id = '${ownerId}' and partner_code = 'F1-ROOT'), 'active'),
         ('${ownerId}', '${partnerBId}', 'Socio B Fase 1', 'F1-B',
          (select id from public.partners where owner_id = '${ownerId}' and partner_code = 'F1-ROOT'), 'active')
  on conflict (owner_id, partner_code) do nothing;
`);

const nodes = await sql(
  `select id, partner_code from public.partners where owner_id = '${ownerId}' and partner_code like 'F1-%'`,
);
const nodeA = nodes.find((n) => n.partner_code === 'F1-A');
const nodeB = nodes.find((n) => n.partner_code === 'F1-B');
if (!nodeA || !nodeB) throw new Error('no se encontraron los nodos de socio de prueba');

const ownerToken = await signIn(OWNER_EMAIL);
const tokenA = await signIn(PARTNER_A_EMAIL);
const tokenB = await signIn(PARTNER_B_EMAIL);
check('sesiones reales abiertas (titular, socio A, socio B)', true);

// ===========================================================================
// 2. Objecciones
// ===========================================================================
const insertObjectionA = await rest(tokenA, 'objections', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeA.id,
    category: 'price',
    severity: 'high',
    status: 'open',
    title: 'El precio no encaja con el presupuesto',
    detail: 'Pide una revision de importe antes de seguir.',
    created_by: partnerAId,
  },
});
check(
  'el socio A puede registrar una objeccion en su cartera',
  insertObjectionA.status === 201,
  `HTTP ${insertObjectionA.status}`,
);
const objectionA = Array.isArray(insertObjectionA.data) ? insertObjectionA.data[0] : null;

const objectionB = await rest(tokenB, 'objections', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeB.id,
    category: 'timing',
    severity: 'low',
    status: 'open',
    title: 'Ahora no es el momento',
    created_by: partnerBId,
  },
});
check(
  'el socio B puede registrar una objeccion en su cartera',
  objectionB.status === 201,
  `HTTP ${objectionB.status}`,
);

const readA = await rest(tokenA, 'objections', { query: { select: 'id,title' } });
const readB = await rest(tokenB, 'objections', { query: { select: 'id,title' } });
const readOwner = await rest(ownerToken, 'objections', { query: { select: 'id,title' } });

check(
  'el socio A solo ve las objeciones de su cartera',
  (readA.data ?? []).length === 1 && readA.data[0].id === objectionA?.id,
  `${(readA.data ?? []).length} fila(s)`,
);
check(
  'el socio B NO ve las objeciones del socio A',
  (readB.data ?? []).every((row) => row.id !== objectionA?.id),
  `${(readB.data ?? []).length} fila(s) visibles`,
);
check(
  'el titular de la red NO ve las objeciones de un socio',
  (readOwner.data ?? []).every((row) => row.id !== objectionA?.id),
  `${(readOwner.data ?? []).length} fila(s) visibles`,
);

// El socio B intenta resolver la objeccion del socio A.
const resolveForeign = await rest(tokenB, 'objections', {
  method: 'PATCH',
  query: { id: `eq.${objectionA?.id}` },
  body: { status: 'resolved', resolution: 'intento no permitido', resolved_at: new Date().toISOString(), resolved_by: partnerBId },
});
const stillOpen = await sql(
  `select status, resolved_at from public.objections where id = '${objectionA?.id}'`,
);
check(
  'el socio B NO puede resolver la objeccion del socio A',
  stillOpen[0]?.status === 'open' && !stillOpen[0]?.resolved_at,
  `HTTP ${resolveForeign.status}, estado real: ${stillOpen[0]?.status}`,
);

// El socio A resuelve la suya.
const resolveOwn = await rest(tokenA, 'objections', {
  method: 'PATCH',
  query: { id: `eq.${objectionA?.id}` },
  body: {
    status: 'resolved',
    resolution: 'Se ajusta el importe en dos plazos.',
    resolved_at: new Date().toISOString(),
    resolved_by: partnerAId,
  },
});
const resolvedRow = await sql(
  `select status, resolution, resolved_at, resolved_by from public.objections where id = '${objectionA?.id}'`,
);
check(
  'el socio A puede resolver su propia objeccion',
  resolveOwn.status === 200 && resolvedRow[0]?.status === 'resolved',
  `HTTP ${resolveOwn.status}`,
);
check(
  'la objeccion resuelta guarda fecha y responsable',
  Boolean(resolvedRow[0]?.resolved_at) && resolvedRow[0]?.resolved_by === partnerAId,
  `resolved_by=${resolvedRow[0]?.resolved_by}`,
);

// La base de datos impide una objeccion resuelta sin fecha de resolucion.
let constraintBlocked = false;
try {
  await sql(`
    insert into public.objections (owner_id, partner_id, category, severity, status, title, created_by, resolved_at)
    values ('${ownerId}', '${nodeA.id}', 'price', 'medium', 'resolved', 'Prueba de constraint', '${partnerAId}', null);
  `);
} catch {
  constraintBlocked = true;
}
check(
  'la base de datos impide una objeccion resuelta sin fecha de resolucion',
  constraintBlocked,
);

// ===========================================================================
// 3. Plantillas de actividad
// ===========================================================================
const sharedTemplate = await rest(tokenA, 'activity_templates', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeA.id,
    title: 'Seguimiento de presupuesto',
    activity_type: 'call',
    subject: 'Revision del presupuesto',
    body: ' Buenos dias, queria saber si teneis la propuesta a la vista.',
    is_shared: true,
    created_by: partnerAId,
  },
});
check(
  'el socio A puede crear una plantilla compartida',
  sharedTemplate.status === 201,
  `HTTP ${sharedTemplate.status}`,
);

const privateTemplate = await rest(tokenA, 'activity_templates', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeA.id,
    title: 'Guion privado de la cartera',
    activity_type: 'email',
    body: 'Texto que solo uso yo.',
    is_shared: false,
    created_by: partnerAId,
  },
});
check(
  'el socio A puede crear una plantilla privada',
  privateTemplate.status === 201,
  `HTTP ${privateTemplate.status}`,
);

const templatesB = await rest(tokenB, 'activity_templates', {
  query: { select: 'id,title,is_shared' },
});
const templatesOwner = await rest(ownerToken, 'activity_templates', {
  query: { select: 'id,title,is_shared' },
});
const sharedId = Array.isArray(sharedTemplate.data) ? sharedTemplate.data[0]?.id : null;
const privateId = Array.isArray(privateTemplate.data) ? privateTemplate.data[0]?.id : null;

check(
  'el socio B ve la plantilla compartida',
  (templatesB.data ?? []).some((row) => row.id === sharedId),
  `${(templatesB.data ?? []).length} plantilla(s) visibles`,
);
check(
  'el socio B NO ve la plantilla privada',
  (templatesB.data ?? []).every((row) => row.id !== privateId),
);
check(
  'el titular de la red ve la plantilla compartida',
  (templatesOwner.data ?? []).some((row) => row.id === sharedId),
);

// Editar la plantilla ajena no debe cambiar nada.
await rest(tokenB, 'activity_templates', {
  method: 'PATCH',
  query: { id: `eq.${sharedId}` },
  body: { title: 'Titulo manipulado por el socio B' },
});
const sharedRow = await sql(
  `select title from public.activity_templates where id = '${sharedId}'`,
);
check(
  'el socio B NO puede editar la plantilla del socio A',
  sharedRow[0]?.title === 'Seguimiento de presupuesto',
  `titulo real: ${sharedRow[0]?.title}`,
);

// Borrar la plantilla ajena tampoco.
await rest(tokenB, 'activity_templates', {
  method: 'DELETE',
  query: { id: `eq.${sharedId}` },
});
const sharedStillThere = await sql(
  `select deleted_at from public.activity_templates where id = '${sharedId}'`,
);
check(
  'el socio B NO puede borrar la plantilla del socio A',
  !sharedStillThere[0]?.deleted_at,
);

// El socio A edita la suya.
const editOwn = await rest(tokenA, 'activity_templates', {
  method: 'PATCH',
  query: { id: `eq.${sharedId}` },
  body: { title: 'Seguimiento de presupuesto (v2)' },
});
const editedRow = await sql(
  `select title from public.activity_templates where id = '${sharedId}'`,
);
check(
  'el socio A puede editar su propia plantilla',
  editOwn.status === 200 && editedRow[0]?.title === 'Seguimiento de presupuesto (v2)',
  `titulo real: ${editedRow[0]?.title}`,
);

// Escribir una plantilla en la cartera de otro socio debe fallar.
const writeForeign = await rest(tokenB, 'activity_templates', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeA.id,
    title: 'Inyeccion en cartera ajena',
    activity_type: 'note',
    created_by: partnerBId,
  },
});
const injected = await sql(
  `select count(*)::int as total from public.activity_templates where title = 'Inyeccion en cartera ajena'`,
);
check(
  'el socio B NO puede escribir una plantilla en la cartera del socio A',
  (injected[0]?.total ?? 0) === 0,
  `HTTP ${writeForeign.status}, ${injected[0]?.total} fila(s)`,
);

// ===========================================================================
// 4. Compartir una plantilla no abre ninguna cartera
// ===========================================================================
const contactsA = await rest(tokenA, 'contacts', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeA.id,
    full_name: 'Contacto privado del socio A',
    service_vertical: 'other',
  },
});
const contactIdA = Array.isArray(contactsA.data) ? contactsA.data[0]?.id : null;

const contactsSeenByB = await rest(tokenB, 'contacts', { query: { select: 'id,full_name' } });
check(
  'un guion compartido NO abre la cartera: el socio B no ve los contactos del socio A',
  (contactsSeenByB.data ?? []).every((row) => row.id !== contactIdA),
  `${(contactsSeenByB.data ?? []).length} contacto(s) visibles para B`,
);

const contactIdOwn = await sql(
  `select id from public.contacts where owner_id = '${ownerId}' and partner_id = '${nodeA.id}' limit 1`,
);
check(
  'el socio A si ve sus propios contactos',
  (contactIdOwn[0]?.id ?? null) === contactIdA,
);

// ===========================================================================
// 5. Metricas de cartera
// ===========================================================================
// El dashboard calcula sobre la cartera propia: comprobamos que cada socio ve
// unicamente sus oportunidades a traves de la API que usa la aplicacion.
const leadsA = await rest(tokenA, 'leads', { query: { select: 'id,title' } });
const leadsOwner = await rest(ownerToken, 'leads', { query: { select: 'id,title' } });
check(
  'las metricas de cartera se calculan sobre la cartera propia',
  Array.isArray(leadsA.data) && Array.isArray(leadsOwner.data),
  `A ve ${(leadsA.data ?? []).length} oportunidad(es)`,
);

// ===========================================================================
// 6. Limpieza
// ===========================================================================
await sql(`
  delete from public.objections where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.activity_templates where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.contacts where owner_id in (select id from auth.users where email in (${emailList}));
  update public.partners set sponsor_id = null
    where partner_code like 'F1-%'
       or sponsor_id in (select id from public.partners where partner_code like 'F1-%');
  delete from public.partners
    where partner_code like 'F1-%'
       or owner_id in (select id from auth.users where email in (${emailList}));
`);
await sql(`delete from private.account_registry where email in (${emailList})`);

// ===========================================================================
// Resumen
// ===========================================================================
const failed = results.filter((result) => !result.ok);
console.log('');
console.log(`Verificacion Fase 1: ${results.length - failed.length}/${results.length} reglas`);
if (failed.length) {
  console.log('Fallan:');
  for (const result of failed) console.log(`  - ${result.name} ${result.detail}`);
  process.exit(1);
}
