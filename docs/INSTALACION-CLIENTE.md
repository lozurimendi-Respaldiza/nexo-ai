# Instalación de NEXUS NETWORK CRM para un cliente

Esta guía es el camino reproducible para dejar una instalación operativa y
verificable de un cliente nuevo. No requiere tocar código: el aislamiento de
datos es **físico** (un proyecto Supabase por cliente) y la marca se ajusta con
variables de entorno.

Tiempo estimado: 20–30 minutos, de los cuales ~3 son la creación del proyecto
Supabase y la espera a que esté listo.

---

## 1. Requisitos

| Elemento | Versión / detalle |
| --- | --- |
| Node.js | `>= 20.9.0` (probado con v25.6.1) |
| npm | 11.9.0 |
| Cuenta de Supabase | con un token de administración (`SUPABASE_PAT`) |
| Cuenta de Vercel | plan gratuito o de pago |

El token de administración se obtiene en Supabase → *Account Preferences* →
*Personal Access Tokens*. **No es la clave del proyecto**: es la credencial de
la cuenta, y solo se usa en esta máquina, nunca en Vercel.

---

## 2. Provisionar el cliente

Un solo comando hace la parte repetible:

```powershell
node scripts/provision_client.mjs --name "Comercial Norte" --region europe-west3
```

Hace cinco cosas, en orden:

1. **Crea el proyecto Supabase** del cliente (si no existe).
2. **Aplica las 13 migraciones** del repositorio, en orden.
3. **Sincroniza el historial** de migraciones con lo realmente aplicado.
4. **Obtiene las claves** de API (pública y de servidor).
5. **Escribe `installations/<slug>.env`** con las variables que Vercel necesita.

Opciones:

| Opción | Para qué sirve |
| --- | --- |
| `--name "Nombre"` | Nombre comercial del cliente. Obligatorio si no hay `--ref`. |
| `--slug cliente` | Nombre del fichero de entorno. Por defecto se deriva de `--name`. |
| `--ref abcdefghijklmnopqrst` | Usar un proyecto **ya existente** en vez de crear uno. |
| `--region europe-west3` | Región del proyecto. Por defecto `europe-west3` (Suiza, la más cercana a España). |
| `--dry-run` | Simula: no crea proyecto, no aplica migraciones, no escribe ficheros. |
| `--db-password "..."` | Contraseña de la base de datos, si el proyecto la pide al crearse. |

### Idempotencia: se puede repetir sin miedo

El provisionador **no confía en el historial de migraciones**: comprueba el
esquema real del proyecto (columnas, claves foráneas, índices, políticas,
triggers) y aplica solo lo que falta. Consecuencias prácticas:

- Repetir el comando sobre una instalación ya provisionada no vuelve a
  aplicarlo todo: detecta que el esquema está al día y termina con
  *"Nada que aplicar: el esquema ya está al día"*.
- Si una migración quedó a medias, re-aplica **solo** las migraciones
  implicadas y vuelve a comprobar el esquema.
- **El reset destructivo (`20261203090000_reset_proyecto_b.sql`) nunca se
  aplica a un proyecto ya provisionado.** Se omite automáticamente. Es
  únicamente para la construcción desde cero del entorno de desarrollo.

### Secretos

- El script **no imprime ningún valor de credencial**: las claves aparecen
  enmascaradas (prefijo + longitud).
- `installations/` está en `.gitignore`. Ese directorio contiene claves reales
  y nunca debe subirse al repositorio.

---

## 3. Desplegar en Vercel

El repositorio ya viene preparado: `vercel.json` fija el framework, el comando
de compilación, la región (`fra1`) y las cabeceras de seguridad.

```powershell
npm ci
npm run build          # debe terminar sin errores
```

En el panel de Vercel:

1. **Importar el repositorio** (o `vercel --prod` si tienes la CLI instalada).
2. **Environment Variables** → *Production*: copiar el contenido de
   `installations/<slug>.env`, sustituyendo el valor de `APP_URL` por el
   dominio real del cliente.

Las variables que la aplicación necesita en producción son exactamente cinco:

| Variable | Visible en el navegador | Origen |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | sí | Proyecto del cliente |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | sí | Proyecto del cliente |
| `SUPABASE_SECRET_KEY` | **no** | Proyecto del cliente |
| `APP_URL` | no | Dominio del cliente |
| `NEXT_PUBLIC_APP_*` | sí | Opcional, solo si el cliente lleva su propia marca |

> `SUPABASE_SECRET_KEY` **no** lleva el prefijo `NEXT_PUBLIC_`. Con ese
> prefijo acabaría en el JavaScript del navegador y la clave de servidor sería
> pública. La plantilla de `installations/` ya viene así.

### Configuración de Supabase para ese cliente

En Supabase → *Authentication* → *URL Configuration*:

