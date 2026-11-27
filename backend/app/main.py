"""API HTTP de ReplicaPDF."""

from __future__ import annotations

import json
import re
import shutil
import uuid
from pathlib import Path
from typing import Any, Literal

import pymupdf
from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import db
from .config import (
    APK_URL,
    CORS_ORIGINS,
    DATA_DIR,
    FILES_DIR,
    GITHUB_REPO,
    MAX_UPLOAD_BYTES,
    MAX_UPLOAD_MB,
    STATIC_DIR,
    TMP_DIR,
)
from .files import (
    extension_of,
    guess_mime,
    image_meta,
    kind_of,
    read_text_file,
    transform_image,
)
from .pdf_engine import (
    PdfError,
    SpanMismatch,
    apply_text_edits,
    delete_page,
    document_has_text,
    extract_pages,
    merge_documents,
    move_page,
    open_document,
    page_background,
    page_info,
    page_spans,
    rotate_page,
    save_document,
)
from .version import APP_NAME, APP_VERSION

_ID_RE = re.compile(r"^[a-f0-9]{32}$")

app = FastAPI(title=APP_NAME, version=APP_VERSION, docs_url="/api/docs", openapi_url="/api/openapi.json")

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition", "Content-Range", "Accept-Ranges"],
)

db.init()


# ---------------------------------------------------------------------------
# Esquemas
# ---------------------------------------------------------------------------


class TextEdit(BaseModel):
    page: int = Field(ge=0)
    ids: list[int] = Field(min_length=1)
    expected_text: str = ""
    text: str = ""
    fit: Literal["none", "shrink", "condense"] = "shrink"
    align: Literal["left", "center", "right"] = "left"


class EditRequest(BaseModel):
    edits: list[TextEdit] = Field(min_length=1)


class PageAction(BaseModel):
    action: Literal["rotate", "delete", "move", "extract", "reorder"]
    page: int | None = None
    delta: int | None = None
    from_page: int | None = None
    to_page: int | None = None
    pages: list[int] | None = None
    order: list[int] | None = None


class MergeRequest(BaseModel):
    ids: list[str] = Field(min_length=2)
    name: str | None = None


class TextRequest(BaseModel):
    text: str


class ImageRequest(BaseModel):
    rotate: int = 0
    flip: Literal["h", "v"] | None = None


class RenameRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)


# ---------------------------------------------------------------------------
# Utilidades internas
# ---------------------------------------------------------------------------


def _file_or_404(file_id: str) -> dict[str, Any]:
    if not _ID_RE.match(file_id or ""):
        raise HTTPException(404, "Archivo no encontrado")
    rec = db.get_file(file_id)
    if not rec:
        raise HTTPException(404, "Archivo no encontrado")
    return rec


def _serialize(rec: dict[str, Any], *, versions: int | None = None) -> dict[str, Any]:
    return {
        "id": rec["id"],
        "root_id": rec["root_id"],
        "version": rec["version"],
        "current": rec["current"],
        "name": rec["name"],
        "ext": rec["ext"],
        "mime": rec["mime"],
        "kind": rec["kind"],
        "size": rec["size"],
        "created_at": rec["created_at"],
        "updated_at": rec["updated_at"],
        "origin": rec["origin"],
        "note": rec["note"],
        "meta": rec["meta"],
        "versions": versions,
        "content_url": f"/api/files/{rec['id']}/content",
        "download_url": f"/api/files/{rec['id']}/download",
    }


def _safe_name(name: str, fallback: str = "archivo") -> str:
    name = Path((name or "").replace("\\", "/")).name.strip()
    name = re.sub(r"[\x00-\x1f<>:\"|?*]", "", name).strip(" .")
    if not name:
        name = fallback
    return name[:180]


def _new_file_path(ext: str) -> tuple[str, Path]:
    file_id = uuid.uuid4().hex
    suffix = f".{ext}" if ext else ""
    return file_id, FILES_DIR / f"{file_id}{suffix}"


