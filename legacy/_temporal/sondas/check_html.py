import re
src=open("FASE-3-capa-de-datos.html",encoding="utf-8").read()
for tag in ["div","section","table","svg","script","style","g","tr","td","ol","li","p"]:
    o=len(re.findall(r"<%s[\s>]"%tag,src)); c=len(re.findall(r"</%s>"%tag,src))
    print(f"{tag}: abre {o} cierra {c} {'OK' if o==c else 'DESCUADRE'}")
print("scripts inline:", src.count("<script"), "| enlaces externos:", len(re.findall(r'src="http',src)))
