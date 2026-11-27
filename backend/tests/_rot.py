import pymupdf
d=pymupdf.open(); pg=d.new_page(width=300,height=200)
pg.insert_text((20,40),"Hola rotado 123",fontname="hebo",fontsize=14)
pg.set_rotation(90)
d.save("D:/replicapdf/backend/tests/_rot.pdf"); d.close()
d=pymupdf.open("D:/replicapdf/backend/tests/_rot.pdf"); pg=d[0]
print("rect",pg.rect,"rot",pg.rotation,"mediabox",pg.mediabox,"cropbox",pg.cropbox)
for s in pg.get_texttrace():
    print("bbox",[round(x,1) for x in s["bbox"]],"origin",s["chars"][0][2])
# try edit in visual coords
tr=pg.get_texttrace()[0]
pg.add_redact_annot(pymupdf.Rect(tr["bbox"]),fill=None,cross_out=False)
pg.apply_redactions(images=0,graphics=0,text=0)
pg.insert_text(tr["chars"][0][2],"Hola rotado 999",fontname="hebo",fontsize=14)
d.save("D:/replicapdf/backend/tests/_rot2.pdf"); d.close()
d=pymupdf.open("D:/replicapdf/backend/tests/_rot2.pdf"); pg=d[0]
print("text",repr(pg.get_text("text")))
for s in pg.get_texttrace(): print("new bbox",[round(x,1) for x in s["bbox"]])
d[0].get_pixmap(dpi=100).save("D:/replicapdf/backend/tests/_rot2.png")
