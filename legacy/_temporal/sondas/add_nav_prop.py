"""Anade la prop canManagePartners a todas las llamadas de <AppNavigation>.

El componente ya la admite (titular de la red o administrador de grupo).
Este script es mecanico: recorre los ficheros de src/, inyecta la prop y
comprueba que no queda ninguna llamada sin ella.
"""

import io
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")

PATTERN = re.compile(r"<AppNavigation(\s+)role=\{([^}]+)\}(\s*)/>")


def main():
    changed = []
    pending = []

    for base, _dirs, files in os.walk(SRC):
        for name in files:
            if not name.endswith((".tsx", ".ts")):
                continue
            path = os.path.join(base, name)
            with io.open(path, encoding="utf-8") as handle:
                body = handle.read()

            if "<AppNavigation" not in body:
                continue

            if "canManagePartners" in body:
                pending.append(path)
                continue

            def replace(match):
                spaces, role_expr, tail = match.group(1), match.group(2), match.group(3)
                return (
                    "<AppNavigation%srole={%s}%scanManagePartners={context.canManagePartners}%s/>"
                    % (spaces, role_expr, spaces, tail)
                )

            updated = PATTERN.sub(replace, body)

            if updated != body:
                with io.open(path, "w", encoding="utf-8", newline="\n") as handle:
                    handle.write(updated)
                changed.append(path)
            else:
                pending.append(path)

    print("Ficheros actualizados: %d" % len(changed))
    for path in changed:
        print("  %s" % os.path.relpath(path, ROOT))

    if pending:
        print("\nSin tocar (revisar a mano): %d" % len(pending))
        for path in pending:
            print("  %s" % os.path.relpath(path, ROOT))


if __name__ == "__main__":
    main()