def _pdf_meta(path: Path) -> dict[str, Any]:
    with open_document(path) as doc:
        if doc.needs_pass:
            doc.authenticate("")
        if doc.needs_pass:
            raise PdfError("El PDF está protegido con contraseña y no se puede editar.", 422)
        meta = {
            "pages": doc.page_count,
            "title": (doc.metadata or {}).get("title") or "",
            "author": (doc.metadata or {}).get("author") or "",
        }
        try:
            meta["has_text"] = document_has_text(doc)
        except Exception:
            meta["has_text"] = True
        return meta


def _save_new_version(
    *,
    src: dict[str, Any],
    doc: pymupdf.Document | None = None,
    data: bytes | None = None,
    name: str | None = None,
    ext: str | None = None,
    mime: str | None = None,
    kind: str | None = None,
    origin: str,
    note: str,
    meta: dict[str, Any] | None = None,
) -> dict[str, Any]:
    final_ext = (ext if ext is not None else src["ext"]) or ""
    file_id, path = _new_file_path(final_ext)
    if doc is not None:
        save_document(doc, path)
    elif data is not None:
        path.write_bytes(data)
    else:
        raise ValueError("Nada que guardar")

    merged_meta = dict(src.get("meta") or {})
    merged_meta.update(meta or {})
    merged_meta["size"] = path.stat().st_size
    if final_ext == "pdf":
        try:
            merged_meta.update(_pdf_meta(path))
        except PdfError:
            pass

    rec = db.create_file(
        file_id=file_id,
        root_id=src["root_id"],
        name=name or src["name"],
        ext=final_ext,
        mime=mime or src["mime"],
        kind=kind or src["kind"],
        size=path.stat().st_size,
        path=path,
        origin=origin,
        note=note,
        meta=merged_meta,
    )
    return _serialize(rec)


# ---------------------------------------------------------------------------
# Salud y actualizaciones
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "name": APP_NAME, "version": APP_VERSION}


