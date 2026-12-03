"""Comprobacion de integridad de los entregables visuales de NEXUS NETWORK CRM.

Verifica que cada HTML este bien formado, que no queden etiquetas abiertas y que
todas las referencias locales (src/hhref) apunten a ficheros que existen.
"""

import glob
import os
import re
from html.parser import HTMLParser

VOID = {
    "meta", "link", "br", "hr", "img", "input", "path", "rect", "circle",
    "use", "stop", "polygon", "line", "ellipse", "polyline", "area", "source",
}


class Structure(HTMLParser):
    def __init__(self):
        super().__init__()
        self.stack = []
        self.errors = []

    def handle_starttag(self, tag, attrs):
        if tag not in VOID:
            self.stack.append((tag, self.getpos()))

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if not self.stack:
            self.errors.append(("cierre huerfano", tag, self.getpos()))
            return
        top = self.stack.pop()
        if top[0] != tag:
            self.errors.append(("desajuste", top[0], "cerrado por", tag, self.getpos()))


for path in sorted(glob.glob("FASE-*.html")) + sorted(glob.glob("ENTREGABLES.html")):
    with open(path, encoding="utf-8") as handle:
        source = handle.read()

    parser = Structure()
    parser.feed(source)

    refs = re.findall(r'(?:src|href)="([^"]+)"', source)
    locales = [r for r in refs if not r.startswith("#") and not r.startswith("http")]
    rotas = [r for r in locales if not os.path.exists(r)]

    problemas = []
    if parser.errors:
        problemas.append(f"errores={len(parser.errors)} {parser.errors[:3]}")
    if parser.stack:
        problemas.append(f"sin_cerrar={[s[0] for s in parser.stack]}")
    if rotas:
        problemas.append(f"refs_rotoas={rotas}")

    estado = "OK" if not problemas else "REVISAR"
    print(f"{path:36s} {estado:8s} {' | '.join(problemas) if problemas else ''}")
