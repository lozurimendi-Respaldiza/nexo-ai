# Decisión: NEXUS NETWORK CRM vive en el proyecto B

**Fecha:** 03/12/2026
**Decidido por:** el titular del proyecto
**Estado:** aplicado y verificado en el servidor

---

## 1. El problema que había

En la misma organización de Supabase (`sfxuvbowfsnbtlrmphnc`) convivían dos
proyectos:

| | **A** `tzggnlbpyuqfrukbpwuk` | **B** `ilnmpnmynuffbakviaia` |
|---|---|---|
| Origen | plantilla "nexo-ai" | creado el 25/11/2026 para este producto |
| Modelo | `workspaces` + `workspace_members` + `tasks` + `nba_recommendation_events` | `partners` con `sponsor_id`, `network_metrics`, `profiles` |
| Vertical de negocio | ninguna (genérico) | energía, seguros, seguridad |
| Datos de cartera | `leads` con `owner_user_id` (diseño heredado, sin aplicar) | no existía todavía |
| Credenciales disponibles | ninguna utilizable (el PAT devuelve 403) | PAT + secret key operativas |
| Estado | activo | **pausado** (auto-pausa por inactividad) |

Ambas cosas eran verdad a la vez: el código apuntaba a A, y las credenciales
solo servían para B. Mientras tanto, el proyecto B llevaba **8 días pausado**,
por lo que no respondía ni el DNS ni el endpoint SQL: de ahí el error
"Database is possibly not accessible at the moment", que no era transitorio.

## 2. Decisión

**B es el proyecto canónico.** Se reconstruye su esquema desde cero con
migraciones limpias, versionadas en el repositorio y adaptadas al modelo de
red. El esquema anterior de B y el de A quedan archivados, no borrados:

- `legacy/migrations-proyecto-a/` — las 13 migraciones del modelo de workspaces.
- `legacy/sql-proyecto-a/` — los scripts SQL sueltos de ese modelo.
- `legacy/tests-proyecto-a/` — las pruebas críticas del modelo antiguo.
- `docs/project-b-current-schema.sql` — volcado del esquema que tenía B antes
  del reinicio (para auditoría).

Motivos:

1. **La privacidad difícil ya estaba resuelta en B.** El árbol de socios con
   `sponsor_id`, la prevención de ciclos y el umbral k = 5 para los agregados
   estaban impuestos en SQL, no en el frontend. Eso es exactamente el
   requisito crítico del producto.
2. **A es una plantilla genérica.** `tasks` y `nba_recommendation_events` no
   pertenecen a este producto; el modelo de workspaces no expresa la red de
   socios con carteras privadas.
3. **Solo B se puede administrar.** En A el PAT responde 403 en todos los
   endpoints de la Management API, y no se dispone de su secret key.

## 3. El modelo que se ha construido

```
titular de la red  ──►  socio A  ──►  socio B
   (raíz)                (nivel 1)     (nivel 2)
```

- **`partners`**: el árbol de socios. `sponsor_id` forma la jerarquía y un
  trigger recursivo impide ciclos. `auth_user_id` es el login del socio
  (opcional). `team_id` agrupa por equipos.
- **`leads`** y **`contacts`**: la cartera comercial. Cada lead pertenece a un
  socio (`partner_id`) y cuelga de un contacto.
- **`lead_stage_history`**: append-only. Cada alta o cambio de etapa deja
  rastro; no se puede modificar ni borrar.
- **`network_metrics`**: agregados por subárbol, con k = 5 impuesto por
  `CHECK` en la base de datos.
- **`suppression_records`**: deja constancia de *por qué* una métrica no se
  publica. Sin ese registro, una omisión no es auditable.
- **`audit_logs`**: auditoría append-only.
- **`private.account_registry`**: lista blanca de cuentas autorizadas a
  registrarse, con su rol. Sustituye al trigger "un solo propietario" del
  modelo anterior, que impedía dar de alta a socios con login.

## 4. La regla de privacidad, aplicada en la base de datos

