# NEXUS NETWORK CRM

CRM SaaS multvertical para gestión comercial: servicios esenciales (energía,
seguros, seguridad) y redes de distribución / venta directa, sobre un núcleo
común preparado para multitenancy desde el origen.

Fase actual: **Fase 5 — empaquetado y despliegue**. Las cuatro fases de
producto están cerradas y verificadas contra el servidor; sobre ellas se ha
añadido la parte que convierte el repositorio en un producto entregable:
instalación reproducible por cliente, configuración centralizada, publicación
automatizada y verificación automática. La guía completa está en
`docs/INSTALACION-CLIENTE.md`.

## Requisitos

- Node.js LTS `>= 20.9.0` (verificado con v25.6.1)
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
npm run test        # vitest run  (174 pruebas, incluidas las críticas en vivo)
npm run build       # next build (27 rutas)
python scripts/check_migrations.py          # verificación estática del SQL
python scripts/selftest_check_migrations.py  # autocomprobación del verificador
node scripts/verify_privacy_b.mjs           # privacidad en el servidor (28 reglas)
node scripts/verify_data_layer_b.mjs        # capa de datos en el servidor (27 reglas)
node scripts/verify_fase1_b.mjs             # cierre de la Fase 1 en el servidor (22 reglas)
node scripts/verify_fase2_b.mjs             # verticales y catálogo en el servidor (22 reglas)
node scripts/verify_fase3_b.mjs             # métricas por vertical en el servidor (26 reglas)
node scripts/verify_fase4_b.mjs             # administrador de grupo en el servidor (41 reglas)
node scripts/verify_installation.mjs         # instalación completa (15 reglas, solo lectura)
node scripts/check_deploy_credentials.mjs    # ¿están las credenciales de publicación?
node scripts/deploy_vercel.mjs --preflight-only  # material de subida, sin credenciales
```

Las verificaciones de Node deben quedar en verde antes de dar por cerrada una
entrega. El verificador de migraciones **no** sustituye a ejecutar el SQL
contra PostgreSQL: solo detecta fallos estructurales.

Las verificaciones en vivo (`verify_privacy_b.mjs`, `verify_data_layer_b.mjs`,
`verify_fase1_b.mjs`, `verify_fase2_b.mjs`, `verify_fase3_b.mjs` y
`verify_fase4_b.mjs`) comparten el mismo proyecto, así que **no pueden
ejecutarse en paralelo**: por eso `vitest.config.mts` fija
`fileParallelism: false`. Cada una usa sus propias cuentas y sus propios nodos
de socio, de modo que una no borra el escenario de otra. Todas son
idempotentes: montan su propio escenario y lo limpian, y se pueden repetir en
cualquier momento.

## Variables de entorno

Copia `.env.example` a `.env.local` y rellénalo:

| Variable | Uso |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase del cliente |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clave pública (anon) |
| `SUPABASE_SECRET_KEY` | Clave de servidor, **solo en el servidor**, sin prefijo `NEXT_PUBLIC_` |
| `SUPABASE_SECRET_KEY_PROJECT_B` | Clave de servidor alternativa (se acepta si el servidor la valida) |
| `SUPABASE_PAT` | Token de administración, solo para scripts de verificación |
| `SUPABASE_PROJECT_REF` | Referencia del proyecto Supabase activo |
| `APP_URL` | URL pública de la aplicación (canónica) |
| `NEXT_PUBLIC_APP_*` | Identidad del cliente: nombre, nombre corto, lema, versión, correo de soporte |

Los nombres y la validación viven en un único sitio: `src/lib/config/env.ts`.
La marca, en `src/lib/config/brand.ts`. Ninguna otra parte del código escribe
el nombre de la aplicación ni la URL pública.

La clave de servidor se **resuelve en tiempo de ejecución**:
`src/lib/supabase/server-key.ts` prueba las candidatas y usa la primera que el
proyecto configurado acepta. Así, un entorno con claves de dos proyectos
distintos no rompe las llamadas privilegiadas en silencio. Ninguna clave se
imprime en logs ni se expone al cliente.

## Estructura

```
src/app/                  Rutas (App Router)
src/components/           Componentes reutilizables
src/lib/config/           Marca y entorno: origen único de nombre y de URL pública
src/lib/domain/           Reglas de negocio puras y sus pruebas
src/lib/network/          Contexto de red y repositorio de datos (única vía de acceso)
src/lib/supabase/         Cliente, servidor y tipos de la base de datos
supabase/migrations/      Historial versionado del esquema
scripts/                  Provisionamiento, publicación, siembra y verificaciones
vercel.json               Configuración de despliegue (Vercel)
.vercelignore             Qué material se sube a Vercel y qué no (no es .gitignore)
installations/            Ficheros de entorno por cliente — NUNCA se suben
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

