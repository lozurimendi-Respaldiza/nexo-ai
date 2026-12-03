"""Barrido exhaustivo del historial de git en busca de credenciales.

Recorre todos los commits alcanzables y todos sus blobs, y lista los ficheros
que contienen algo con forma de credencial (secret key de Supabase, clave
publicable o JWT). No imprime ningun valor de credencial: solo la ruta, el
commit y la longitud.

Uso: python legacy/_temporal/sondas/scan_history_secrets.py
"""

import os
import re
import subprocess

ROOT = os.path.dirname(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
)

PATTERNS = [
    ("secret", re.compile(r"sb_secret_[A-Za-z0-9_\-]{20,}")),
    ("publishable", re.compile(r"sb_publishable_[A-Za-z0-9_\-]{20,}")),
    ("jwt", re.compile(r"eyJ[A-Za-z0-9_\-\.]{40,}")),
]

# Marcadores introducidos deliberadamente al purgar el historial: no son
# credenciales, asi que el barrido no debe senalarlos.
PLACEHOLDERS = {
    "sb_secret_PURGADA_EN_EL_HISTORIAL",
    "sb_publishable_PURGADA_EN_EL_HISTORIAL",
    "JWT_PURGADA_EN_EL_HISTORIAL",
}


def git(*args):
    return subprocess.run(
        ["git", "-C", ROOT, *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )


def main():
    commits = git("rev-list", "--all").stdout.split()
    print(f"Commits alcanzables: {len(commits)}")

    hits = {}
    for commit in commits:
        listing = git("ls-tree", "-r", commit).stdout
        for line in listing.splitlines():
            if not line.strip():
                continue
            meta, path = line.split("\t", 1)
            parts = meta.split()
            if len(parts) < 3 or parts[1] != "blob":
                continue
            blob = parts[2]
            content = git("cat-file", "blob", blob).stdout
            for label, pattern in PATTERNS:
                for match in pattern.findall(content):
                    if match in PLACEHOLDERS:
                        continue
                    hits.setdefault((path, label), set()).add((commit[:8], len(match)))

    if not hits:
        print("Sin credenciales en el historial.")
        return

    print(f"\nFicheros con credenciales ({len(hits)}):")
    for (path, label), found in sorted(hits.items()):
        commits_text = ", ".join(f"{c} ({n} car.)" for c, n in sorted(found))
        print(f"  [{label}] {path}")
        print(f"      commits: {commits_text}")


if __name__ == "__main__":
    main()
