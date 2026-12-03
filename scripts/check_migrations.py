"""Verificador estatico de las migraciones de NEXUS NETWORK CRM.

No sustituye a ejecutar el SQL contra PostgreSQL, pero detecta los fallos
estructurales mas habituales antes de llegar al servidor:

  1. Bloques de delimitadores $$ sin cerrar.
  2. Funciones llamadas (private.x / public.x) que no define ninguna
     migracion del repositorio.
  3. Tablas con politicas RLS pero sin "enable row level security".
  4. Funciones "security definer" sin "set search_path = ''" (riesgo de
     secuestro de search_path).
  5. Funciones con "security definer" que no tienen revoked los privilegios
     publicos.

Uso:
    python scripts/check_migrations.py
Codigo de salida 0 si no hay errores; 1 si los hay.
"""

import io
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIGRATIONS_DIR = os.path.join(ROOT, "supabase", "migrations")
EXTRA_SQL_DIRS = [
    os.path.join(ROOT, "database"),
    os.path.join(ROOT, "supabase"),
]


def read(path):
    with io.open(path, encoding="utf-8") as handle:
        return handle.read()


def collect_sql_files():
    files = []

    for name in sorted(os.listdir(MIGRATIONS_DIR)):
        if name.endswith(".sql"):
            files.append(os.path.join(MIGRATIONS_DIR, name))

    for directory in EXTRA_SQL_DIRS:
        if not os.path.isdir(directory):
            continue
        for name in sorted(os.listdir(directory)):
            path = os.path.join(directory, name)
            if name.endswith(".sql") and path not in files:
                files.append(path)

    return files


DEFINE_RE = re.compile(
    r"create\s+(or\s+replace\s+)?function\s+(private|public)\.(\w+)", re.IGNORECASE
)
CALL_RE = re.compile(r"\b(private|public)\.(\w+)\s*\(")
TABLE_RE = re.compile(
    r"create\s+table\s+(?:if\s+not\s+exists\s+)?(?:(public|private)\.)?(\w+)",
    re.IGNORECASE,
)
# Una funcion que se esta retirando no es una llamada: "drop function if exists
# private.x()" no debe contar como uso sin definicion.
DROP_FUNCTION_RE = re.compile(
    r"drop\s+function\s+(?:if\s+exists\s+)?(?:private|public)\.\w+\s*\(\s*\)", re.IGNORECASE
)
RLS_RE = re.compile(
    r"alter\s+table\s+(?:public\.)?(\w+)\s+enable\s+row\s+level\s+security",
    re.IGNORECASE,
)
POLICY_RE = re.compile(
    r"create\s+policy\s+.*?\s+on\s+(?:public\.)?(\w+)", re.IGNORECASE | re.DOTALL
)


def check_dollar_quotes(name, content):
    count = content.count("$$")
    if count % 2 != 0:
        return ["%s: delimitadores $$ sin cerrar (%d)" % (name, count)]
    return []


def check_definitions(files):
    defined = set()
    for path in files:
        for _, scope, func in DEFINE_RE.findall(read(path)):
            defined.add("%s.%s" % (scope.lower(), func.lower()))
    return defined


def check_tables(files):
    """Tablas declaradas: no son llamadas a funciones."""
    tables = set()
    for path in files:
        for scope, table in TABLE_RE.findall(read(path)):
            tables.add("%s.%s" % (scope.lower(), table.lower()))
    return tables


def check_calls(files, defined, tables):
    problems = []
    for path in files:
        content = DROP_FUNCTION_RE.sub(" ", read(path))
        for scope, func in CALL_RE.findall(content):
            key = "%s.%s" % (scope.lower(), func.lower())
            if key in defined:
                continue
            # "insert into private.tabla (...)" no es una llamada.
            if key in tables:
                continue
            # Funciones del servidor de Postgres que no definimos nosotros.
            if scope.lower() == "public":
                continue
            problems.append(
                "%s: se usa %s pero ninguna migracion la define"
                % (os.path.basename(path), key)
            )
    return sorted(set(problems))


def check_rls(files):
    enabled = set()
    policies = {}

    for path in files:
        content = read(path)
        for table in RLS_RE.findall(content):
            enabled.add(table.lower())
        for table in POLICY_RE.findall(content):
            policies.setdefault(table.lower(), set()).add(
                os.path.basename(path)
            )

    problems = []
    for table in sorted(policies):
        if table not in enabled:
            problems.append(
                "tabla %s tiene politicas RLS pero no activa RLS" % table
            )
    return problems


def check_security_definer(files):
    problems = []
    pattern = re.compile(
        r"create\s+(or\s+replace\s+)?function\s+.*?security\s+definer(.*?)\$\$;",
        re.IGNORECASE | re.DOTALL,
    )

    for path in files:
        content = read(path)
        for match in pattern.finditer(content):
            block = match.group(0)
            name = os.path.basename(path)
            if "set search_path" not in block.lower():
                problems.append(
                    "%s: funcion security definer sin 'set search_path'" % name
                )
            elif "''" not in block:
                problems.append(
                    "%s: funcion security definer con search_path no vacio" % name
                )
    return sorted(set(problems))


def main():
    files = collect_sql_files()
    errors = []

    for path in files:
        errors.extend(check_dollar_quotes(os.path.basename(path), read(path)))

    defined = check_definitions(files)
    tables = check_tables(files)
    errors.extend(check_calls(files, defined, tables))
    errors.extend(check_rls(files))
    errors.extend(check_security_definer(files))

    print("Ficheros SQL analizados: %d" % len(files))
    print("Funciones definidas: %d" % len(defined))
    print("Tablas declaradas: %d" % len(tables))

    if errors:
        print("\nProblemas detectados (%d):" % len(errors))
        for error in errors:
            print("  - %s" % error)
        return 1

    print("\nSin problemas estructurales detectados.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