## Fase 4: administrador de grupo

Hasta aquí solo había dos roles: el titular de la red y el socio. El titular
podía dar de alta, suspender, retirar y asignar equipo a cualquier nodo de su
red, pero no delegaba nada: si no estaba delante, la red se paraba.

Ahora un socio puede ser **administrador de grupo**: administra su propio
subárbol. Puede dar de alta, activar, desactivar, retirar y asignar equipo a
los socios que dependen de él. Y nada más.

Los equipos los crea el titular de la red: el administrador reparte los que ya
existen, no los inventa. Crear un equipo sigue siendo configuración de la red.

### El cargo vive en el nodo de socio, no en el perfil

La marca está en `public.partners.is_group_admin`, no en `profiles.role`. El
alcance del cargo es jerárquico y cada login tiene un único nodo: un rol de
cuenta ("soy el titular") no describe a un administrador de un grupo concreto.
El perfil conserva los roles de cuenta (`owner` | `partner`).

El cargo lo concede **solo el titular de la red**, y se puede retirar en
cualquier momento. No hay delegación de cargo: un administrador no puede
nombrar a otro administrador, así que la cadena de confianza no crece.

### Qué decide la base de datos, y cómo

| Pieza | Función |
| --- | --- |
| `private.admin_scope_partner_ids(viewer)` | Dónde puede colgar un alta: el subárbol del administrador, **menos** el subárbol de otro administrador que cuelgue de él. |
| `private.managed_partner_ids(viewer)` | Qué nodos existentes puede gestionar: el alcance sin su propio nodo. |
| `private.viewer_network_owner_id(viewer)` | Titular de la red de quien mira. Existe como función `SECURITY DEFINER` porque una política no puede consultar la tabla sobre la que se aplica. |
| `private.guard_partner_admin_write()` | Trigger `BEFORE INSERT OR UPDATE`: valida **qué** se puede cambiar en una fila que la RLS ya ha dejado escribir. |
| `partners_insert_group_admin` / `partners_update_manage` | Políticas RLS: el administrador solo alcanza filas de su red y dentro de su alcance. |

Las dos capas hacen falta. La RLS decide *qué filas* son escribibles; el
trigger decide *qué se puede cambiar* en ellas. Sin el trigger, un
administrador podría mover un socio fuera de su subárbol (cambiar su
patrocinio) o reasignar el `owner_id` de la fila: la RLS no puede ver el
cambio de patrocinio sin recalcular el árbol en cada fila, el trigger sí,
porque ve el valor viejo y el nuevo.

Lo que el trigger impide, en concreto:

- cambiar la red a la que pertenece un nodo (`owner_id` es inmutable);
- conceder o retirar el cargo de administrador (solo el titular);
- reasignar el login de un nodo;
- mover un socio fuera del alcance o dejarlo sin patrocinio;
- gestionar el propio nodo (nadie se gestiona a sí mismo desde aquí).

### El anidamiento: un responsable por grupo

Cuando un administrador cuelga de otro administrador, el subárbol del
subordinado queda fuera del alcance del superior. El superior sí puede
gestionar **al administrador subordinado** —es un socio de su subárbol—, pero no
a los socios de ese subárbol: cada grupo tiene un único responsable y así no
hay dos personas decidiendo sobre el mismo nodo.

```
Titular
├── Administrador (ADM)
│   ├── P1
│   │   └── P11
│   └── P2
│       └── Administrador anidado (ADM2)
│           └── P21
└── Socio sin cargo (PLANO)
```