@app.get("/api/version")
def version_info() -> dict[str, Any]:
    payload: dict[str, Any] = {
        "name": APP_NAME,
        "version": APP_VERSION,
        "apk_url": APK_URL,
        "github_repo": GITHUB_REPO,
        "notes": "",
        "mandatory": False,
    }
    update_file = DATA_DIR / "update.json"
    if update_file.exists():
        try:
            data = json.loads(update_file.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                payload.update({k: v for k, v in data.items() if k in payload})
        except (OSError, ValueError):
            pass
    return payload


@app.get("/api/stats")
def stats() -> dict[str, Any]:
    return db.stats()


# ---------------------------------------------------------------------------
# Archivos
# ---------------------------------------------------------------------------


@app.post("/api/files")
def upload_file(file: UploadFile = File(...)) -> dict[str, Any]:
    original = _safe_name(file.filename or "archivo")
    ext = extension_of(original)
    mime = guess_mime(original, file.content_type)
    kind = kind_of(original, mime)

    file_id, path = _new_file_path(ext)
    size = 0
    try:
        with path.open("wb") as out:
            while True:
                chunk = file.file.read(1024 * 1024)
                if not chunk:
                    break
                size += len(chunk)
                if size > MAX_UPLOAD_BYTES:
                    raise HTTPException(
                        413, f"El archivo supera el límite de {MAX_UPLOAD_MB} MB."
                    )
                out.write(chunk)
    except HTTPException:
        path.unlink(missing_ok=True)
        raise
    except Exception as exc:
        path.unlink(missing_ok=True)
        raise HTTPException(500, f"No se pudo guardar el archivo: {exc}") from exc
    finally:
        file.file.close()

    if size == 0:
        path.unlink(missing_ok=True)
        raise HTTPException(400, "El archivo está vacío.")

    meta: dict[str, Any] = {"size": size}
    if kind == "pdf":
        try:
            meta.update(_pdf_meta(path))
        except PdfError as exc:
            path.unlink(missing_ok=True)
            raise HTTPException(exc.status, exc.message) from exc
    elif kind == "image":
        meta.update(image_meta(path))

    rec = db.create_file(
        file_id=file_id,
        name=original,
        ext=ext,
        mime=mime,
        kind=kind,
        size=size,
        path=path,
        origin="upload",
        note="Subido",
        meta=meta,
    )
    return _serialize(rec, versions=1)


@app.get("/api/files")
def list_files() -> dict[str, Any]:
    items = []
    for rec in db.list_files():
        versions = db.list_versions(rec["root_id"])
        items.append(_serialize(rec, versions=len(versions)))
    return {"files": items, "stats": db.stats()}


@app.get("/api/files/{file_id}")
def get_file(file_id: str) -> dict[str, Any]:
    rec = _file_or_404(file_id)
    versions = db.list_versions(rec["root_id"])
    return _serialize(rec, versions=len(versions))


def _content_response(rec: dict[str, Any], *, download: bool) -> FileResponse:
    path = Path(rec["path"])
    if not path.exists():
        raise HTTPException(410, "El archivo ya no está disponible")
    headers = {"Cache-Control": "no-store"}
    return FileResponse(
        path,
        media_type=rec["mime"],
        filename=rec["name"] if download else None,
        content_disposition_type="attachment" if download else "inline",
        headers=headers,
    )


@app.get("/api/files/{file_id}/content")
def file_content(file_id: str) -> FileResponse:
    return _content_response(_file_or_404(file_id), download=False)


@app.get("/api/files/{file_id}/download")
def file_download(file_id: str) -> FileResponse:
    return _content_response(_file_or_404(file_id), download=True)


@app.get("/api/files/{file_id}/versions")
def file_versions(file_id: str) -> dict[str, Any]:
    rec = _file_or_404(file_id)
    versions = [_serialize(v) for v in db.list_versions(rec["root_id"])]
    return {"versions": versions, "current_id": rec["id"] if rec["current"] else versions[0]["id"]}


@app.post("/api/files/{file_id}/restore")
def restore_version(file_id: str) -> dict[str, Any]:
    src = _file_or_404(file_id)
    source_path = Path(src["path"])
    if not source_path.exists():
        raise HTTPException(410, "La versión original ya no está disponible")
    data = source_path.read_bytes()
    return _save_new_version(
        src=src,
        data=data,
        origin="restore",
        note=f"Restaurado desde la versión {src['version']}",
    )


@app.patch("/api/files/{file_id}")
def rename_file(file_id: str, body: RenameRequest) -> dict[str, Any]:
    rec = _file_or_404(file_id)
    name = _safe_name(body.name, fallback=rec["name"])
    db.rename_file(rec["id"], name)
    return _serialize(db.get_file(rec["id"]))


@app.delete("/api/files/{file_id}")
def delete_file_route(file_id: str) -> dict[str, Any]:
    rec = _file_or_404(file_id)
    paths = db.delete_root(rec["root_id"])
    for raw in paths:
        try:
            Path(raw).unlink(missing_ok=True)
        except OSError:
            pass
    return {"ok": True, "deleted": rec["root_id"]}


# ---------------------------------------------------------------------------
# PDF
# ---------------------------------------------------------------------------


def _pdf_or_404(file_id: str) -> dict[str, Any]:
    rec = _file_or_404(file_id)
    if rec["kind"] != "pdf":
        raise HTTPException(400, "El archivo no es un PDF")
    return rec


@app.get("/api/pdf/{file_id}/info")
def pdf_info(file_id: str) -> dict[str, Any]:
    rec = _pdf_or_404(file_id)
    with open_document(Path(rec["path"])) as doc:
        if doc.needs_pass:
            doc.authenticate("")
        if doc.needs_pass:
            raise HTTPException(422, "El PDF está protegido con contraseña.")
        pages = page_info(doc)
        meta = dict(rec.get("meta") or {})
        meta.update({"pages": doc.page_count})
        return {"file": _serialize(rec), "pages": pages, "meta": meta}


@app.get("/api/pdf/{file_id}/page/{page_number}")
def pdf_page(file_id: str, page_number: int) -> dict[str, Any]:
    rec = _pdf_or_404(file_id)
    with open_document(Path(rec["path"])) as doc:
        if doc.needs_pass:
            doc.authenticate("")
        if doc.needs_pass:
            raise HTTPException(422, "El PDF está protegido con contraseña.")
        if page_number < 0 or page_number >= doc.page_count:
            raise HTTPException(404, "Página fuera de rango")
        page = doc[page_number]
        spans = page_spans(page)
        return {
            "index": page_number,
            "width": round(page.rect.width, 2),
            "height": round(page.rect.height, 2),
            "rotation": int(page.rotation),
            "label": page.get_label() or str(page_number + 1),
            "background": page_background(page),
            "spans": spans,
            "has_text": bool(spans),
        }


@app.post("/api/pdf/{file_id}/edit")
def pdf_edit(file_id: str, body: EditRequest) -> dict[str, Any]:
    """Aplica todos los cambios pendientes y genera UNA sola versión nueva."""
    rec = _pdf_or_404(file_id)
    path = Path(rec["path"])
    grouped: dict[int, list[dict[str, Any]]] = {}
    for edit in body.edits:
        grouped.setdefault(int(edit.page), []).append(edit.model_dump())

    with open_document(path) as doc:
        if doc.needs_pass:
            doc.authenticate("")
        if doc.needs_pass:
            raise HTTPException(422, "El PDF está protegido con contraseña.")

        warnings: list[str] = []
        edited = 0
        for page_number in sorted(grouped):
            if page_number >= doc.page_count:
                raise HTTPException(404, "Página fuera de rango")
            result = apply_text_edits(doc, page_number, grouped[page_number])
            warnings.extend(result["warnings"])
            edited += result["edited"]

        pages_label = ", ".join(str(p + 1) for p in sorted(grouped))
        out = _save_new_version(
            src=rec,
            doc=doc,
            origin="edit",
            note=f"Texto editado · pág. {pages_label}",
            meta={"pages": doc.page_count},
        )
        out["warnings"] = warnings
        out["edited"] = edited
        return out


@app.post("/api/pdf/{file_id}/pages")
def pdf_pages(file_id: str, body: PageAction) -> dict[str, Any]:
    rec = _pdf_or_404(file_id)
    path = Path(rec["path"])
    with open_document(path) as doc:
        if doc.needs_pass:
            doc.authenticate("")
        if doc.needs_pass:
            raise HTTPException(422, "El PDF está protegido con contraseña.")

        note = ""
        if body.action == "rotate":
            if body.page is None:
                raise HTTPException(400, "Falta la página")
            rotate_page(doc, body.page, body.delta or 90)
            note = f"Página {body.page + 1} rotada"
        elif body.action == "delete":
            if body.page is None:
                raise HTTPException(400, "Falta la página")
            delete_page(doc, body.page)
            note = f"Página {body.page + 1} eliminada"
        elif body.action == "move":
            if body.from_page is None or body.to_page is None:
                raise HTTPException(400, "Faltan las páginas de origen y destino")
            move_page(doc, body.from_page, body.to_page)
            note = "Páginas reordenadas"
        elif body.action == "reorder":
            if not body.order:
                raise HTTPException(400, "Falta el nuevo orden")
            if sorted(body.order) != list(range(doc.page_count)):
                raise HTTPException(400, "El orden debe incluir todas las páginas")
            doc.select(body.order)
            note = "Páginas reordenadas"
        elif body.action == "extract":
            if not body.pages:
                raise HTTPException(400, "Selecciona al menos una página")
            out_doc = extract_pages(doc, body.pages)
            stem = Path(rec["name"]).stem
            ext = "pdf"
            new_id, new_path = _new_file_path(ext)
            save_document(out_doc, new_path)
            out_doc.close()
            new_rec = db.create_file(
                file_id=new_id,
                name=f"{stem} (páginas).pdf",
                ext=ext,
                mime="application/pdf",
                kind="pdf",
                size=new_path.stat().st_size,
                path=new_path,
                origin="extract",
                note=f"Extraído de {rec['name']}",
                meta=_pdf_meta(new_path),
            )
            return _serialize(new_rec, versions=1)
        else:
            raise HTTPException(400, "Acción no soportada")

        out = _save_new_version(src=rec, doc=doc, origin="pages", note=note)
        return out


@app.post("/api/pdf/merge")
def pdf_merge(body: MergeRequest) -> dict[str, Any]:
    recs = [_pdf_or_404(file_id) for file_id in body.ids]
    paths = [Path(rec["path"]) for rec in recs]
    merged = merge_documents(paths)
    name = _safe_name(body.name or "Documento combinado.pdf")
    if not name.lower().endswith(".pdf"):
        name += ".pdf"
    file_id, path = _new_file_path("pdf")
    save_document(merged, path)
    merged.close()
    rec = db.create_file(
        file_id=file_id,
        name=name,
        ext="pdf",
        mime="application/pdf",
        kind="pdf",
        size=path.stat().st_size,
        path=path,
        origin="merge",
        note=f"Combinado de {len(paths)} PDF",
        meta=_pdf_meta(path),
    )
    return _serialize(rec, versions=1)


# ---------------------------------------------------------------------------
# Texto e imágenes
# ---------------------------------------------------------------------------


@app.get("/api/files/{file_id}/text")
def get_text(file_id: str) -> dict[str, Any]:
    rec = _file_or_404(file_id)
    if rec["kind"] != "text":
        raise HTTPException(400, "El archivo no es de texto")
    try:
        text, truncated = read_text_file(Path(rec["path"]))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"text": text, "truncated": truncated, "name": rec["name"]}


