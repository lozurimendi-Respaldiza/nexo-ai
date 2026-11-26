"""Endurece las políticas RLS de la migración de cartera.

Sustituye la comprobación de titularidad por una que exige, además, que el
usuario siga siendo miembro del workspace de la fila. Sin este refuerzo, un
usuario que saliera de la organización conservaría el acceso a las filas que
titulaba, y la comprobación crítica 'un usuario no puede consultar otro
workspace' dependería solo de la pertenencia, no de la cartera.

Uso: python legacy/tools/harden-rls-policies.py
"""

import io
import os

MIGRATION = os.path.join(
    "supabase",
    "migrations",
    "20261126030000_add_portfolio_ownership_and_leads.sql",
)

REPLACEMENTS = [
    (
        "using ((select private.owns_portfolio(owner_user_id)));",
        "using ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));",
    ),
    (
        "with check ((select private.owns_portfolio(owner_user_id)));",
        "with check ((select private.owns_portfolio_in_workspace(owner_user_id, workspace_id)));",
    ),
    (
        "using ((select private.can_access_lead(lead_id)));",
        "using ((select private.can_access_lead(lead_id))\n         and (select private.is_workspace_member(workspace_id)));",
    ),
]


def main() -> None:
    with io.open(MIGRATION, encoding="utf-8") as handle:
        content = handle.read()

    for old, new in REPLACEMENTS:
        count = content.count(old)
        if count == 0:
            raise SystemExit(f"No se encontró el patrón: {old}")
        content = content.replace(old, new)
        print(f"{count} sustituciones: {old[:52]}...")

    with io.open(MIGRATION, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(content)

    print("Migración actualizada.")


if __name__ == "__main__":
    main()
