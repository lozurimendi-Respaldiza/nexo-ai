"""Genera supabase/apply-all.sql: las cuatro migraciones de la Fase 1
concatenadas en orden, para poder aplicarlas de una sola vez desde el SQL
Editor del panel de Supabase.

Uso: python scripts/build_apply_all.py
"""

import io
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIGRATIONS = [
    "20261126010000_reconcile_schema_drift.sql",
    "20261126020000_add_nba_recommendation_transition.sql",
    "20261126030000_add_portfolio_ownership_and_leads.sql",
    "20261126040000_extend_reset_workspace_data.sql",
]

HEADER = """-- ===========================================================================
-- NEXUS NETWORK CRM · Aplicacion de las migraciones de la Fase 1
--
-- Este fichero es la concatenacion, en orden, de las cuatro migraciones
-- pendientes. Se genera con:
--     python scripts/build_apply_all.py
--
-- COMO APLICARLO (una unica vez):
--   1. Panel de Supabase > SQL Editor > New query.
--   2. Pegar este contenido entero.
--   3. Run.
--   4. Comprobar que la consulta termina sin error y que aparece
--      "Success. No rows returned".
--
-- Es idempotente: se puede volver a ejecutar sin romper nada. Aun asi, tras
-- aplicarlo conviene verificar con:
--     node scripts/verify_schema_public.mjs
--
-- PROYECTO: tzggnlbpyuqfrukbpwuk
-- ===========================================================================


"""


def main():
    parts = [HEADER]
    for name in MIGRATIONS:
        path = os.path.join(ROOT, "supabase", "migrations", name)
        with io.open(path, encoding="utf-8") as handle:
            body = handle.read()
        parts.append(
            "\n-- ===========================================================================\n"
            "-- ORIGEN: supabase/migrations/%s\n"
            "-- ===========================================================================\n\n%s\n" % (name, body)
        )

    target = os.path.join(ROOT, "supabase", "apply-all.sql")
    with io.open(target, "w", encoding="utf-8", newline="\n") as handle:
        handle.write("".join(parts))

    size = os.path.getsize(target)
    print("supabase/apply-all.sql generado (%d bytes, %d migraciones)."
          % (size, len(MIGRATIONS)))


if __name__ == "__main__":
    main()
