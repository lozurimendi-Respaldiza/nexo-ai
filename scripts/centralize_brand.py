#!/usr/bin/env python3
"""
Sustituye el nombre de marca escrito a mano por la constante central.

Antes de la Fase 5, "NEXO AI" aparecia literal en 21 ficheros de `src/`.
Este script lo reemplaza por la constante `APP_SHORT_NAME`, de modo que la
marca tenga un unico origen: `src/lib/config/brand.ts`.

Alcance DELIBERADAMENTE conservador:
- Solo sustituye cuando la linea contiene exclusivamente la marca (mas
  indentacion). Es el caso seguro: un nodo de texto de JSX, que se convierte
  en `{APP_SHORT_NAME}`.
- NO toca la marca embebida dentro de una cadena o de un elemento con
  atributos: esos casos se editan a mano, uno a uno.
- No toca ficheros de texto plano (`.txt`) ni el propio modulo de marca.
- Es idempotente: se puede volver a ejecutar sin efectos.

Ningun fichero contiene credenciales, y el script no lee ni escribe ninguna.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
BRAND_MODULE = Path("lib/config/brand.ts")
BRAND_LITERAL = "NEXO AI"
CONST = "APP_SHORT_NAME"
IMPORT_LINE = f'import {{ {CONST} }} from "@/lib/config/brand";'


def main() -> int:
    changed = 0
    touched: list[str] = []
    skipped: list[str] = []

    for path in sorted(SRC.rglob("*")):
        if path.suffix not in {".ts", ".tsx"}:
            continue

        rel = path.relative_to(SRC).as_posix()
        if rel == BRAND_MODULE.as_posix():
            continue

        original = path.read_text(encoding="utf-8-sig")

        if IMPORT_LINE in original:
            continue

        lines = original.split("\n")
        hits = 0
        out: list[str] = []

        for line in lines:
            if re.fullmatch(rf"[ \t]*{re.escape(BRAND_LITERAL)}[ \t]*", line):
                indent = line[: len(line) - len(line.lstrip())]
                out.append(f"{indent}{{{CONST}}}")
                hits += 1
            elif BRAND_LITERAL in line:
                # Marca embebida: se deja para edicion manual.
                skipped.append(f"  {rel}: {line.strip()}")
                out.append(line)
            else:
                out.append(line)

        if hits == 0:
            continue

        text = "\n".join(out)

        # El import se coloca tras el ultimo import existente.
        text_lines = text.split("\n")
        last_import = -1
        for index, line in enumerate(text_lines):
            if line.startswith("import ") or line.startswith('} from "'):
                last_import = index

        if last_import == -1:
            print(f"ERROR: {rel} no tiene imports donde insertar el de marca.")
            return 1

        text_lines.insert(last_import + 1, IMPORT_LINE)
        path.write_text("\n".join(text_lines), encoding="utf-8")
        changed += 1
        touched.append(f"  {rel}: {hits} nodo(s) de texto")

    print(f"Ficheros actualizados: {changed}")
    for line in touched:
        print(line)

    if skipped:
        print(f"\nMarcas embebidas pendientes de edicion manual: {len(skipped)}")
        for line in skipped:
            print(line)

    return 0


if __name__ == "__main__":
    sys.exit(main())
