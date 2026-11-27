"""Pruebas de fidelidad del motor: el PDF editado debe ser una réplica."""

from __future__ import annotations

import io
from pathlib import Path

import pymupdf
import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def make_pdf() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), "Informe Anual 2026", fontname="hebo", fontsize=24)
    page.insert_text((72, 140), "Este texto en negrita no debe cambiar.", fontname="hebo", fontsize=12)
    page.insert_text((72, 160), "Texto normal con numeros 12345.", fontname="tiro", fontsize=12)
    page.insert_text((72, 180), "Cursiva de prueba.", fontname="tiit", fontsize=12)
    pix = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 120, 80), 0)
    pix.clear_with(200)
    pix.set_rect(pix.irect, (30, 120, 200))
    page.insert_image(pymupdf.Rect(400, 300, 520, 380), pixmap=pix)
    page.draw_line((72, 190), (400, 190), color=(1, 0, 0), width=1.2)
    doc.set_metadata({"title": "Original", "author": "ReplicaPDF"})
    out = doc.tobytes()
    doc.close()
    return out


def upload(name: str, data: bytes, mime: str = "application/pdf") -> dict:
    res = client.post("/api/files", files={"file": (name, data, mime)})
    assert res.status_code == 200, res.text
    return res.json()


@pytest.fixture(scope="module")
def original() -> dict:
    return upload("informe.pdf", make_pdf())


def test_pdf_info_and_spans(original):
    info = client.get(f"/api/pdf/{original['id']}/info").json()
    assert info["pages"][0]["width"] == 595
    assert info["meta"]["pages"] == 1

    page = client.get(f"/api/pdf/{original['id']}/page/0").json()
    texts = [s["text"] for s in page["spans"]]
    assert any("Informe Anual 2026" in t for t in texts)
    assert page["has_text"] is True
    bold = next(s for s in page["spans"] if "negrita" in s["text"])
    assert bold["bold"] is True
    assert bold["editable"] is True


def test_edit_preserves_everything(original):
    page = client.get(f"/api/pdf/{original['id']}/page/0").json()
    target = next(s for s in page["spans"] if "negrita" in s["text"])

    res = client.post(
        f"/api/pdf/{original['id']}/edit",
        json={
            "edits": [
                {
                    "page": 0,
                    "ids": target["ids"],
                    "expected_text": target["text"],
                    "text": "Texto editado en negrita y limpio.",
                    "fit": "shrink",
                }
            ]
        },
    )
    assert res.status_code == 200, res.text
    edited = res.json()
    assert edited["version"] == 2
    assert edited["edited"] == 1

    data = client.get(f"/api/files/{edited['id']}/content").content
    doc = pymupdf.open(stream=data, filetype="pdf")
    page2 = doc[0]
    text = page2.get_text("text")
    assert "Texto editado en negrita y limpio." in text
    assert "no debe cambiar" not in text
    assert "Informe Anual 2026" in text
    assert "Cursiva de prueba." in text

    # Imágenes y vectores intactos.
    assert len(page2.get_images(full=True)) == 1
    assert len(page2.get_drawings()) == 1
    # Tamaño y metadatos intactos.
    assert round(page2.rect.width) == 595 and round(page2.rect.height) == 842
    assert doc.metadata.get("title") == "Original"

    # Estilo y línea base del texto editado.
    spans = [
        span
        for block in page2.get_text("dict")["blocks"]
        for line in block.get("lines", [])
        for span in line["spans"]
    ]
    span = next(s for s in spans if "editado" in s["text"])
    assert "Bold" in span["font"]
    assert abs(span["size"] - 12) < 0.1
    assert abs(span["bbox"][3] - 143.68) < 1.5  # misma línea base aproximada

    doc.close()


def test_span_mismatch_is_rejected(original):
    page = client.get(f"/api/pdf/{original['id']}/page/0").json()
    target = page["spans"][0]
    res = client.post(
        f"/api/pdf/{original['id']}/edit",
        json={
            "edits": [
                {
                    "page": 0,
                    "ids": target["ids"],
                    "expected_text": "texto que no es",
                    "text": "x",
                }
            ]
        },
    )
    assert res.status_code == 409


def test_versions_and_restore(original):
    versions = client.get(f"/api/files/{original['id']}/versions").json()["versions"]
    assert len(versions) >= 2
    old = versions[-1]
    restored = client.post(f"/api/files/{old['id']}/restore").json()
    assert restored["version"] > versions[0]["version"]
    assert restored["note"].startswith("Restaurado")


def test_page_rotation_and_extract(original):
    rotated = client.post(
        f"/api/pdf/{original['id']}/pages",
        json={"action": "rotate", "page": 0, "delta": 90},
    ).json()
    doc = pymupdf.open(stream=client.get(f"/api/files/{rotated['id']}/content").content, filetype="pdf")
    assert doc[0].rotation == 90
    doc.close()

    extracted = client.post(
        f"/api/pdf/{original['id']}/pages",
        json={"action": "extract", "pages": [0]},
    ).json()
    assert extracted["kind"] == "pdf"
    assert extracted["meta"]["pages"] == 1


def test_text_file_editing():
    rec = upload("notas.txt", "hola mundo\n".encode(), "text/plain")
    res = client.put(f"/api/files/{rec['id']}/text", json={"text": "hola replicapdf\n"})
    assert res.status_code == 200
    new = res.json()
    content = client.get(f"/api/files/{new['id']}/content").content.decode()
    assert content == "hola replicapdf\n"


def test_image_transform():
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (40, 20), (255, 0, 0)).save(buf, format="PNG")
    rec = upload("foto.png", buf.getvalue(), "image/png")
    res = client.post(f"/api/files/{rec['id']}/image", json={"rotate": 90})
    assert res.status_code == 200
    new = res.json()
    data = client.get(f"/api/files/{new['id']}/content").content
    with Image.open(io.BytesIO(data)) as img:
        assert img.size == (20, 40)


def test_merge(original):
    second = upload("otro.pdf", make_pdf())
    res = client.post("/api/pdf/merge", json={"ids": [original["id"], second["id"]]})
    assert res.status_code == 200
    merged = res.json()
    assert merged["meta"]["pages"] == 2


def test_delete_root(original):
    res = client.delete(f"/api/files/{original['id']}")
    assert res.status_code == 200
    assert client.get(f"/api/files/{original['id']}").status_code == 404
