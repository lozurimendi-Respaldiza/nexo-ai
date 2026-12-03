// ===========================================================================
// NEXUS NETWORK CRM · Verificacion en vivo de la privacidad (proyecto B)
//
// Monta un escenario real de tres niveles con usuarios de autenticacion
// reales y comprueba, contra el servidor, las reglas del modelo:
//
//   titular de la red  ->  socio A  ->  socio B
//
//   1. El socio A ve sus propios leads y NO los de su hijo (socio B).
//   2. El socio A ve la estructura del socio B (dato organizativo) pero no
//      sus leads.
//   3. El titular de la red ve su propia cartera y NO la de los socios,
//      aunque sea el maximo de la red.
//   4. Un lead no se puede mover a otra cartera ni escribir desde otro socio.
//   5. k = 5 se impone en la base de datos: no se puede publicar un grupo
//      pequeño ni un recuento de 1 a 4.
//   6. El arbol de socios no admite ciclos.
//   7. El historico de etapas es inmutable.
//   8. El alta de cuentas exige lista blanca.
//
// Uso: node scripts/verify_privacy_b.mjs
// ===========================================================================

import fs from 'node:fs';
import path from 'node:path';

const REF = 'ilnmpnmynuffbakviaia';
const PASSWORD = 'NexusTest!2026';
// Cuentas propias de esta verificacion. No se comparten con la verificacion
// de la capa de datos: cada escenario necesita sus nodos de socio y sus
// carteras, y compartir los correos haria que una verificacion borrase el
// escenario de la otra.
const OWNER_EMAIL = 'priv-owner@nexus-test.local';
const PARTNER_A_EMAIL = 'priv-socio-a@nexus-test.local';
const PARTNER_B_EMAIL = 'priv-socio-b@nexus-test.local';
const TEST_EMAILS = [OWNER_EMAIL, PARTNER_A_EMAIL, PARTNER_B_EMAIL];

// --- credenciales (se leen del entorno local; nunca se imprimen) -----------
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

// --- utilidades ------------------------------------------------------------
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

/**
 * Devuelve el id de una cuenta de prueba, creandola si no existe.
 *
 * Supabase no borra fisicamente las cuentas de `auth.users` (la API de
 * administracion las marca como eliminadas), asi que volver a darlas de alta
 * falla con `email_exists`. Por eso aqui NO se borra nada: si la cuenta ya
 * existe se reutiliza y se le restablece la contraseña y la confirmacion de
 * correo. Asi la verificacion es idempotente y se puede repetir.
 */
