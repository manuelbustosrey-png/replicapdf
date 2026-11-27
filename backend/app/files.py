"""Clasificación de archivos, lectura de texto y transformaciones de imagen."""

from __future__ import annotations

import io
import mimetypes
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps, UnidentifiedImageError

TEXT_EXTENSIONS = {
    "txt", "text", "md", "markdown", "csv", "tsv", "json", "jsonl", "xml", "yaml",
    "yml", "html", "htm", "css", "scss", "js", "mjs", "cjs", "ts", "tsx", "jsx",
    "py", "java", "c", "h", "cpp", "hpp", "cs", "php", "rb", "go", "rs", "swift",
    "kt", "kts", "sql", "sh", "bash", "zsh", "bat", "ps1", "log", "ini", "cfg",
    "conf", "toml", "env", "srt", "vtt", "tex", "rst", "gitignore", "dockerfile",
}
IMAGE_EXTENSIONS = {"png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff", "avif", "ico"}
VIDEO_EXTENSIONS = {"mp4", "webm", "mov", "mkv", "avi", "m4v", "ogv"}
AUDIO_EXTENSIONS = {"mp3", "wav", "ogg", "m4a", "flac", "aac", "opus", "weba"}
PDF_EXTENSIONS = {"pdf"}
DOC_EXTENSIONS = {"doc", "docx", "odt", "rtf", "pages"}
SHEET_EXTENSIONS = {"xls", "xlsx", "ods", "csv"}
SLIDE_EXTENSIONS = {"ppt", "pptx", "odp", "key"}
ARCHIVE_EXTENSIONS = {"zip", "rar", "7z", "tar", "gz", "bz2", "xz"}


def extension_of(name: str) -> str:
    name = (name or "").strip()
    if "." not in name:
        return ""
    return name.rsplit(".", 1)[-1].lower()[:12]


def kind_of(name: str, mime: str | None = None) -> str:
    ext = extension_of(name)
    mime = (mime or "").lower()
    if ext in PDF_EXTENSIONS or mime == "application/pdf":
        return "pdf"
    if ext in IMAGE_EXTENSIONS or mime.startswith("image/"):
        return "image"
    if ext in VIDEO_EXTENSIONS or mime.startswith("video/"):
        return "video"
    if ext in AUDIO_EXTENSIONS or mime.startswith("audio/"):
        return "audio"
    if ext in TEXT_EXTENSIONS or mime.startswith("text/") or mime in (
        "application/json", "application/xml", "application/javascript",
    ):
        return "text"
    if ext in DOC_EXTENSIONS:
        return "document"
    if ext in SHEET_EXTENSIONS:
        return "sheet"
    if ext in SLIDE_EXTENSIONS:
        return "slides"
    if ext in ARCHIVE_EXTENSIONS:
        return "archive"
    return "other"


def guess_mime(name: str, provided: str | None = None) -> str:
    if provided and provided not in ("application/octet-stream", "binary/octet-stream"):
        return provided
    guessed, _ = mimetypes.guess_type(name)
    return guessed or provided or "application/octet-stream"


def read_text_file(path: Path, limit: int = 4 * 1024 * 1024) -> tuple[str, bool]:
    """Devuelve (texto, truncado). Lanza ValueError si parece binario."""
    data = path.read_bytes()[: limit + 1]
    truncated = len(data) > limit
    data = data[:limit]
    if b"\x00" in data[:4096]:
        raise ValueError("El archivo parece binario y no se puede editar como texto.")
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return data.decode(encoding), truncated
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", errors="replace"), truncated


def transform_image(path: Path, rotate: int = 0, flip: str | None = None) -> tuple[bytes, str]:
    """Rota/voltea una imagen y devuelve (bytes, extensión final)."""
    try:
        with Image.open(path) as img:
            img = ImageOps.exif_transpose(img)
            if rotate:
                img = img.rotate(-int(rotate), expand=True)
            if flip == "h":
                img = ImageOps.mirror(img)
            elif flip == "v":
                img = ImageOps.flip(img)

            original_ext = path.suffix.lower().lstrip(".")
            has_alpha = img.mode in ("RGBA", "LA") or (
                img.mode == "P" and "transparency" in img.info
            )
            buffer = io.BytesIO()

            if original_ext in ("jpg", "jpeg"):
                if img.mode not in ("RGB", "L"):
                    img = img.convert("RGB")
                img.save(buffer, format="JPEG", quality=95, subsampling=0, optimize=True)
                return buffer.getvalue(), "jpg"
            if original_ext == "webp":
                img.save(buffer, format="WEBP", quality=95, method=6)
                return buffer.getvalue(), "webp"
            if original_ext == "gif":
                img.convert("P", palette=Image.Palette.ADAPTIVE).save(buffer, format="GIF")
                return buffer.getvalue(), "gif"
            if has_alpha:
                img.save(buffer, format="PNG", optimize=True)
                return buffer.getvalue(), "png"
            img.convert("RGB").save(buffer, format="PNG", optimize=True)
            return buffer.getvalue(), "png"
    except UnidentifiedImageError as exc:
        raise ValueError("La imagen no se pudo abrir o su formato no es compatible.") from exc


def image_meta(path: Path) -> dict[str, Any]:
    try:
        with Image.open(path) as img:
            return {"width": img.width, "height": img.height, "format": img.format}
    except Exception:
        return {}
