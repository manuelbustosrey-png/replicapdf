import pymupdf, json, os
p = pymupdf.open()
page = p.new_page(width=595, height=842)
page.insert_text((72,100), "Informe Anual 2026", fontname="hebo", fontsize=24, color=(0.1,0.1,0.2))
page.insert_text((72,140), "Este es un texto en negrita que no debe cambiar.", fontname="hebo", fontsize=12)
page.insert_text((72,160), "Texto normal con numeros 12345 y simbolos %$#.", fontname="tiro", fontsize=12)
page.insert_text((72,180), "Cursiva de prueba para el editor.", fontname="tiit", fontsize=12)
# image
pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0,0,120,80), 0)
pix.clear_with(200)
pix.set_rect(pix.irect, (30,120,200))
page.insert_image(pymupdf.Rect(400, 300, 520, 380), pixmap=pix)
page.draw_line((72, 190), (400, 190), color=(1,0,0), width=1.2)
p.save("D:/replicapdf/backend/tests/_probe.pdf")
p.close()

d = pymupdf.open("D:/replicapdf/backend/tests/_probe.pdf")
pg = d[0]
tr = pg.get_texttrace()
print("TRACE COUNT", len(tr))
for s in tr[:4]:
    print({k:(v if k!="chars" else f"<{len(v)} chars>") for k,v in s.items()})
print("DICT:")
dd = pg.get_text("dict")
for b in dd["blocks"]:
    for l in b.get("lines",[]):
        for s in l["spans"]:
            print(repr(s["text"]), s["font"], s["size"], s["flags"], s["color"], [round(x,2) for x in s["bbox"]], [round(x,2) for x in s["origin"]])
print("FONTS:", pg.get_fonts(full=True))
print("CONTENTS:", pg.get_contents())