async function ensureUser(email) {
  const existing = await sql(
    `select id from auth.users where email = '${email}' and deleted_at is null limit 1`,
  );
  if (existing?.[0]?.id) {
    // La API de administracion de Supabase actualiza la cuenta con PUT
    // (PATCH devuelve 405 en este endpoint).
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
    if (!patch.ok) {
      throw new Error(`actualizacion de ${mask(email)}: ${patch.status}`);
    }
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

async function adminDeleteUser(id) {
  await fetch(`${URL_B}/auth/v1/admin/users/${id}`, {
    method: 'DELETE',
    headers: { apikey: SECRET, Authorization: `Bearer ${SECRET}`, 'User-Agent': 'node' },
  });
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
  if (!res.ok) throw new Error(`login de ${mask(email)}: ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  return body.access_token;
}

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
  delete from public.activities where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.calendar_events where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.nba_recommendation_events where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.tasks where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.leads where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.contacts where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.network_metrics where owner_id in (select id from auth.users where email in (${emailList}));
  delete from public.suppression_records where owner_id in (select id from auth.users where email in (${emailList}));
  -- Los nodos de prueba se desvinculan antes de borrarse: el patrocinio es
  -- una FK autorreferente y el orden de borrado importa.
  update public.partners set sponsor_id = null
    where partner_code like 'TEST-%'
       or sponsor_id in (select id from public.partners where partner_code like 'TEST-%');
  delete from public.partners
    where partner_code like 'TEST-%'
       or owner_id in (select id from auth.users where email in (${emailList}));
`);
await sql(`delete from private.account_registry where email in (${emailList})`);

// ===========================================================================
// 1. Usuarios reales
// ===========================================================================
// El guard de alta exige lista blanca: primero se autoriza, luego se crea.
await sql(`
  insert into private.account_registry (email, role, display_name) values
    ('${OWNER_EMAIL}', 'owner', 'Titular de prueba'),
    ('${PARTNER_A_EMAIL}', 'partner', 'Socio A'),
    ('${PARTNER_B_EMAIL}', 'partner', 'Socio B')
  on conflict (email) do nothing;
`);

const ownerId = await ensureUser(OWNER_EMAIL);
const partnerAId = await ensureUser(PARTNER_A_EMAIL);
const partnerBId = await ensureUser(PARTNER_B_EMAIL);

// El nodo raiz lo crea la siembra para el titular ya registrado; nos aseguramos
// de que existe para el usuario de prueba.
await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, status)
  values ('${ownerId}', '${ownerId}', 'Titular de prueba', 'TEST-ROOT', 'active')
  on conflict (owner_id, partner_code) do nothing;
`);

const nodes = await sql(
  `select id, partner_code, sponsor_id from public.partners where owner_id = '${ownerId}' and partner_code like 'TEST-%'`,
);
const rootNode = nodes.find((n) => n.partner_code === 'TEST-ROOT');
if (!rootNode) throw new Error('no se encontro el nodo raiz de prueba');

await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, sponsor_id, status)
  values ('${ownerId}', '${partnerAId}', 'Socio A', 'TEST-A', '${rootNode.id}', 'active'),
         ('${ownerId}', '${partnerBId}', 'Socio B', 'TEST-B', '${rootNode.id}', 'active')
  on conflict (owner_id, partner_code) do nothing;
`);
const nodes2 = await sql(
  `select id, partner_code from public.partners where owner_id = '${ownerId}' and partner_code like 'TEST-%'`,
);
const nodeA = nodes2.find((n) => n.partner_code === 'TEST-A');
const nodeB = nodes2.find((n) => n.partner_code === 'TEST-B');

// El socio B cuelga del socio A: la red tiene dos niveles por debajo del titular.
await sql(`update public.partners set sponsor_id = '${nodeA.id}' where id = '${nodeB.id}'`);

// Etapas: las crea la siembra para el titular ya registrado; si el usuario de
// prueba es nuevo, se crean aqui para su red.
const stageRows = await sql(
  `select id, service_vertical, position from public.pipeline_stages where owner_id = '${ownerId}' and service_vertical = 'other' order by position`,
);
if (stageRows.length === 0) {
  await sql(`
    insert into public.pipeline_stages (owner_id, service_vertical, name, position, is_won, is_lost)
    values ('${ownerId}', 'other', 'Nuevo', 0, false, false),
           ('${ownerId}', 'other', 'En seguimiento', 1, false, false),
           ('${ownerId}', 'other', 'Propuesta enviada', 2, false, false),
           ('${ownerId}', 'other', 'Cerrado ganado', 3, true, false),
           ('${ownerId}', 'other', 'Perdido', 4, false, true);
  `);
}
const stages = await sql(
  `select id, position from public.pipeline_stages where owner_id = '${ownerId}' and service_vertical = 'other' order by position`,
);
const stage0 = stages[0].id;
const stage1 = stages[1].id;

// ===========================================================================
// 2. Sesiones reales
// ===========================================================================
const ownerToken = await signIn(OWNER_EMAIL);
const tokenA = await signIn(PARTNER_A_EMAIL);
const tokenB = await signIn(PARTNER_B_EMAIL);
check('sesiones reales abiertas (titular, socio A, socio B)', true);

// ===========================================================================
// 3. Cada socio escribe en SU cartera
// ===========================================================================
const insertA = await rest(tokenA, 'leads', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeA.id,
    stage_id: stage0,
    title: 'Lead de prueba del socio A',
    service_vertical: 'other',
  },
});
check('el socio A puede crear un lead en su cartera', insertA.status === 201, `HTTP ${insertA.status}`);