Alcance de cada uno (verificado en el servidor):

| | Alcance | Gestiona |
| --- | --- | --- |
| Titular | los 8 nodos | los 7 restantes |
| ADM | ADM, ADM2, P1, P11, P2 | ADM2, P1, P11, P2 (no P21, no PLANO) |
| ADM2 | ADM2, P21 | P21 |
| PLANO | — | — |

### La cartera privada sigue siendo privada

El cargo de administrador no abre ninguna cartera. `private.owned_partner_ids()`
sigue siendo la única puerta a las oportunidades y contactos, y el
administrador no lee ni las de sus socios ni las de su grupo: el RLS no lo
permite. Lo que sí ve son las **celdas agregadas** de su subárbol, con el
umbral k = 5 de la Fase 3 y su supresión complementaria.

### Qué ve cada quien

- **Socios**: el titular administra toda su red y nombra administradores; el
  administrador ve su subárbol, con las acciones solo sobre los nodos que le
  corresponden y una nota explícita cuando el nodo lo lleva otro
  administrador.
- **Métricas**: el administrador ve las celdas de su subárbol ya publicadas por
  el titular. El recálculo sigue siendo tarea del titular: la RPC de recálculo
  no admite a los socios.

### Lo que la Fase 4 no hace

- No hay delegación de cargo entre administradores.
- El recálculo de métricas sigue siendo del titular, no del administrador.
- El empaquetado y el despliegue de la aplicación son la Fase 5 (ver más
  abajo), no forman parte de esta fase.

Verificación en vivo: `node scripts/verify_fase4_b.mjs` (41 reglas contra el
servidor real: el modelo en la base de datos, los cuatro alcances por rol, lo
que el administrador sí puede hacer, las seis cosas que no puede hacer, el
socio sin cargo, la lectura de celdas agregadas, el ciclo de vida del cargo y
la traza de auditoría).

## Fase 5: empaquetado, instalación y despliegue

Hasta aquí el producto estaba construido y verificado, pero no era entregable:
faltaban el empaquetado para hosting, el camino reproducible para instalar la
base de datos de un cliente y una comprobación que dijera si una instalación
está completa. Esta fase cierra eso, con un objetivo concreto: **que el
repositorio sea un paquete vendible**, sin depender de que la persona que
instala sepa lo que hay dentro.

### Aislamiento físico: una base de datos por cliente

Cada cliente tiene **su propio proyecto Supabase**. No es multi-tenant con
filtros: es separación física. Un fallo de la capa de aislamiento de un cliente
no puede afectar a los datos de otro, y una client's base de datos se puede
entregar, auditar o destruir por separado.

### La marca, en un único fichero

`src/lib/config/brand.ts` es el único sitio donde vive el nombre de la
aplicación. Antes el nombre estaba disperso por 20 páginas y tres
componentes; cambiarlo era una operación de riesgo. Ahora:

```ts
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME ?? 'NEXUS NETWORK CRM';
export const APP_SHORT_NAME = process.env.NEXT_PUBLIC_APP_SHORT_NAME ?? 'NEXO AI';
```

Las 20 páginas y los 3 componentes que lo usan se corrigieron con
`scripts/centralize_brand.py`, un script **conservador e idempotente** que
sustituye literales por el símbolo y deja el resto intacto. La marca blanca
completa (logos, colores por cliente) queda fuera de esta fase: el nombre ya
es configurable, el resto no.

Lo mismo con la URL pública: `src/lib/config/env.ts` es el origen único de las
variables, de su validación y de la URL canónica (`APP_URL`). `NEXT_PUBLIC_SITE_URL`
queda como respaldo heredado y ya no se documenta.

### Empaquetado para Vercel

- `vercel.json`: framework, `npm ci`, `npm run build`, región `fra1`,
  `maxDuration` para la ruta de callback de autenticación, y cinco cabeceras
  de seguridad (nosniff, DENY, Referrer-Policy, Permissions-Policy, HSTS).
- `next.config.ts`: `poweredByHeader: false`, salida `standalone` y las mismas
  cabeceras como defense in depth.
