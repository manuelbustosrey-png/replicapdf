import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pymupdf

doc = pymupdf.open("tests/_real.pdf")
page = doc[0]
for span in page.get_texttrace():
    text = "".join(chr(c[0]) for c in span["chars"])
    if "Attention" in text or "Shazeer" in text:
        print("SPAN", repr(text), "spacewidth", span.get("spacewidth"), "size", span["size"])
        prev = None
        for c in span["chars"]:
            r = pymupdf.Rect(c[3])
            gap = None if prev is None else round(r.x0 - prev.x1, 2)
            print("  ", repr(chr(c[0])), "x0", round(r.x0, 2), "x1", round(r.x1, 2), "gap", gap)
            prev = r
        print("---")
