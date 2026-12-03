import re
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "FASE-4-cierre-nucleo-crm.html"
src = open(path, encoding="utf-8").read()

for tag in ["div", "section", "table", "svg", "script", "style", "tr", "td", "th", "ol", "li", "p", "span", "button"]:
    opening = len(re.findall(r"<%s[\s>]" % tag, src))
    closing = len(re.findall(r"</%s>" % tag, src))
    state = "OK" if opening == closing else "DESCUADRE"
    print(f"{tag}: abre {opening} cierra {closing} {state}")

local = [ref for ref in re.findall(r'src="([^"]+)"', src) if not ref.startswith("http")]
print("scripts inline:", src.count("<script"))
print("referencias locales:", local if local else "ninguna")
print("bytes:", len(src.encode("utf-8")))