const insertB = await rest(tokenB, 'leads', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeB.id,
    stage_id: stage0,
    title: 'Lead de prueba del socio B',
    service_vertical: 'other',
  },
});
check('el socio B puede crear un lead en su cartera', insertB.status === 201, `HTTP ${insertB.status}`);

// El titular crea un lead en su propia cartera (nodo raiz).
const insertOwner = await rest(ownerToken, 'leads', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    stage_id: stage0,
    partner_id: rootNode.id,
    title: 'Lead de prueba del titular',
    service_vertical: 'other',
  },
});
check('el titular puede crear un lead en su cartera', insertOwner.status === 201, `HTTP ${insertOwner.status}`);

// ===========================================================================
// 4. Aislamiento de carteras
// ===========================================================================
const leadsA = await rest(tokenA, 'leads', { query: { select: 'id,title' } });
const leadsB = await rest(tokenB, 'leads', { query: { select: 'id,title' } });
const leadsOwner = await rest(ownerToken, 'leads', { query: { select: 'id,title' } });

const titleOf = (rows) => (Array.isArray(rows.data) ? rows.data.map((r) => r.title) : []);
check(
  'el socio A ve 1 lead: el suyo',
  titleOf(leadsA).length === 1 && titleOf(leadsA)[0] === 'Lead de prueba del socio A',
  `ve ${titleOf(leadsA).length}`,
);
check(
  'el socio A NO ve el lead del socio B',
  !titleOf(leadsA).includes('Lead de prueba del socio B'),
  `ve ${JSON.stringify(titleOf(leadsA))}`,
);
check(
  'el socio B ve 1 lead: el suyo',
  titleOf(leadsB).length === 1 && titleOf(leadsB)[0] === 'Lead de prueba del socio B',
  `ve ${titleOf(leadsB).length}`,
);
check(
  'el titular NO ve los leads de sus socios (ni de su hijo directo)',
  !titleOf(leadsOwner).includes('Lead de prueba del socio A') &&
    !titleOf(leadsOwner).includes('Lead de prueba del socio B'),
  `ve ${JSON.stringify(titleOf(leadsOwner))}`,
);
check(
  'el titular ve solo su propia cartera',
  titleOf(leadsOwner).length === 1 && titleOf(leadsOwner)[0] === 'Lead de prueba del titular',
  `ve ${titleOf(leadsOwner).length}`,
);

// ===========================================================================
// 5. Dato organizativo si, cartera no
// ===========================================================================
const partnersA = await rest(tokenA, 'partners', { query: { select: 'id,partner_code,display_name' } });
const codesA = Array.isArray(partnersA.data) ? partnersA.data.map((p) => p.partner_code) : [];
check(
  'el socio A ve la estructura de su subarbol (socio B)',
  codesA.includes('TEST-A') && codesA.includes('TEST-B'),
  `ve ${JSON.stringify(codesA)}`,
);
const contactsA = await rest(tokenA, 'contacts', { query: { select: 'id' } });
check(
  'el socio A no ve contactos de otras carteras',
  Array.isArray(contactsA.data) && contactsA.data.length === 0,
  `ve ${Array.isArray(contactsA.data) ? contactsA.data.length : 'error'}`,
);

// ===========================================================================
// 6. No se puede escribir en la cartera de otro
// ===========================================================================
const crossInsert = await rest(tokenA, 'leads', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeB.id,
    stage_id: stage0,
    title: 'Intrusion en cartera ajena',
    service_vertical: 'other',
  },
});
check(
  'el socio A NO puede insertar un lead en la cartera del socio B',
  crossInsert.status === 403 || crossInsert.status === 401,
  `HTTP ${crossInsert.status}`,
);

const leadsBIds = Array.isArray(leadsB.data) ? leadsB.data.map((r) => r.id) : [];
const crossUpdate = await rest(tokenA, 'leads', {
  method: 'PATCH',
  prefer: 'return=representation',
  body: { title: 'Titular manipulado' },
  query: { id: `eq.${leadsBIds[0]}` },
});
check(
  'el socio A NO puede modificar un lead del socio B',
  crossUpdate.status === 403 || crossUpdate.status === 404 || (Array.isArray(crossUpdate.data) && crossUpdate.data.length === 0),
  `HTTP ${crossUpdate.status}`,
);

