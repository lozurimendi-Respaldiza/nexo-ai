# NEXUS NETWORK CRM

CRM SaaS multvertical para gestión comercial: servicios esenciales (energía,
seguros, seguridad) y redes de distribución / venta directa, sobre un núcleo
común preparado para multitenancy desde el origen.

Fase actual: **Fase 2 — verticales**. El núcleo CRM (Fase 1) está cerrado y
verificado en el servidor; sobre él se ha añadido la capa de dominio de los
sectores y el catálogo de ofertas por vertical.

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
npm run test        # vitest run  (106 pruebas, incluidas las críticas en vivo)
npm run build       # next build (25 rutas)
python scripts/check_migrations.py          # verificación estática del SQL
python scripts/selftest_check_migrations.py  # autocomprobación del verificador
node scripts/verify_privacy_b.mjs           # privacidad en el servidor (28 reglas)
node scripts/verify_data_layer_b.mjs        # capa de datos en el servidor (27 reglas)
node scripts/verify_fase1_b.mjs             # cierre de la Fase 1 en el servidor (22 reglas)
node scripts/verify_fase2_b.mjs             # verticales y catálogo en el servidor (22 reglas)
node scripts/verify_fase3_b.mjs             # métricas por vertical en el servidor (26 reglas)
```

Las verificaciones de Node deben quedar en verde antes de dar por cerrada una
entrega. El verificador de migraciones **no** sustituye a ejecutar el SQL
contra PostgreSQL: solo detecta fallos estructurales.

Las verificaciones en vivo (`verify_privacy_b.mjs`, `verify_data_layer_b.mjs`,
`verify_fase1_b.mjs`, `verify_fase2_b.mjs` y `verify_fase3_b.mjs`) comparten el
mismo proyecto, así que **no pueden ejecutarse en paralelo**: por eso
`vitest.config.mts` fija `fileParallelism: false`. Cada una usa sus propias
cuentas y sus propios nodos de socio, de modo que una no borra el escenario de
otra. Todas son idempotentes: montan su propio escenario y lo limpian, y se
pueden repetir en cualquier momento.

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
- Las objeciones siguen la misma regla que el resto de carteras: solo se leen
  en la cartera propia, ni el titular de la red ve las de un socio.
- Las plantillas compartidas se leen en toda la red porque son texto, no
  datos de cliente: no abren ninguna cartera y solo su autor las edita o las
  borra.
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

## Fase 1 cerrada: objeciones, plantillas y métricas

El núcleo CRM está completo. Sobre el modelo de red ya verificado se han
añadido tres piezas:

- **Objeciones comerciales** (`public.objections`): el motivo por el que una
  operación no avanza. Vive en la cartera del socio que la registra, con
  categoría (7 valores), gravedad (3 valores) y estado
  (`open` / `resolved` / `dismissed`). La base de datos exige que una
  objeción resuelta tenga fecha de resolución. Pantalla: `/objections`.
- **Plantillas de actividad** (`public.activity_templates`): el guion
  reutilizable. Compartir una plantilla comparte **el texto** con la red,
  nunca una cartera: las privadas no se ven fuera de su nodo y las ajenas no se
  pueden editar ni borrar. Pantalla: `/templates`.
- **Dashboard con métricas reales**: previsión ponderada, valor de cartera,
  conversión sobre oportunidades cerradas, tareas pendientes y vencidas,
  reparto por etapa y actividad de 30 días. Los cálculos viven en
  `src/lib/domain/forecast.ts`, funciones puras con 13 pruebas propias. Las
  reglas del modelo son explícitas: sin puntuación no hay previsión, sin
  importe no hay valor, y la conversión se mide solo sobre las cerradas.

El registro de actividad (`/activity/new`) y la ficha de contacto permiten
arrancar desde una plantilla: el guion se copia al formulario y el contacto,
la oportunidad y la fecha los elige quien registra.

## Fase 2: verticales, atributos sectoriales y catálogo de ofertas

Cada vertical (energía, seguros, seguridad) necesita datos propios —el CUPS y
la potencia en una oferta de luz, la cobertura en un seguro— sin que añadir una
vertical obligue a tocar el esquema. La Fase 2 resuelve eso en dos piezas
separadas, con vocabularios separados a propósito.

### Atributos sectoriales: `sector_data` (`jsonb`)

Leads y contactos llevan una columna `sector_data` con los atributos propios de
su vertical. Añadir un vertical, o cambiar sus campos, **no requiere
migración**: es un objeto JSON validado por el dominio.

- El **vocabulario vive en el dominio** (`src/lib/domain/sectors.ts`), no en la
  base de datos: define las claves válidas y las obligatorias de cada vertical.
  La base de datos solo exige que sea un objeto JSON.
- Los valores son **planos** (texto, número, booleano). Se rechazan objetos y
  listas anidadas: `sector_data` puede acabar conteniendo datos personales y
  no debe poder esconder un payload.
- Los atributos son **de cartera**: respetan el aislamiento por `partner_id`.
  Un socio no lee los de otro, ni el titular de la red.
- La obligatoriedad es **opt-in** (`requireSectorFields`, por defecto `false`):
  los formularios actuales aún no capturan atributos y no deben romperse. Cuando
  se exige, el error nombra los campos que faltan con su etiqueta legible.

### Catálogo de ofertas: `public.vertical_offers`

El catálogo es **configuración de la red**, no un dato de cartera. Lo define el
titular; lo lee toda la red.

| | Lectura | Escritura / borrado |
| --- | --- | --- |
| Titular | Toda la red | Sí |
| Socio | Toda la red | No |

- `owner_id` + `service_vertical` + `code` con unicidad: el mismo código puede
  existir en otro vertical.
- `attributes` (`jsonb`) usa **vocabulario libre del producto**, no las claves
  sectoriales del lead: el catálogo se controla por forma (primitivos, 2 niveles
  de contenedores, límites de tamaño), porque es de lectura para toda la red.
- RLS propia (4 políticas) y `revoke` de `anon`: el catálogo no es una tabla
  pública por accidento.

### Coherencia vertical-etapa, impuesta por la base de datos

Un lead de energía no puede estar en una etapa de seguridad. La regla vive en
PostgreSQL, no en el frontend:

- `pipeline_stages` con unicidad `(owner_id, id, service_vertical)`.
- FK compuesta `leads(owner_id, stage_id, service_vertical)`.
- FK compuesta `leads(owner_id, offer_id) → vertical_offers(owner_id, id)`.

La coherencia es **por identificador, no por nombre**: dos verticales pueden
tener etapas con el mismo nombre y siguen siendo distintas. La BD también
rechaza un lead que apunte a una etapa de otra red.

### Lo que la Fase 2 todavía no hace

- Los **formularios** de oportunidad y contacto aún no capturan los atributos
  sectoriales: el dominio y el repositorio ya los admiten, la interfaz no.
- Las **métricas no segmentan por vertical**: `computePortfolioMetrics`,
  `buildStageDistribution` y `getPortfolioSummary` no filtran por sector.

Verificación en vivo: `node scripts/verify_fase2_b.mjs` (22 reglas contra el
servidor real: catálogo creado por el titular, rechazo de duplicados, lectura de
socio sin escritura, aislamiento de `sector_data` por cartera, FK compuesta que
rechaza el cruce de vertical, rechazo de `sector_data` no-objeto).

## Fase 3: métricas por vertical con k = 5 dentro de cada vertical

El desglose por vertical es el que más rápido rompe la privacidad: si una
columna tiene tres socios, publicar su total es publicarles la cartera. La Fase
3 da el desglose con umbral propio.

### La celda de red ahora tiene vertical

`public.network_metrics` gana dos columnas: `scope` (`total` o `vertical`) y
`service_vertical`. La clave de celda pasa a ser
`(owner_id, group_partner_id, scope, service_vertical, period_start, period_end,
source)`, con `unique nulls not distinct` (PostgreSQL 15+) porque la celda de
total tiene el vertical a nulo. Las filas existentes se conservan y pasan a
ser celdas de total.

Las celdas las calcula `public.refresh_network_metrics(...)`, un RPC
`security definer` con `search_path = ''` que solo puede llamar el titular de
la red: recorre el subárbol del grupo, cuenta por vertical y aplica el umbral
**antes** de escribir. Un socio que lo invoque recibe `not_authorized` y no
escribe nada.

### La regla: k = 5 por celda, y la supresión complementaria

- La cohorte de una celda son los socios **de ese vertical**, no los del grupo.
  Una celda con menos de 5 socios se suprime entera.
- Un recuento entre 1 y 4 tampoco se publica, aunque la cohorte sea grande.
- El total del grupo **no puede convivir con un único hueco** en el desglose:
  si el total está publicado y queda exactamente una celda vertical suprimida,
  el total se suprime también. Con dos o más celdas ocultas, el total solo
  permite conocer su suma y sí se publica.

La segunda regla la impone un trigger (`network_metrics_complementary_suppression`),
no el frontend: es la que cierra el ataque por diferencia. Cada supresión queda
registrada en `suppression_records` con el motivo `complementary_suppression`.

### Formularios: los atributos sectoriales, con aviso

Los formularios de oportunidad (alta y edición) y de contacto (alta y edición)
piden los atributos del vertical. Los campos los decide el dominio, no la
página: añadir un atributo a un vertical es tocar un único sitio.

La obligatoriedad **avisa, no bloquea**: se puede guardar sin rellenar los
atributos obligatorios y se muestra un aviso con lo que falta. El HTML no
lleva el atributo `required` justamente para no impedir el alta. Una edición
parcial no borra los atributos que no se han enviado.

### Qué ve cada quien

- **Panel**: el desglose de la cartera propia por vertical, **sin umbral**
  (son tus oportunidades y el servidor ya garantiza que nadie más las ve).
- **Socios → métricas de red**: el desglose por celda (grupo × vertical) con la
  marca de supresión, y el motivo cuando una celda no se publica.

Verificación en vivo: `node scripts/verify_fase3_b.mjs` (26 reglas contra el
servidor real: dimensión vertical presente, recálculo del titular y rechazo del
socio, celda de 5 socios publicada y celda de 2 suprimida, total suprimido con
un hueco y publicado con dos, rechazo por la BD de una cohorte de 4 y de un
recuento de 3, RLS de lectura de celdas y coincidencia con el dominio).

## Estado real

Ver `docs/` y `docs/DECISION-modelo-de-red.md` para el detalle de hallazgos,
decisiones y riesgos.

El esquema del modelo de red **está aplicado y verificado en el servidor**:
12 migraciones versionadas en `supabase/migrations/`, aplicadas en el proyecto B
y comprobadas contra PostgreSQL. El historial del proyecto
(`supabase_migrations.schema_migrations`) se mantiene sincronizado con los
ficheros del repositorio mediante `node scripts/sync_migration_history.mjs`.

La capa de datos de la aplicación **ya está migrada al modelo de red**: las
pantallas de contactos, leads, tablero, dashboard, actividad, calendario, NBA,
objeciones, plantillas, socios y onboarding leen y escriben a través del
repositorio, y `NEXT_PUBLIC_*` apunta al proyecto B.

Pendiente conocido: la gestión de roles de administrador y el empaquetado de
la aplicación (Fase 5) siguen fuera de alcance. La captura de atributos
sectoriales en los formularios y la segmentación por vertical en las métricas ya
están hechas en la Fase 3. Queda fuera de alcance la supresión jerárquica
completa entre grupos y el selector de oferta en el alta.

### Rotación de la clave de servidor

La clave de servidor del proyecto B ya está rotada. La rotación **no depende
del portapapeles**: `node scripts/install_secret_key_b.mjs --create` genera la
clave en el propio proyecto mediante la Management API, comprueba que
responde antes de tocar nada, la instala en `.env.local` y retira la
anterior.

```
node scripts/install_secret_key_b.mjs --create      # generada en B (recomendado)
node scripts/install_secret_key_b.mjs --interactive # teclea a teclea, sin eco
node scripts/install_secret_key_b.mjs              # desde el portapapeles
```

En cualquier fallo se restaura `.env.local` y no se toca el proyecto. Ningún
valor de credencial se imprime: las salidas solo muestran longitudes y
prefijos enmascarados. El script también sirve para diagnosticar con
`node scripts/diagnose_clipboard_key_b.mjs`.

Aviso operativo: los proyectos Supabase gratuitos se pausan tras 7 días sin
uso, y un proyecto pausado deja de resolver DNS. Se reanuda con
`node scripts/restore_project_b.mjs`.

## Licencia

Proyecto privado. Todos los derechos reservados.
