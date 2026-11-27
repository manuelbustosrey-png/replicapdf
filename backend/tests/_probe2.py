import pymupdf
d = pymupdf.open("D:/replicapdf/backend/tests/_probe.pdf")
pg = d[0]
tr = pg.get_texttrace()
t = tr[1]
r = pymupdf.Rect(t["bbox"])
pg.add_redact_annot(r, fill=None, cross_out=False)
pg.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE, text=pymupdf.PDF_REDACT_TEXT_REMOVE)
print("after text:", repr(pg.get_text("text")))
print("images:", len(pg.get_images(full=True)), "drawings:", len(pg.get_drawings()))
pg.insert_text(t["chars"][0]["origin"], "Texto editado en negrita", fontname="hebo", fontsize=12, color=t["color"])
d.save("D:/replicapdf/backend/tests/_probe2.pdf", garbage=3, deflate=True)
d.close()
d2 = pymupdf.open("D:/replicapdf/backend/tests/_probe2.pdf")
print("--- result ---")
print(d2[0].get_text("text"))
for s in d2[0].get_text("dict")["blocks"][0]["lines"][1]["spans"]:
    print(repr(s["text"]), s["font"], s["size"], s["color"], [round(x,2) for x in s["bbox"]])
print("imgs", len(d2[0].get_images(full=True)), "draw", len(d2[0].get_drawings()))
