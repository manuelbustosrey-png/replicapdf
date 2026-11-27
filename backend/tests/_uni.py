import pymupdf

d = pymupdf.open()
p = d.new_page()
p.insert_text((50, 60), "Espa\u00f1ol \u20ac \u2014 \u041f\u0440\u0438\u0432\u0435\u0442 \u65e5\u672c\u8a9e", fontname="helv", fontsize=14)
d.save("D:/replicapdf/backend/tests/_uni.pdf")
d.close()
d = pymupdf.open("D:/replicapdf/backend/tests/_uni.pdf")
print(repr(d[0].get_text("text")))
d[0].get_pixmap(dpi=120).save("D:/replicapdf/backend/tests/_uni.png")
