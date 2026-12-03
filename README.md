# NEXUS NETWORK CRM

CRM SaaS multvertical para gestión comercial: servicios esenciales (energía,
seguros, seguridad) y redes de distribución / venta directa, sobre un núcleo
común preparado para multitenancy desde el origen.

Fase actual: **Fase 1 — núcleo CRM** (núcleo común primero, verticales
después).

## Requisitos

- Node.js LTS (verificado con v25.6.1)
- npm (verificado con 11.9.0)
- Un proyecto Supabase con las credenciales en `.env.local`

## Ejecutar

```bash
npm ci
npm run dev
```

Abrir http://localhost:3000.

## Verificaciones

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint .  (0 errores, 0 avisos)
npm run test        # vitest run  (43 pruebas, incluidas las críticas en vivo)
npm run build       # next build (22 rutas)
python scripts/check_migrations.py          # verificación estática del SQL
python scripts/selftest_check_migrations.py  # autocomprobación del verificador
node scripts/verify_privacy_b.mjs           # privacidad en el servidor (28 reglas)
node scripts/verify_data_layer_b.mjs        # capa de datos en el servidor (27 reglas)
```

Las verificaciones de Node deben quedar en verde antes de dar por cerrada una
entrega. El verificador de migraciones **no** sustituye a ejecutar el SQL
contra PostgreSQL: solo detecta fallos estructurales.

Las dos verificaciones en vivo (`verify_privacy_b.mjs` y `verify_data_layer_b.mjs`)
comparten el mismo proyecto, así que **no pueden ejecutarse en paralelo**: por
eso `vitest.config.mts` fija `fileParallelism: false`. Ambas son idempotentes:
montan su propio escenario y lo limpian, y se pueden repetir en cualquier
momento.

## Variables de entorno

Copia `.env.example` a `.env.local` y rellénalo:

| Variable | Uso |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave pública (anon) |
| `SUPABASE_SECRET_KEY_PROJECT_B` | Clave de servidor del proyecto B, solo en el servidor |
| `SUPABASE_SECRET_KEY` | Clave de servidor alternativa (se acepta si el servidor la valida) |
| `SUPABASE_PAT` | Token de administración, solo para scripts de verificación |
| `SUPABASE_PROJECT_REF` | Referencia del proyecto Supabase activo |
| `APP_URL` | URL pública de la aplicación |

La clave de servidor se **resuelve en tiempo de ejecución**:
`src/lib/supabase/server-key.ts` prueba las candidatas y usa la primera que el
proyecto configurado acepta. Así, un entorno con claves de dos proyectos
distintos no rompe las llamadas privilegiadas en silencio. Ninguna clave se
imprime en logs ni se expone al cliente.

## Estructura

```
src/app/                  Rutas (App Router)
src/components/           Componentes reutilizables
src/lib/domain/           Reglas de negocio puras y sus pruebas
src/lib/network/          Contexto de red y repositorio de datos (única vía de acceso)
src/lib/supabase/         Cliente, servidor y tipos de la base de datos
supabase/migrations/      Historial versionado del esquema
scripts/                  Verificadores estáticos y verificaciones en vivo
legacy/                   Material retirado, excluido de typecheck y lint
docs/                     Documentación técnica
```

## Arquitectura de datos

Modelo canónico: **red de socios con carteras privadas** (proyecto Supabase B,
`ilnmpnmynuffbakviaia`). Ver `docs/DECISION-modelo-de-red.md`.

Tres ejes, deliberadamente separados:

1. **Red** — `partners` es el árbol de socios. `sponsor_id` forma la
   jerarquía y un trigger recursivo impide ciclos. `team_id` los agrupa por
   equipos. `owner_id` es el titular de la red.
2. **Cartera** — `partner_id` identifica a qué socio pertenece un lead, un
   contacto, una actividad o un evento. Es la columna que aísla los datos
   privados, y la que ninguna relación de patrocinio puede eludir.
3. **Persona** — `contacts` es la persona o empresa registrada. `leads` es la
   entidad comercial sobre esa persona: no duplica el contacto, y la
   conversión a cliente reutiliza la fila existente.

Las etapas del pipeline son configurables por vertical (`pipeline_stages`) en
lugar de una lista fija en el código. Cada cambio de etapa queda registrado en
`lead_stage_history`, que es append-only.

## Privacidad de carteras

Es una condición de aceptación del producto, no una funcionalidad opcional:

- El acceso a los datos privados depende **solo** de que el nodo de socio del
  usuario sea el dueño de la cartera
  (`private.owned_partner_ids(auth.uid())`), implementado en políticas RLS de
  PostgreSQL. El frontend no filtra nada.
- La relación de patrocinio **nunca** concede acceso a los leads de terceros:
  un socio ancestro ve la estructura de su subárbol, no sus carteras.
- Ni siquiera el titular de la red lee los leads de sus socios: solo ve
  estructura y métricas agregadas.
- k = 5 se impone en la base de datos, con `CHECK` sobre `network_metrics`: un
  grupo con menos de 5 socios no se publica, y un recuento de 1 a 4 tampoco. Si
  el grupo está suprimido, no se publica ningún agregado.
- Cada supresión deja rastro en `suppression_records`; sin ese registro, una
  omisión no es auditable.
- El alta de cuentas exige lista blanca (`private.account_registry`).
- Ninguna vista ni función RPC expone datos personales por relaciones
  anidadas. Las funciones `SECURITY DEFINER` llevan `search_path = ''` y sus
  privilegios públicos están revocados.

Verificación en vivo: `node scripts/verify_privacy_b.mjs` (28 comprobaciones
con usuarios y sesiones reales) y `node scripts/verify_data_layer_b.mjs` (27
comprobaciones de las mismas consultas que usa la aplicación). Ambas entran
también en `npm test`.

## Capa de datos

Hay **un único punto de acceso a los datos**: `src/lib/network/repository.ts`.
Ninguna página consulta tablas de Supabase directamente. El repositorio:

- resuelve el contexto de red (`src/lib/network/context.ts`): nodo de socio
  propio, `networkOwnerId`, rol `owner` o `partner`;
- escribe siempre en la cartera propia (`partner_id`), nunca en la de otro;
- devuelve estructura y agregados, nunca carteras ajenas.

El frontend resuelve contexto, no permisos: la privacidad se sostiene en las
políticas RLS del servidor.

## Estado real

Ver `docs/` y `docs/DECISION-modelo-de-red.md` para el detalle de hallazgos,
decisiones y riesgos.

El esquema del modelo de red **está aplicado y verificado en el servidor**:
9 migraciones versionadas en `supabase/migrations/`, aplicadas en el proyecto B
y comprobadas contra PostgreSQL. El historial del proyecto
(`supabase_migrations.schema_migrations`) se mantiene sincronizado con los
ficheros del repositorio mediante `node scripts/sync_migration_history.mjs`.

La capa de datos de la aplicación **ya está migrada al modelo de red**: las
pantallas de contactos, leads, tablero, dashboard, actividad, calendario, NBA,
socios y onboarding leen y escriben a través del repositorio, y
`NEXT_PUBLIC_*` apunta al proyecto B.

Pendiente conocido: la gestión de roles de administrador y el empaquetado de
la aplicación (Fase 5) siguen fuera de alcance.

Aviso operativo: los proyectos Supabase gratuitos se pausan tras 7 días sin
uso, y un proyecto pausado deja de resolver DNS. Se reanuda con
`node scripts/restore_project_b.mjs`.

## Licencia

Proyecto privado. Todos los derechos reservados.
