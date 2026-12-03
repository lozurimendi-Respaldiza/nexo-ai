"""Comprobacion del propio verificador: confirma que detecta los fallos que
declara detectar. Sin esto, un verificador que nunca encuentra problemas no
distingue 'todo correcto' de 'no mira nada'.

Uso: python scripts/selftest_check_migrations.py
"""

import importlib.util
import io
import os
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

spec = importlib.util.spec_from_file_location(
    "chk", os.path.join(HERE, "check_migrations.py")
)
chk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chk)

BROKEN = """
create policy "p1" on public.leads for select to authenticated using (true);
create or replace function private.demo() returns boolean
language sql as $$ select private.ghost() $$;
create or replace function private.riesgo() returns void
language plpgsql security definer as $$ begin end; $$;
"""


def main():
    failures = []

    tmp = tempfile.mkdtemp()
    broken_path = os.path.join(tmp, "20260101000000_broken.sql")
    with io.open(broken_path, "w", encoding="utf-8") as handle:
        handle.write(BROKEN)

    files = [broken_path]
    defined = chk.check_definitions(files)
    tables = chk.check_tables(files)

    calls = chk.check_calls(files, defined, tables)
    if not any("private.ghost" in problem for problem in calls):
        failures.append("no detecta llamadas a funciones no definidas")

    # Una referencia a una tabla no es una llamada a funcion: no debe alertar.
    table_path = os.path.join(tmp, "20260101000001_tabla.sql")
    with io.open(table_path, "w", encoding="utf-8") as handle:
        handle.write(
            "create table private.cajon (id uuid);\n"
            "insert into private.cajon (id) values ('x');\n"
            "drop function if exists private.cajon() cascade;\n"
        )
    table_files = [table_path]
    table_defined = chk.check_definitions(table_files)
    table_tables = chk.check_tables(table_files)
    table_calls = chk.check_calls(table_files, table_defined, table_tables)
    if table_calls:
        failures.append(
            "confunde referencias a tablas o 'drop function' con llamadas: %s"
            % "; ".join(table_calls)
        )

    rls = chk.check_rls(files)
    if not any("leads" in problem for problem in rls):
        failures.append("no detecta politicas sin RLS activo")

    definer = chk.check_security_definer(files)
    if not any("search_path" in problem for problem in definer):
        failures.append("no detecta security definer sin search_path seguro")

    unclosed = chk.check_dollar_quotes("roto.sql", "as $$ select 1")
    if not unclosed:
        failures.append("no detecta delimitadores $$ sin cerrar")

    # El repositorio real debe pasar limpio.
    repo_files = chk.collect_sql_files()
    repo_errors = []
    for path in repo_files:
        repo_errors.extend(chk.check_dollar_quotes(os.path.basename(path), chk.read(path)))
    repo_errors.extend(
        chk.check_calls(repo_files, chk.check_definitions(repo_files), chk.check_tables(repo_files))
    )
    repo_errors.extend(chk.check_rls(repo_files))
    repo_errors.extend(chk.check_security_definer(repo_files))

    if repo_errors:
        failures.append("el repositorio tiene %d problemas" % len(repo_errors))

    if failures:
        for failure in failures:
            print("FALLO: %s" % failure)
        return 1

    print("El verificador detecta correctamente los fallos declarados.")
    print("El repositorio pasa la comprobacion (%d ficheros, 0 problemas)." % len(repo_files))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