- **Site URL**: el dominio del cliente.
- **Redirect URLs**: `<dominio>/auth/callback` y `<dominio>/auth/confirm`.

Esto es obligatorio: los enlaces de confirmación de correo y las invitaciones
que envía el titular a sus socios se construyen a partir de `APP_URL`.

### Publicación automatizada

Los pasos anteriores se pueden hacer de una vez con
`scripts/deploy_vercel.mjs`, que además se encarga de un detalle que se olvida
a menudo: **las variables `NEXT_PUBLIC_*` se incrustan al compilar**, así que
tienen que estar en el proyecto de Vercel *antes* de la primera publicación.

```powershell
node scripts/deploy_vercel.mjs --name crm-cliente --env installations/cliente.env
```

Qué hace, en orden:

1. **Revisa el material de subida** — aplica `.vercelignore` y busca
   credenciales en lo que se va a enviar. Si encuentra una, se detiene.
2. **Crea el proyecto** en Vercel si no existe.
3. **Fija las variables** del entorno Production.
4. **Configura** el Site URL y las Redirect URLs en Supabase.
5. **Publica** en producción y, si el dominio real no era el previsto,
   corrige `APP_URL` y vuelve a publicar.
6. **Verifica** la instalación contra la URL pública.

Opciones: `--dry-run` (no toca nada), `--no-verify` (no verifica),
`--scope <equipo>` (si el token pertenece a un equipo de Vercel).

> El token de Vercel se lee de `VERCEL_TOKEN` en `.env.local`. Se crea en
> <https://vercel.com/account/tokens>. **Nunca** se escribe en el repositorio.

#### Qué se sube y qué no

`.vercelignore` decide qué material sale de la máquina. `.gitignore` no sirve
aquí: protege el repositorio, no la subida de la CLI. Quedan fuera `.env.local`,
`installations/` (donde viven las claves reales), `supabase/` (SQL y datos de
conexión del entorno de desarrollo), `legacy/`, `tests/`, `scripts/` y los
entregables en HTML.

---

## 4. Sembrar una demo

Para una demostración comercial no hace falta un cliente real: basta con un
titular, dos socios y unas cuantas oportunidades que teach que la herramienta
funciona.

```powershell
node scripts/seed_demo.mjs --ref <proyecto> --email titular@demo.local --password "<clave>"
```

Qué hace, en orden:

1. Da de alta al titular en la lista blanca (`private.account_registry`).
2. Crea su cuenta de autenticación ya confirmada.
3. **Inicia sesión con su propia cuenta** y llama al arranque de la red.
4. A partir de ahí escribe **todo con la sesión del titular**, no con la clave
   de servidor: lo que se crea pasa por las mismas políticas RLS y los mismos
   triggers que en producción. Si algo no debería poder hacerse, el script falla.
5. Crea dos socios, cuatro contactos con sus datos de vertical, cuatro
   oportunidades, dos plantillas y una objeción, y recalcula las métricas.

La clave de la demo se escribe en `installations/demo-acceso.txt`, que está
ignorado por git. El script no la imprime.

Es idempotente: se puede repetir sin duplicar nada.

---

## 5. Dar de alta al titular

El alta de cuentas exige **lista blanca** (`private.account_registry`). Sin esta
inserción, el primer usuario no puede entrar.

```sql
insert into private.account_registry (email, role, display_name)
values ('correo@titular.com', 'owner', 'Nombre del titular');
```

Después, el titular se registra desde la pantalla de alta y ya entra con su
propio árbol de socios vacío, que va creando desde *Socios*.

---

## 6. Verificar la instalación

```powershell
node scripts/verify_installation.mjs --url https://crm.cliente.com
```

Es un comprobador **de solo lectura**: no modifica nada. Cubre cinco secciones:

1. **Variables de entorno** — que estén las cinco, y que `APP_URL` sea una URL
   utilizable (https, o http solo en localhost).
2. **Base de datos** — que el proyecto responde.
3. **Migraciones** — que las 13 están aplicadas *y sincronizadas*.
   **3.bis. El esquema real, no el historial**: comprueba 11 objetos concretos
   en PostgreSQL (columna `vertical_offers.service_vertical`,
   `leads.sector_data`, `leads.offer_id`, `contacts.sector_data`,
   `network_metrics.service_vertical`, `network_metrics.scope`, las dos claves
   foráneas compuestas, el `unique` del catálogo, su índice y el trigger de
   escritura de socios). Esta sección existe porque el historial puede decir
   que una migración se aplicó cuando el esquema real no la refleja.
4. **Garantías de privacidad** — RLS activa en las tablas, funciones de
   aislamiento presentes, umbral k = 5 aplicado.
5. **Endpoint de salud** — que `/api/health` responde 200. Es **de solo
   lectura**: no crea ni modifica nada. Devuelve 503 si encuentra un bloqueo.

