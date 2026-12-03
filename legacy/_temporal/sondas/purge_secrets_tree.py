"""Purga de credenciales del historial de git (usado como tree-filter).

Sustituye cualquier literal con forma de clave de servidor, clave publicable
o JWT por un marcador, en todos los ficheros de texto del commit que se esta
reeescribiendo. Se invoca desde `git filter-branch --tree-filter`, que lo
ejecuta una vez por commit sobre una copia del arbol.

No imprime ningun valor de credencial.

Uso (desde la raiz del repositorio):

    python legacy/_temporal/sondas/purge_secrets_tree.py <ruta-del-arbol>
"""

import os
import re
import sys

PATTERNS = [
    re.compile(r"sb_secret_[A-Za-z0-9_\-]{20,}"),
    re.compile(r"sb_publishable_[A-Za-z0-9_\-]{20,}"),
    re.compile(r"eyJ[A-Za-z0-9_\-\.]{40,}"),
]

MARKERS = {
    "sb_secret_": "sb_secret_PURGADA_EN_EL_HISTORIAL",
    "sb_publishable_": "sb_publishable_PURGADA_EN_EL_HISTORIAL",
}

BINARY_SUFFIXES = {
    ".png", ".jpg", ".jpeg", ".gif", ".ico", ".pdf", ".zip", ".gz",
    ".woff", ".woff2", ".ttf", ".eot", ".webp", ".mp4", ".mp3",
}


def looks_binary(data):
    if b"\x00" in data[:8000]:
        return True
    return False


def scrub_text(text):
    for pattern in PATTERNS:
        if pattern.pattern.startswith("eyJ"):
            text = pattern.sub("JWT_PURGADA_EN_EL_HISTORIAL", text)
            continue
        for prefix, marker in MARKERS.items():
            text = re.sub(prefix + r"[A-Za-z0-9_\-]{20,}", marker, text)
    return text


def main():
    # `git filter-branch --tree-filter` ejecuta este script con el directorio
    # de trabajo en el checkout temporal del commit, que es justo lo que hay
    # que sanear. Si no se pasa ruta, se opera sobre el directorio actual.
    root = sys.argv[1] if len(sys.argv) > 1 else os.getcwd()
    changed = 0

    for current, _dirs, files in os.walk(root):
        for name in files:
            path = os.path.join(current, name)
            if os.path.splitext(name)[1].lower() in BINARY_SUFFIXES:
                continue
            try:
                with open(path, "rb") as handle:
                    raw = handle.read()
            except (OSError, MemoryError):
                continue
            if looks_binary(raw):
                continue
            try:
                original = raw.decode("utf-8")
            except UnicodeDecodeError:
                continue
            cleaned = scrub_text(original)
            if cleaned != original:
                with open(path, "w", encoding="utf-8", newline="") as handle:
                    handle.write(cleaned)
                changed += 1

    # Se informa solo el numero de ficheros tocados: ningun valor de credencial.
    print(f"tree-filter: {changed} fichero(s) saneado(s)")


if __name__ == "__main__":
    main()