const crossActivity = await rest(tokenA, 'activities', {
  method: 'POST',
  body: {
    owner_id: ownerId,
    partner_id: nodeA.id,
    lead_id: leadsBIds[0],
    activity_type: 'call',
    subject: 'Llamada cruzada',
  },
});
check(
  'una actividad no puede colgar de un lead de otra cartera',
  crossActivity.status >= 400,
  `HTTP ${crossActivity.status}`,
);

// ===========================================================================
// 7. k = 5 en la base de datos
// ===========================================================================
async function expectRejected(name, query) {
  try {
    await sql(query);
    check(name, false, 'la base de datos lo acepto');
  } catch (error) {
    check(name, true, String(error.message).slice(0, 120));
  }
}
async function expectAccepted(name, query) {
  try {
    await sql(query);
    check(name, true);
  } catch (error) {
    check(name, false, String(error.message).slice(0, 160));
  }
}

const period = `'2026-12-01', '2026-12-31'`;
await expectRejected(
  'k=5: no se puede publicar un grupo con menos de 5 socios (cohort_size = 3)',
  `insert into public.network_metrics (owner_id, group_partner_id, period_start, period_end, source, cohort_size, aggregate_leads)
   values ('${ownerId}', '${nodeB.id}', ${period}, 'manual', 3, 10)`,
);
await expectRejected(
  'k=5: no se puede publicar un recuento de 1 a 4 leads (aggregate_leads = 3)',
  `insert into public.network_metrics (owner_id, group_partner_id, period_start, period_end, source, cohort_size, aggregate_leads)
   values ('${ownerId}', '${rootNode.id}', ${period}, 'manual', 5, 3)`,
);
await expectRejected(
  'k=5: con el grupo suprimido tampoco se publican los agregados',
  `insert into public.network_metrics (owner_id, group_partner_id, period_start, period_end, source, cohort_size, aggregate_leads)
   values ('${ownerId}', '${rootNode.id}', ${period}, 'manual', null, 10)`,
);
await expectAccepted(
  'k=5: un grupo de 5 socios con 10 leads si se puede publicar',
  `insert into public.network_metrics (owner_id, group_partner_id, period_start, period_end, source, cohort_size, aggregate_leads)
   values ('${ownerId}', '${rootNode.id}', ${period}, 'manual', 5, 10)`,
);
await expectRejected(
  'k=5: no se puede publicar volumen si el recuento de leads no esta publicado',
  `insert into public.network_metrics (owner_id, group_partner_id, period_start, period_end, source, cohort_size, aggregate_leads, aggregate_volume)
   values ('${ownerId}', '${nodeA.id}', ${period}, 'voluntary', 5, null, 1000)`,
);
await expectAccepted(
  'k=5: un volumen con cohorte y leads publicados si se admite',
  `insert into public.network_metrics (owner_id, group_partner_id, period_start, period_end, source, cohort_size, aggregate_leads, aggregate_volume)
   values ('${ownerId}', '${nodeA.id}', ${period}, 'voluntary', 5, 10, 1000)`,
);

// ===========================================================================
// 8. El arbol no admite ciclos
// ===========================================================================
await expectRejected(
  'el arbol de socios no admite ciclos (el hijo pasa a ser patrocinador del padre)',
  `update public.partners set sponsor_id = '${nodeB.id}' where id = '${nodeA.id}'`,
);
const cycleCheck = await sql(
  `select sponsor_id from public.partners where id = '${nodeA.id}'`,
);
check(
  'tras el intento de ciclo, el patrocinio original se mantiene',
  cycleCheck[0] && cycleCheck[0].sponsor_id === rootNode.id,
  `sponsor_id=${cycleCheck[0]?.sponsor_id}`,
);

