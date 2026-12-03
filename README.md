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
npm run test        # vitest run  (39 pruebas, incluidas las críticas en vivo)
npm run build       # next build (24 rutas)
python scripts/check_migrations.py          # verificación estática del SQL
python scripts/selftest_check_migrations.py  # autocomprobación del verificador
node scripts/verify_privacy_b.mjs           # privacidad en el servidor (28 reglas)
```

Las verificaciones de Node deben quedar en verde antes de dar por cerrada una
entrega. El verificador de migraciones **no** sustituye a ejecutar el SQL
contra PostgreSQL: solo detecta fallos estructurales.

## Variables de entorno

Copia `.env.example` a `.env.local` y rellénalo:

| Variable | Uso |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave pública (anon) |
| `SUPABASE_SECRET_KEY` | Clave de servidor, solo en el servidor |
| `APP_URL` | URL pública de la aplicación |

## Estructura

```
src/app/                  Rutas (App Router)
src/components/           Componentes reutilizables
src/lib/domain/           Reglas de negocio puras y sus pruebas
src/lib/supabase/         Cliente, servidor y tipos de la base de datos
src/lib/workspace-context.ts  Contexto de tenant y rol del usuario
supabase/migrations/      Historial versionado del esquema
scripts/                  Verificadores estáticos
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
con usuarios y sesiones reales). También entra en `npm test`.

## Estado real

Ver `docs/` y `docs/DECISION-modelo-de-red.md` para el detalle de hallazgos,
decisiones y riesgos.

El esquema del modelo de red **sí está aplicado y verificado en el servidor**:
6 migraciones versionadas en `supabase/migrations/`, aplicadas en el proyecto B
y comprobadas contra PostgreSQL. El historial del proyecto
(`supabase_migrations.schema_migrations`) se mantiene sincronizado con los
ficheros del repositorio mediante `node scripts/sync_migration_history.mjs`.

Pendiente conocido: la capa de datos de la aplicación sigue usando el modelo
de workspaces heredado y apunta al proyecto A. Su migración al modelo de red
es el siguiente incremento; hasta entonces, `NEXT_PUBLIC_*` en `.env.local`
siguen apuntando a A para no romper la aplicación.

Aviso operativo: los proyectos Supabase gratuitos se pausan tras 7 días sin
uso, y un proyecto pausado deja de resolver DNS. Se reanuda con
`node scripts/restore_project_b.mjs`.

## Licencia

Proyecto privado. Todos los derechos reservados.
