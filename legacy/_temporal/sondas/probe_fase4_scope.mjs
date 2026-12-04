// Sonda de la Fase 4: comprueba la logica de alcance de administracion en SQL
// antes de construir la capa de aplicacion encima.
//
// Monta una red de prueba:
//   RAIZ (titular)
//     ADM  (administrador de grupo)
//       P1
//         P11
//       P2
//         ADM2 (administrador anidado)
//           P21
//     PLANO (socio sin cargo)
//
// Y comprueba que:
//   - el titular alcanza toda la red;
//   - ADM alcanza su subarbol, menos el subarbol de ADM2;
//   - ADM2 alcanza solo el suyo;
//   - PLANO no alcanza a nadie;
//   - ADM no puede tocar a P11 (depende de ADM2) ni a PLANO.
import fs from 'node:fs';
import path from 'node:path';

const env = {};
for (const raw of fs.readFileSync(path.join(process.cwd(), '.env.local'), 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  const eq = line.indexOf('=');
  if (eq === -1) continue;
  const key = line.slice(0, eq).trim();
  let v = line.slice(eq + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  env[key] = v;
}
const PAT = process.env.SUPABASE_PAT || env.SUPABASE_PAT;
const SECRET = process.env.SUPABASE_SECRET_KEY_PROJECT_B || env.SUPABASE_SECRET_KEY_PROJECT_B;
const PUBLISHABLE = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const REF = 'ilnmpnmynuffbakviaia';
const URL_B = `https://${REF}.supabase.co`;
const PASSWORD = 'NexusTest!2026';

async function ensureUser(email, displayName) {
  const existing = (await sql(`select id from auth.users where email = '${email}' limit 1`))[0];
  if (existing?.id) {
    await fetch(`${URL_B}/auth/v1/admin/users/${existing.id}`, {
      method: 'PUT',
      headers: {
        apikey: SECRET,
        Authorization: `Bearer ${SECRET}`,
        'Content-Type': 'application/json',
        'User-Agent': 'node',
      },
      body: JSON.stringify({ password: PASSWORD, email_confirm: true }),
    });
    return existing.id;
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
    throw new Error(`No se ha podido crear ${email}: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return data.id;
}

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${REF}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PAT}`, 'Content-Type': 'application/json', 'User-Agent': 'node' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 600)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const OWNER = 'v4-probe-owner@nexus-test.local';

await sql(`
  update public.partners set sponsor_id = null
   where partner_code like 'V4P-%'
      or sponsor_id in (select id from public.partners where partner_code like 'V4P-%');
  delete from public.partners where partner_code like 'V4P-%';
  delete from private.account_registry where email like 'v4-probe-%';
  delete from auth.users where email like 'v4-probe-%';
`);

const ownerId = (
  await sql(`select id from auth.users where email = '${OWNER}' limit 1`)
)[0]?.id;

await sql(`
  insert into private.account_registry (email, role, display_name)
  values ('${OWNER}', 'owner', 'Titular sonda')
  on conflict (email) do nothing;
`);

const owner = await ensureUser(OWNER, 'Titular sonda');

const nodes = await sql(`
  insert into public.partners (owner_id, auth_user_id, display_name, partner_code, sponsor_id, status, is_group_admin)
  values
    ('${owner}', '${owner}', 'Raiz', 'V4P-RAIZ', null, 'active', false),
    ('${owner}', null, 'Administrador', 'V4P-ADM', null, 'active', true),
    ('${owner}', null, 'Plano', 'V4P-PLANO', null, 'active', false),
    ('${owner}', null, 'P1', 'V4P-P1', null, 'active', false),
    ('${owner}', null, 'P11', 'V4P-P11', null, 'active', false),
    ('${owner}', null, 'P2', 'V4P-P2', null, 'active', false),
    ('${owner}', null, 'ADM2', 'V4P-ADM2', null, 'active', true),
    ('${owner}', null, 'P21', 'V4P-P21', null, 'active', false)
  returning id, partner_code;
`);

const byCode = new Map(nodes.map((row) => [row.partner_code, row.id]));
const rootId = byCode.get('V4P-RAIZ');

await sql(`
  update public.partners set sponsor_id = '${rootId}' where partner_code in ('V4P-ADM', 'V4P-PLANO');
  update public.partners set sponsor_id = '${byCode.get('V4P-ADM')}' where partner_code in ('V4P-P1', 'V4P-P2');
  update public.partners set sponsor_id = '${byCode.get('V4P-P1')}' where partner_code = 'V4P-P11';
  update public.partners set sponsor_id = '${byCode.get('V4P-P2')}' where partner_code = 'V4P-ADM2';
  update public.partners set sponsor_id = '${byCode.get('V4P-ADM2')}' where partner_code = 'V4P-P21';
`);

// Un login por nodo, para poder consultar las funciones con cada viewer.
const logins = [
  ['v4-probe-adm@nexus-test.local', 'Administrador', byCode.get('V4P-ADM')],
  ['v4-probe-adm2@nexus-test.local', 'Administrador anidado', byCode.get('V4P-ADM2')],
  ['v4-probe-plano@nexus-test.local', 'Socio sin cargo', byCode.get('V4P-PLANO')],
];

for (const [email, name, partnerId] of logins) {
  await sql(`
    insert into private.account_registry (email, role, display_name)
    values ('${email}', 'partner', '${name}')
    on conflict (email) do nothing;
  `);
  const userId = await ensureUser(email, name);
  await sql(
    `update public.partners set auth_user_id = '${userId}' where id = '${partnerId}';`,
  );
}

async function scopeOf(email) {
  const user = (await sql(`select id from auth.users where email = '${email}' limit 1`))[0];
  if (!user) return { email, error: 'sin usuario' };
  const scope = await sql(
    `select p.partner_code from private.admin_scope_partner_ids('${user.id}') s
       join public.partners p on p.id = s.partner_id order by p.partner_code`,
  );
  const managed = await sql(
    `select p.partner_code from private.managed_partner_ids('${user.id}') m
       join public.partners p on p.id = m.partner_id order by p.partner_code`,
  );
  return {
    email,
    alcance: scope.map((r) => r.partner_code),
    gestiona: managed.map((r) => r.partner_code),
  };
}

console.log('\n--- Alcance por viewer');
console.log(JSON.stringify(await scopeOf(OWNER), null, 1));
console.log(JSON.stringify(await scopeOf('v4-probe-adm@nexus-test.local'), null, 1));
console.log(JSON.stringify(await scopeOf('v4-probe-adm2@nexus-test.local'), null, 1));
console.log(JSON.stringify(await scopeOf('v4-probe-plano@nexus-test.local'), null, 1));

console.log('\n--- Politicas y objetos');
console.log(
  JSON.stringify(
    await sql(`
      select policyname, cmd from pg_policies
       where schemaname = 'public' and tablename in ('partners', 'audit_logs')
       order by tablename, policyname`),
    null,
    1,
  ),
);
console.log(
  JSON.stringify(
    await sql(`
      select column_name, data_type, is_nullable, column_default
       from information_schema.columns
       where table_schema = 'public' and table_name = 'partners' and column_name = 'is_group_admin'`),
    null,
    1,
  ),
);