// ===========================================================================
// 9. El historico de etapas es inmutable
// ===========================================================================
// ===========================================================================
// 9. El cambio de etapa deja rastro en el historico
// ===========================================================================
const leadAId = Array.isArray(leadsA.data) ? leadsA.data[0]?.id : null;
if (leadAId) {
  const move = await rest(tokenA, 'leads', {
    method: 'PATCH',
    body: { stage_id: stage1 },
    query: { id: `eq.${leadAId}` },
  });
  check(
    'el socio A puede mover su lead a otra etapa',
    move.status === 200 || move.status === 204,
    `HTTP ${move.status}`,
  );
  const historyA = await rest(tokenA, 'lead_stage_history', { query: { select: 'to_stage_id' } });
  const historyRows = Array.isArray(historyA.data) ? historyA.data : [];
  check(
    'el cambio de etapa queda registrado en el historico del socio',
    historyRows.length >= 2,
    `${historyRows.length} entradas`,
  );
  const historyB = await rest(tokenB, 'lead_stage_history', { query: { select: 'lead_id,to_stage_id' } });
  const historyBRows = Array.isArray(historyB.data) ? historyB.data : [];
  const ownLeadIdsB = new Set(leadsBIds);
  const foreignHistory = historyBRows.filter((row) => !ownLeadIdsB.has(row.lead_id));
  check(
    'el socio B no ve el historico de los leads de otro socio',
    foreignHistory.length === 0,
    `${historyBRows.length} entradas propias, ${foreignHistory.length} ajenas`,
  );
} else {
  check('el socio A puede mover su lead a otra etapa', false, 'no habia lead del socio A');
}

const history = await sql(
  `select id from public.lead_stage_history where owner_id = '${ownerId}' limit 1`,
);
if (history.length > 0) {
  await expectRejected(
    'el historico de etapas no se puede modificar',
    `update public.lead_stage_history set note = 'manipulado' where id = '${history[0].id}'`,
  );
  await expectRejected(
    'el historico de etapas no se puede borrar',
    `delete from public.lead_stage_history where id = '${history[0].id}'`,
  );
} else {
  check('el historico de etapas no se puede modificar', false, 'no habia filas de historico');
}

// ===========================================================================
// 10. El alta de cuentas exige lista blanca
// ===========================================================================
// El correo es unico en cada ejecucion: si se reutilizara, el rechazo podria
// deberse a que la cuenta ya existia y no a la lista blanca.
const intruderEmail = `intruso-${Date.now()}@nexus-test.local`;
let intruderRejected = false;
let intruderDetail = '';
try {
  const res = await fetch(`${URL_B}/auth/v1/admin/users`, {
    method: 'POST',
    headers: {
      apikey: SECRET,
      Authorization: `Bearer ${SECRET}`,
      'Content-Type': 'application/json',
      'User-Agent': 'node',
    },
    body: JSON.stringify({ email: intruderEmail, password: PASSWORD, email_confirm: true }),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body?.id) {
    // Si el alta llegara a pasar, el usuario se elimina para no dejar una
    // cuenta sin autorizar viva en el proyecto.
    await adminDeleteUser(body.id);
    await sql(`delete from auth.users where id = '${body.id}'`);
    intruderRejected = false;
    intruderDetail = 'se permitio el alta';
  } else {
    intruderRejected = true;
    intruderDetail = `HTTP ${res.status}`;
  }
} catch (error) {
  intruderRejected = true;
  intruderDetail = String(error.message).slice(0, 120);
}
check('el alta de una cuenta no autorizada se rechaza', intruderRejected, intruderDetail);

// ===========================================================================
// Resumen
// ===========================================================================
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} comprobaciones superadas`);
if (failed.length) {
  console.log('\nFALLOS:');
  for (const f of failed) console.log(`  - ${f.name} (${f.detail})`);
}
console.log(`\nEscenario montado: ${mask(OWNER_EMAIL)}, ${mask(PARTNER_A_EMAIL)}, ${mask(PARTNER_B_EMAIL)}`);
process.exit(failed.length ? 1 : 0);
