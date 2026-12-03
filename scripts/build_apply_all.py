"""Genera supabase/apply-all.sql: las migraciones vigentes concatenadas en
orden, para poder aplicarlas de una sola vez desde el SQL Editor del panel de
Supabase (via que no necesita credenciales de administracion).

Uso: python scripts/build_apply_all.py
"""

import io
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIGRATIONS_DIR = os.path.join(ROOT, "supabase", "migrations")


def migrations():
    """Migraciones vigentes, en orden cronologico.

    La lista se lee del directorio y no se escribe a mano: anadir una migracion
    nueva no puede olvidarse de actualizar este fichero.
    """
    names = [
        name
        for name in os.listdir(MIGRATIONS_DIR)
        if name.endswith(".sql")
    ]
    return sorted(names)


HEADER = """-- ===========================================================================
-- NEXUS NETWORK CRM · Aplicacion del esquema canonico (proyecto B)
--
-- Este fichero es la concatenacion, en orden, de las migraciones vigentes.
-- Se genera con:
--     python scripts/build_apply_all.py
--
-- COMO APLICARLO (una unica vez):
--   1. Panel de Supabase > proyecto nexus-network-crm > SQL Editor > New query.
--   2. Pegar este contenido entero.
--   3. Run.
--   4. Comprobar que la consulta termina sin error y que aparece
--      "Success. No rows returned".
--
-- Es idempotente: la primera migracion reinicia el esquema publico, de modo
-- que se puede volver a ejecutar sin dejar el esquema a medias. Aun asi, tras
-- aplicarlo conviene verificar con:
--     node scripts/verify_privacy_b.mjs
--
-- ATENCION: el reinicio borra los datos de negocio del esquema publico.
--
-- PROYECTO: ilnmpnmynuffbakviaia
-- ===========================================================================


"""


def main():
    names = migrations()
    parts = [HEADER]
    for name in names:
        path = os.path.join(MIGRATIONS_DIR, name)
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
          % (size, len(names)))


if __name__ == "__main__":
    main()
