import pymupdf
d=pymupdf.open(); pg=d.new_page(width=400,height=200)
f="C:/Windows/Fonts/arial.ttf"
pg.insert_font(fontname="F", fontfile=f)
# A: normal
pg.insert_text((20,40),"Texto condensado horizontalmente",fontname="F",fontsize=14)
# B: fs 14/0.6 with matrix 0.6
pg.insert_text((20,80),"Texto condensado horizontalmente",fontname="F",fontsize=14/0.6,morph=(pymupdf.Point(20,80),pymupdf.Matrix(0.6,1)))
# C: fs 14, matrix 0.6 x 1 written as explicit 6-tuple
pg.insert_text((20,120),"Texto condensado horizontalmente",fontname="F",fontsize=14,morph=(pymupdf.Point(20,120),pymupdf.Matrix(0.6,0,0,1,0,0)))
d.save("D:/replicapdf/backend/tests/_m.pdf"); d.close()
d=pymupdf.open("D:/replicapdf/backend/tests/_m.pdf")
for s in d[0].get_texttrace():
    print("size",round(s["size"],2),"bbox",[round(x,1) for x in s["bbox"]], "w",round(s["bbox"][2]-s["bbox"][0],1),"h",round(s["bbox"][3]-s["bbox"][1],1))
