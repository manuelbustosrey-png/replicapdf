import pymupdf, os
# create PDF with embedded TTF
src = "C:/Windows/Fonts/arial.ttf"
print("exists", os.path.exists(src))
d = pymupdf.open(); pg = d.new_page()
pg.insert_text((72,100), "Hola mundo con fuente embebida 2026", fontname="ArialX", fontfile=src, fontsize=14)
d.save("D:/replicapdf/backend/tests/_probe3.pdf"); d.close()
d = pymupdf.open("D:/replicapdf/backend/tests/_probe3.pdf"); pg=d[0]
print(pg.get_fonts(full=True))
for f in pg.get_fonts(full=True):
    xref=f[0]
    info = d.extract_font(xref)
    print("extract", info[0], info[1], info[2], "buflen", len(info[3]) if info[3] else 0)
    if info[3]:
        ft = pymupdf.Font(fontbuffer=info[3])
        print("  name", ft.name, "glyphs", ft.glyph_count, "has ñ", ft.has_glyph(ord("ñ")), "has €", ft.has_glyph(ord("€")))
        print("  len", ft.text_length("Hola mundo", fontsize=14))
