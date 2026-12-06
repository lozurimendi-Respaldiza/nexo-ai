#!/usr/bin/env python3
"""
Quita la marca de orden de bytes (BOM) UTF-8 de los ficheros de texto.

La BOM no rompe el compilador de TypeScript (que la salta), pero si aparece
en ficheros que PowerShell 5.1 reescriben con `-Encoding UTF8`, se propaga:
asi fue como el mensaje de un commit anterior acabo con BOM, y como un
`.gitignore` la arrastra a ficheros que no la necesitan.

Se aplica solo a ficheros de texto del repositorio y es idempotente.

No toca ficheros binarios ni `.git/` ni `node_modules/`.
"""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

BOM = b"\xef\xbb\xbf"

# Directorios que nunca se tocan.
SKIP_DIRS = {
    ".git",
    ".next",
    "node_modules",
    "legacy",
    "__pycache__",
    ".temp",
}

# Extensiones consideradas texto.
TEXT_SUFFIXES = {
    ".ts", ".tsx", ".js", ".mjs", ".cjs", ".jsx",
    ".css", ".json", ".md", ".txt", ".yml", ".yaml",
    ".sql", ".py", ".html", ".example", ".gitignore",
}


def is_text_candidate(path: Path) -> bool:
    if path.suffix.lower() in TEXT_SUFFIXES:
        return True
    # Ficheros sin extension que sabemos que son texto.
    return path.name in {".gitignore", ".env", ".env.example", ".npmrc", "Dockerfile"}


def main() -> int:
    changed: list[str] = []

    for path in sorted(ROOT.rglob("*")):
        if not path.is_file():
            continue

        rel = path.relative_to(ROOT)
        if any(part in SKIP_DIRS for part in rel.parts):
            continue
        if not is_text_candidate(path):
            continue

        data = path.read_bytes()
        if not data.startswith(BOM):
            continue

        path.write_bytes(data[len(BOM):])
        changed.append(f"  {rel.as_posix()}")

    print(f"Ficheros sin BOM: {len(changed)}")
    for line in changed:
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
