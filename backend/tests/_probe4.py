import pymupdf
d = pymupdf.open("D:/replicapdf/backend/tests/_probe3.pdf"); pg=d[0]
tr = pg.get_texttrace()[0]
info = d.extract_font(pg.get_fonts(full=True)[0][0])
open("D:/replicapdf/backend/tests/_f.ttf","wb").write(info[3])
pg.add_redact_annot(pymupdf.Rect(tr["bbox"]), fill=None, cross_out=False)
pg.apply_redactions(images=0, graphics=0, text=0)
pg.insert_font(fontname="RPF1", fontfile="D:/replicapdf/backend/tests/_f.ttf")
pg.insert_text((72,100), "Hola mundo con fuente embebida 2026", fontname="RPF1", fontsize=14, color=tr["color"])
pg.insert_text((72,140), "Texto condensado horizontalmente", fontname="RPF1", fontsize=14, color=(0,0,0), morph=(pymupdf.Point(72,140), pymupdf.Matrix(0.6,1)))
d.save("D:/replicapdf/backend/tests/_probe4.pdf", garbage=3, deflate=True); d.close()
d2=pymupdf.open("D:/replicapdf/backend/tests/_probe4.pdf"); pg2=d2[0]
print(pg2.get_text("text"))
for s in pg2.get_texttrace():
    print(repr(s["font"]), s["size"], [round(x,2) for x in s["bbox"]], "first origin", s["chars"][0][2])
d2[0].get_pixmap(dpi=110).save("D:/replicapdf/backend/tests/_probe4.png")