- `package.json`: versiones **fijas** (no rangos) y `engines.node >= 20.9.0`.
  Sin fijar versiones, dos instalaciones del mismo repositorio pueden
  compilar distinto.
- `src/app/api/health/route.ts`: endpoint de salud **sin efectos
  secundarios**. Consulta en solo lectura y responde 503 si encuentra un
  bloqueo. Es lo que permite comprobar una instalación desplegada sin tocar
  sus datos.
- `.vercelignore`: decide qué material sale de la máquina. **`.gitignore` no
  sirve aquí** — protege el repositorio, no la subida de la CLI de Vercel.
  Quedan fuera `.env.local`, `installations/` (donde viven las claves
  reales), `supabase/`, `legacy/`, `tests/` y `scripts/`. Lo que sí se sube es
  lo mínimo: `src/`, `package.json`, `package-lock.json`, `next.config.ts`,
  `tsconfig.json`, `postcss.config.mjs` y `vercel.json`.

### Publicación automatizada

```powershell
node scripts/deploy_vercel.mjs --name crm-cliente --env installations/cliente.env
```

Crea el proyecto en Vercel si no existe, fija las variables del entorno
Production, configura el Site URL y las Redirect URLs en Supabase, publica y
verifica la instalación contra la URL pública.

El detalle que este script resuelve y que en una publicación manual se olvida
constantemente: **las variables `NEXT_PUBLIC_*` se incrustan al compilar**.
Tienen que estar en el proyecto de Vercel *antes* de la primera publicación, o
la aplicación sale referencing la base de datos de otro entorno. Si el dominio
real resulta ser distinto del previsto, el script corrige `APP_URL` y vuelve a
publicar.

Antes de subir nada revisa el material: aplica `.vercelignore` y busca
credenciales en lo que se va a enviar. Si encuentra una, se detiene. Se puede
ejecutar solo, sin token:

```powershell
node scripts/deploy_vercel.mjs --preflight-only
```

### Siembra de una demo

```powershell
node scripts/seed_demo.mjs --ref <proyecto> --email titular@demo.local --password "<clave>"
```

Un titular, dos socios, cuatro contactos, cuatro oportunidades, plantillas,
objeción y métricas recalculadas. **Todo se escribe con la sesión del titular**,
no con la clave de servidor: así lo que se crea pasa por las mismas políticas
RLS y los mismos triggers que en producción. La clave queda en
`installations/demo-acceso.txt`, que está ignorado por git, y no se imprime.

### Provisionamiento: un comando

```powershell
node scripts/provision_client.mjs --name "Comercial Norte" --region europe-west3
```

Crea el proyecto, aplica las migraciones, sincroniza el historial, obtiene
las claves y escribe `installations/<slug>.env`. Detalle en
`docs/INSTALACION-CLIENTE.md`.

La regla que gobierna este script: **el historial de migraciones no es la
fuente de verdad, el esquema real sí**. El provisionador comprueba objetos
concretos en PostgreSQL (columnas, claves foráneas, índices, políticas,
triggers) y aplica solo lo que falta. Es una decisión que salió de un
incidente real, no de una preferencia.

### El incidente que motivó esa regla

En el proyecto de desarrollo, la Fase 2 estaba **rota en el servidor** sin que
nada lo dijera: el historial afirmaba que las 13 migraciones estaban aplicadas,
pero el esquema no tenía `vertical_offers.service_vertical`, ni
`leads.sector_data`, ni las claves foráneas compuestas, ni la columna de
vertical en las métricas.

La causa raíz no era solo la migración: el reset
(`20261203090000_reset_proyecto_b.sql`) **no borraba `public.vertical_offers`**
de su lista de `drop table`. La tabla legacy sobrevivía a los reinicios, y el
`create table if not exists` de la migración 19 quedaba como no-op: nunca
añadía la columna. Encima, las migraciones 19, 20 y 21 nunca se habían
aplicado de verdad en ese proyecto.

Tres correcciones:

1. `20261203190000_vertical_catalog.sql` tiene una sección **"1.bis La tabla,
   si ya existía, se COMPLETA"**: `add column if not exists`, backfill,
   `set default`, `set not null`, y reconstrucción de los `unique`. Es decir:
   la migración ya no depende de que la tabla no exista.
