"""Prepara un .env.local limpio para NEXUS NETWORK CRM.

Genera el fichero conservando los valores que ya funcionan (URL, publishable
key y APP_URL) y dejando SUPABASE_SECRET_KEY vacía, lista para que el
proprietario pegue la clave nueva que genera en el panel de Supabase.

El script nunca imprime el valor de ninguna credencial: solo nombres de
clave y longitudes.

Uso: python scripts/prepare_env_local.py
"""

import io
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV_PATH = os.path.join(ROOT, ".env.local")
BACKUP_PATH = os.path.join(ROOT, ".env.local.bak")

PRESERVE = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    "APP_URL",
]

TEMPLATE = """# NEXUS NETWORK CRM · variables de entorno locales
#
# Este fichero NO se versiona: esta excluido por .gitignore (.env.*).
# No lo subas al repositorio ni lo compartas.

# URL del proyecto Supabase
NEXT_PUBLIC_SUPABASE_URL={url}

# Clave pública (publishable). Se usa en el navegador junto con RLS.
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY={publishable}

# Clave de servidor (secret). EXCLUSIVAMENTE en el servidor: nunca con
# prefijo NEXT_PUBLIC_, nunca en el cliente.
#
# Pega aqui la clave nueva generada en el panel de Supabase:
#   Project Settings > API Keys > Secret keys > New secret key
#
# PENDIENTE: vacia. Hasta que la pegues, las migraciones nuevas no se pueden
# aplicar contra el servidor y las pruebas de RLS en vivo no pueden ejecutarse.
SUPABASE_SECRET_KEY=

# URL publica de la aplicacion (usada en redirecciones de autenticacion).
APP_URL={app_url}
"""


def read_values(path):
    values = {}
    with io.open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip()
    return values


def main():
    if not os.path.exists(ENV_PATH):
        raise SystemExit("No existe .env.local: nada que preparar.")

    values = read_values(ENV_PATH)

    missing = [key for key in PRESERVE if not values.get(key)]
    if missing:
        raise SystemExit(
            "El .env.local actual no tiene valor para: %s. "
            "Rellénalos antes de regenerarlo." % ", ".join(missing)
        )

    if os.path.exists(BACKUP_PATH):
        raise SystemExit("Ya existe .env.local.bak: revísalo antes de regenerar.")

    shutil.copy2(ENV_PATH, BACKUP_PATH)

    with io.open(ENV_PATH, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(
            TEMPLATE.format(
                url=values["NEXT_PUBLIC_SUPABASE_URL"],
                publishable=values["NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"],
                app_url=values.get("APP_URL", "http://localhost:3000"),
            )
        )

    print(".env.local regenerado.")
    print("Copia del anterior: .env.local.bak")
    print("Valores conservados:")
    for key in PRESERVE:
        print("  %s (%d caracteres)" % (key, len(values[key])))
    print("Pendiente de rellenar por el propietario:")
    print("  SUPABASE_SECRET_KEY")


if __name__ == "__main__":
    main()
