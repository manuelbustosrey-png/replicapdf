from PIL import Image, ImageChops

a = Image.open("tests/_real_before.png").convert("RGB")
b = Image.open("tests/_real_after.png").convert("RGB")
diff = ImageChops.difference(a, b)
bbox = diff.getbbox()
print("size", a.size, "diff bbox", bbox)
# Área editada en puntos * 150/72
scale = 150 / 72
edit = (int(100 * scale), int(130 * scale), int(470 * scale), int(200 * scale))
print("edit area px", edit)
mask = Image.new("L", a.size, 255)
mask.paste(0, edit)
import numpy as np

d = np.asarray(diff).sum(axis=2)
m = np.asarray(mask) > 0
changed = int((d > 12)[m].sum())
total = int(m.sum())
print("changed outside edit:", changed, "of", total, f"({changed/total*100:.4f}%)")
ys, xs = np.where((d > 12) & m)
if len(xs):
    print("outside bbox", xs.min(), ys.min(), xs.max(), ys.max())
