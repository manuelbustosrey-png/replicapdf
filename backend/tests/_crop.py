import pymupdf

for tag, path in (("before", "tests/_real.pdf"), ("after", "tests/_real_edited.pdf")):
    doc = pymupdf.open(path)
    page = doc[0]
    clip = pymupdf.Rect(100, 130, 470, 200)
    page.get_pixmap(dpi=200, clip=clip).save(f"tests/_crop_{tag}.png")
    doc.close()