Todas las comprobaciones deben salir en verde antes de entregar la instalación
al cliente. Con `--skip-http` se omite la sección 5 del comprobador (útil antes
de publicar, cuando todavía no hay dominio).

---

## 7. Mantenimiento

### Actualizar una instalación existente

```powershell
node scripts/provision_client.mjs --name "Comercial Norte" --ref abcdefghijklmnopqrst
node scripts/verify_installation.mjs --url https://crm.cliente.com
```

Solo se aplica lo que falte en el esquema. Es el procedimiento normal de
actualización: **no** se vuelve a provisionar desde cero.

### Pausas de los proyectos gratuitos

Los proyectos del plan gratuito se pausan tras 7 días sin uso, y un proyecto
pausado deja de resolver DNS. Se reanuda con:

```powershell
node scripts/restore_project_b.mjs
```

Tarda unos 3 minutos. En instalaciones de cliente con actividad real, esto no
debería darse por el uso: la pausa solo aparece en proyectos inactivos.

### Verificaciones de regresión

El repositorio incluye las verificaciones en vivo de las cuatro fases y de la
capa de privacidad. Se ejecutan contra el proyecto de desarrollo y **no**
deben ejecutarse contra la base de datos de un cliente: montan y desmontan su
propio escenario.

```powershell
node scripts/verify_fase1_b.mjs     # 22 reglas
node scripts/verify_fase2_b.mjs     # 22 reglas
node scripts/verify_fase3_b.mjs     # 26 reglas
node scripts/verify_fase4_b.mjs     # 41 reglas
node scripts/verify_privacy_b.mjs   # 28 reglas
node scripts/verify_data_layer_b.mjs # 27 reglas
```

No pueden ejecutarse en paralelo: comparten proyecto. Por eso
`vitest.config.mts` fija `fileParallelism: false`.

---

## 8. Lista de comprobación de entrega

- [ ] `npm run typecheck`, `npm run lint`, `npm test` y `npm run build` en verde.
- [ ] `node scripts/verify_installation.mjs --url https://crm.cliente.com` en verde, 15/15.
- [ ] `node scripts/deploy_vercel.mjs --preflight-only` en verde (material de subida sin credenciales).
- [ ] `APP_URL` en Vercel apunta al dominio real (https).
- [ ] Site URL y Redirect URLs configurados en Supabase.
- [ ] Titular en la lista blanca de `private.account_registry`.
- [ ] El titular entra, crea su primer socio y comprueba que el socio ve su
      cartera y **no** la de otros.
- [ ] `installations/` no está en el repositorio (`git status` limpio).
- [ ] El fichero de entorno del cliente se guarda en el gestor de secretos del
      cliente, no en el repositorio.

---

## 9. Problemas frecuentes

**El publicador dice que encuentra credenciales en el material de subida.**
Está haciendo bien su trabajo. El fichero señalado tiene que estar en
`.vercelignore`; si es un `.env`, su contenido no debería estar en la máquina
desde la que se publica.

**La publicación falla con "Resource context not found" al crear el proyecto.**
El token de Supabase no puede leer la organización a la que pertenece el
proyecto. El token de la cuenta personal no vale: hay que usar un token de
organización, con permiso de lectura de organizaciones y de creación de
proyectos. En la API de Supabase, en *Access Tokens*.

**La primera versión publicada tiene la URL equivocada.**
`APP_URL` se fija antes de compilar porque las variables `NEXT_PUBLIC_*` se
incrustan en el JavaScript del navegador durante la compilación. El script
detecta la diferencia y vuelve a publicar; si se publica a mano, hay que
corregir `APP_URL` y republicar.

**El alta de cuenta no funciona.**
Falta la entrada en `private.account_registry`. El registro de la lista blanca
es un requisito de privacidad, no un olvido.

**Los correos de confirmación no llegan o llegan a un enlace roto.**
`APP_URL` no coincide con el dominio real, o faltan las Redirect URLs en
Supabase. Los enlaces se construyen a partir de `APP_URL`.

**La aplicación responde con error de claves.**
`SUPABASE_SECRET_KEY` lleva `NEXT_PUBLIC_` por error, o no está definida en
Vercel. Comprueba el nombre exacto de la variable.

**La verificación dice "FALTAN migraciones".**
El historial y el esquema no coinciden. Ejecuta el provisionador con `--ref`:
detecta la desviación y re-aplica solo lo que falte.

**El proyecto Supabase no resuelve.**
Está pausado por inactividad. Reanúalo con `node scripts/restore_project_b.mjs`.

**Un socio ve datos que no debería.**
Eso es un fallo de privacidad, no un ajuste. Ejecuta
`node scripts/verify_privacy_b.mjs` contra el entorno de desarrollo para ver si
el fallo es del modelo o de la instalación, y **no** entregues la instalación
hasta que esté en verde.
