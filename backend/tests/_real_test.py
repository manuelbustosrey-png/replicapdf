import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pymupdf
from app.pdf_engine import apply_text_edits, open_document, page_spans, save_document

src = Path("tests/_real.pdf")
doc = open_document(src)
print("pages", doc.page_count, "meta", doc.metadata.get("title"))
spans = page_spans(doc[0])
print("spans", len(spans))
for s in spans[:12]:
    print(round(s["bbox"][0]), round(s["bbox"][1]), s["font"], s["size"], s["color"], s["editable"], repr(s["text"][:70]))

target = next(s for s in spans if "Attention" in s["text"] and s["size"] > 10)
print("\nTARGET", target)
new_text = "Atención Total 2026"
apply_text_edits(
    doc,
    0,
    [
        {
            "ids": target["ids"],
            "expected_text": target["text"],
            "text": new_text,
            "fit": "shrink",
            "align": "left",
        }
    ],
)
save_document(doc, Path("tests/_real_edited.pdf"))
doc.close()

before = open_document(src)[0].get_pixmap(dpi=150)
after = open_document(Path("tests/_real_edited.pdf"))[0].get_pixmap(dpi=150)
before.save("tests/_real_before.png")
after.save("tests/_real_after.png")
print("rendered", before.width, after.width)

d = open_document(Path("tests/_real_edited.pdf"))
print("result text contains new:", new_text in d[0].get_text("text"))
print("images", len(d[0].get_images(full=True)))
d.close()