> Un lead o un contacto solo es legible por el login del socio dueño de esa
> cartera. Ni el titular de la red ni un socio ancestro pueden leer los leads
> privados de terceros: solo ven estructura y métricas agregadas.

Esto no depende de que el frontend se porte bien:

- `private.owned_partner_ids(auth.uid())` devuelve **únicamente** el nodo de
  socio cuyo login es el usuario. Un ancestro no aparece en esa lista.
- Las políticas de RLS de `leads`, `contacts`, `activities`,
  `calendar_events` y `lead_stage_history` se apoyan en esa función.
- `private.visible_partner_ids(auth.uid())` sí devuelve el subárbol, pero solo
  se usa para **dato organizativo** (`partners`, `teams`) y para **agregados**
  (`network_metrics`).
- Las claves foráneas compuestas `(owner_id, id)` hacen imposible, por
  construcción, que un registro de una red referencie a otro de otra.

k = 5, en la base de datos y no en el código:

| Regla | Constraint |
|---|---|
| La cohorte (socios del grupo) no puede tener entre 1 y 4 | `network_metrics_cohort_suppressed` |
| Los recuentos no pueden estar entre 1 y 4 | `network_metrics_leads_suppressed`, `network_metrics_conversions_suppressed` |
| Si el grupo está suprimido, no se publica ningún agregado | `network_metrics_small_group_hides_everything` |
| El volumen exige cohorte y recuento publicados | `network_metrics_volume_requires_published_cohort` |

## 5. Verificación en el servidor

`node scripts/verify_privacy_b.mjs` monta un escenario real (tres usuarios de
autenticación reales, sesiones reales, dos leads en carteras distintas) y
comprueba **28 reglas**. Resultado actual: **28/28**.

La misma verificación entra en `npm test` (`tests/critical/privacy.b.test.ts`):
si faltan credenciales, las pruebas se omiten; nunca se cuentan como
superadas.

Dos defectos reales encontrados y corregidos con estas pruebas:

1. `network_metrics_small_group_hides_everything` estaba escrita con la lógica
   invertida: rechazaba los grupos válidos (5 socios, 10 leads) y aceptaba
   publicar agregados de un grupo suprimido. Corregido en
   `20261203140000_fix_metric_suppression_constraint.sql`.
2. El trigger de append-only bloqueaba también las eliminaciones en cascada
   (al borrar un lead, su historial no se podía ir). Ahora la cascada está
   permitida (`pg_trigger_depth() > 1`) y la escritura explícita sigue
   prohibida.

## 6. Estado del código

- **Esquema**: canónico, en el repositorio y aplicado en B. Las 6 migraciones
  se pueden reejecutar desde cero (`supabase/apply-all.sql`, 58 KB, vía SQL
  Editor sin credenciales).
- **Aplicación**: sigue apuntando a A. Su capa de datos usa el modelo de
  workspaces (264 referencias en 25 ficheros). Migrarla al modelo de red es el
  siguiente incremento; cuando llegue, `NEXT_PUBLIC_*` pasan a B.
- **Tipos**: `src/lib/supabase/database.types.b.ts` describe el esquema B y
  está listo para sustituir a `database.types.ts` en ese momento.

## 7. Comandos

```bash
node scripts/verify_privacy_b.mjs        # verificación de privacidad en vivo
node scripts/apply_migrations_b.mjs       # aplica las migraciones en B
node scripts/sync_migration_history.mjs   # historial = ficheros del repositorio
node scripts/restore_project_b.mjs        # reanuda el proyecto si se pausa
npm test                                 # incluye las críticas de B
```

## 8. Riesgo operativo

Un proyecto Supabase gratuito se pausa tras 7 días sin uso, y un proyecto
pausado **no resuelve DNS**: la aplicación y las pruebas se quedan sin
servidor sin previo aviso. Hay que reanudarlo con
`node scripts/restore_project_b.mjs` (tarda unos 3 minutos) o desde el panel.