@app.put("/api/files/{file_id}/text")
def put_text(file_id: str, body: TextRequest) -> dict[str, Any]:
    rec = _file_or_404(file_id)
    if rec["kind"] != "text":
        raise HTTPException(400, "El archivo no es de texto")
    return _save_new_version(
        src=rec,
        data=body.text.encode("utf-8"),
        origin="edit",
        note="Texto editado",
    )


@app.post("/api/files/{file_id}/image")
def edit_image(file_id: str, body: ImageRequest) -> dict[str, Any]:
    rec = _file_or_404(file_id)
    if rec["kind"] != "image":
        raise HTTPException(400, "El archivo no es una imagen")
    try:
        data, new_ext = transform_image(Path(rec["path"]), body.rotate, body.flip)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    stem = Path(rec["name"]).stem
    name = f"{stem}.{new_ext}"
    mime = guess_mime(name, f"image/{new_ext}")
    out = _save_new_version(
        src=rec,
        data=data,
        name=name,
        ext=new_ext,
        mime=mime,
        kind="image",
        origin="edit",
        note="Imagen transformada",
        meta=image_meta(Path(rec["path"])),
    )
    return out


# ---------------------------------------------------------------------------
# Errores
# ---------------------------------------------------------------------------


@app.exception_handler(PdfError)
async def pdf_error_handler(_request: Request, exc: PdfError) -> JSONResponse:
    return JSONResponse(status_code=exc.status, content={"detail": exc.message})


@app.exception_handler(SpanMismatch)
async def span_error_handler(_request: Request, exc: SpanMismatch) -> JSONResponse:
    return JSONResponse(status_code=409, content={"detail": exc.message})


# ---------------------------------------------------------------------------
# Estáticos (web compilada)
# ---------------------------------------------------------------------------


if STATIC_DIR.exists() and (STATIC_DIR / "index.html").exists():
    app.mount("/", StaticFiles(directory=str(STATIC_DIR), html=True), name="web")
