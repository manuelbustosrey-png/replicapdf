import pymupdf

for path in ("D:/replicapdf/backend/tests/_uni.pdf", "D:/replicapdf/backend/tests/_probe4.pdf"):
    d = pymupdf.open(path)
    t = d[0].get_text("text")
    print(path)
    print(" ".join(f"U+{ord(c):04X}" for c in t.strip()))
    d.close()