2. `20261203090000_reset_proyecto_b.sql` ahora sí la borra, con un comentario
   que explica por qué.
3. El provisionador omite el reset en proyectos ya provisionados, y re-aplica
   solo las migraciones implicadas si detecta el esquema incompleto.

La lección que se aplicó al resto: **una migración no puede depender del
estado previo del que se supone que parte**. `create table if not exists` es
una trampa: si la tabla existe, no hace nada, y el resto de la migración se
salta en silencio.

### Verificación de una instalación

```powershell
node scripts/verify_installation.mjs --url https://crm.cliente.com
```

Solo lectura, en cinco secciones: variables de entorno, base de datos,
migraciones, garantías de privacidad y endpoint de salud. Incluye una
sección **3.bis que comprueba el esquema real** (11 objetos concretos), que
es la que habría detectado el incidente anterior. La instalación no se da por
buena hasta que sale 15/15 en verde.

### Lo que la Fase 5 no hace

- **No hay despliegue público hecho todavía**: la publicación está
  automatizada y verificada en seco (`--preflight-only` en verde, 88 ficheros,
  sin credenciales), pero ejecutarla de verdad requiere dos credenciales que
  solo el titular de la cuenta puede crear: un `VERCEL_TOKEN` y un token de
  Supabase con permisos de organización.
- **El entorno de desarrollo no es apto para exponerse**: las cuentas de
  prueba de `v4-*@nexus-test.local` usan una contraseña fija escrita en el
  repositorio. Por eso la demo pública apunta a un proyecto Supabase **nuevo y
  dedicado**, no al de desarrollo.
- **No hay marca blanca completa**: solo el nombre, el nombre corto y el lema
  son configurables.
- **No hay un cliente piloto**: el primer hito es el paquete vendible, no una
  instalación en producción.
- **No hay pagos**: fuera de alcance por decisión de producto.

## Estado real

Ver `docs/` y `docs/DECISION-modelo-de-red.md` para el detalle de hallazgos,
decisiones y riesgos.

El esquema del modelo de red **está aplicado y verificado en el servidor**:
13 migraciones versionadas en `supabase/migrations/`, aplicadas en el proyecto B
y comprobadas contra PostgreSQL. La comprobación se hace contra el **esquema
real**, no contra el historial: el verificador contrasta 11 objetos concretos
en `information_schema` y `pg_constraint`. El historial del proyecto
(`supabase_migrations.schema_migrations`) se mantiene sincronizado con los
ficheros del repositorio mediante `node scripts/sync_migration_history.mjs`,
pero **no es la fuente de verdad**: el provisionador y el verificador trabajan
sobre el esquema.

La capa de datos de la aplicación **ya está migrada al modelo de red**: las
pantallas de contactos, leads, tablero, dashboard, actividad, calendario, NBA,
objeciones, plantillas, socios y onboarding leen y escriben a través del
repositorio, y `NEXT_PUBLIC_*` apunta al proyecto B.

El empaquetado **está hecho y verificado**: `vercel.json` y `next.config.ts`
preparados, versiones fijadas, endpoint de salud de solo lectura,
provisionamiento parametrizado por cliente, verificador de instalación, guía de
instalación en `docs/INSTALACION-CLIENTE.md`, publicación automatizada con
revisión previa del material de subida y siembra de demo. Lo que falta es el
**despliegue público real**, que depende de dos credenciales que hay que crear
en las cuentas del titular: un token de Vercel y un token de Supabase con
permisos de organización.

Queda fuera de alcance la supresión jerárquica completa entre grupos y el
selector de oferta en el alta.

### Riesgo abierto conocido

`audit_logs` es de solo append y su clave foránea usa `on delete set null`,
lo que choca con `private.deny_mutation`: mientras un usuario tenga
auditoría registrada, no se puede eliminar su cuenta. En el entorno de
desarrollo quedan cuentas de prueba (`v4-*@nexus-test.local`) que no se pueden
borrar por este motivo. No afecta a la instalación de un cliente real, pero
conviene tenerlo presente al depurar datos de prueba.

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
