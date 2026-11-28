"""
Motor de edición de PDF de ReplicaPDF.

Idea central: no se reescribe la página ni se rasteriza nada. Se localizan los
glifos exactos del texto que el usuario edita, se eliminan con una redacción
"quirúrgica" (sin tocar imágenes ni vectores) y se vuelve a escribir el texto en
la misma línea base, tamaño, color y fuente embebida. Todo lo demás del PDF
—márgenes, imágenes, tablas, firmas, metadatos— permanece intacto.
"""

from __future__ import annotations

import hashlib
import math
import os
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable

import pymupdf

from .config import FONT_DIR, TMP_DIR

FONT_CACHE = TMP_DIR / "fonts"
FONT_CACHE.mkdir(parents=True, exist_ok=True)

# Constantes de redacción (nombres estables entre versiones de PyMuPDF).
_REDACT_IMAGES = pymupdf.PDF_REDACT_IMAGE_NONE
_REDACT_GRAPHICS = pymupdf.PDF_REDACT_LINE_ART_NONE
_REDACT_TEXT = pymupdf.PDF_REDACT_TEXT_REMOVE

_SUBSET_RE = re.compile(r"^[A-Z]{6}\+")
_WS_RE = re.compile(r"\s+")


class PdfError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status


class SpanMismatch(PdfError):
    def __init__(self, message: str):
        super().__init__(message, status=409)


# ---------------------------------------------------------------------------
# Utilidades
# ---------------------------------------------------------------------------


def _norm_font(name: str) -> str:
    name = _SUBSET_RE.sub("", name or "")
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _font_family(name: str) -> str:
    """Nombre de familia sin sufijos de estilo ni prefijo de subconjunto."""
    normalized = _norm_font(name)
    for suffix in ("bolditalic", "italicbold", "italic", "oblique", "bold", "regular"):
        if normalized.endswith(suffix) and len(normalized) > len(suffix):
            return normalized[: -len(suffix)]
    return normalized


def _is_bold(name: str, flags: int) -> bool:
    n = (name or "").lower()
    return bool(flags & 16) or any(
        k in n for k in ("bold", "black", "heavy", "semibold", "demi", "extrabold")
    )


def _is_italic(name: str, flags: int) -> bool:
    n = (name or "").lower()
    return bool(flags & 2) or any(k in n for k in ("italic", "oblique", "kursiv"))


def _is_serif(name: str, flags: int) -> bool:
    """El nombre manda: algunos PDFs marcan 'serif' incluso en fuentes sans."""
    n = (name or "").lower()
    if any(k in n for k in ("sans", "arial", "helvetica", "calibri", "nimbussans")):
        return False
    if any(k in n for k in ("times", "serif", "georgia", "garamond", "book", "roman", "cambria")):
        return True
    return bool(flags & 4)


def _is_mono(name: str, flags: int) -> bool:
    n = (name or "").lower()
    if any(k in n for k in ("sans", "serif")) and "mono" not in n:
        return False
    return bool(flags & 8) or any(k in n for k in ("courier", "mono", "consol", "code"))


def _base14(name: str, flags: int) -> str:
    bold = _is_bold(name, flags)
    italic = _is_italic(name, flags)
    if _is_mono(name, flags):
        return {(0, 0): "cour", (1, 0): "cobo", (0, 1): "coit", (1, 1): "cobi"}[(bold, italic)]
    if _is_serif(name, flags):
        return {(0, 0): "tiro", (1, 0): "tibo", (0, 1): "tiit", (1, 1): "tibi"}[(bold, italic)]
    return {(0, 0): "helv", (1, 0): "hebo", (0, 1): "heit", (1, 1): "hebi"}[(bold, italic)]


def _dejavu(name: str, flags: int) -> str | None:
    bold = _is_bold(name, flags)
    italic = _is_italic(name, flags)
    if _is_mono(name, flags):
        suffix = {(0, 0): "", (1, 0): "-Bold", (0, 1): "-Oblique", (1, 1): "-BoldOblique"}[(bold, italic)]
        fname = f"DejaVuSansMono{suffix}.ttf"
    elif _is_serif(name, flags):
        suffix = {(0, 0): "", (1, 0): "-Bold", (0, 1): "-Italic", (1, 1): "-BoldItalic"}[(bold, italic)]
        fname = f"DejaVuSerif{suffix}.ttf"
    else:
        suffix = {(0, 0): "", (1, 0): "-Bold", (0, 1): "-Oblique", (1, 1): "-BoldOblique"}[(bold, italic)]
        fname = f"DejaVuSans{suffix}.ttf"
    path = FONT_DIR / fname
    return str(path) if path.exists() else None


# Fuentes del sistema que pueden sustituir a una fuente embebida parcial.
# Es clave para subconjuntos (por ejemplo, un PDF con solo Calibri-Bold para
# palabras concretas): si el usuario añade un dígito que el subconjunto no trae,
# se usa la fuente completa del sistema en lugar de caer en Helvetica.
_FAMILY_ALIASES: dict[str, tuple[str, ...]] = {
    "calibri": ("calibri", "carlito"),
    "carlito": ("carlito", "calibri"),
    "nimbussans": ("nimbussans", "liberationsans", "arial", "helvetica"),
    "arial": ("arial", "liberationsans", "nimbussans", "helvetica"),
    "helvetica": ("helvetica", "nimbussans", "liberationsans", "arial"),
    "liberationsans": ("liberationsans", "nimbussans", "arial", "helvetica"),
    "times": ("times", "liberationserif", "nimbusromanno9", "dejavuserif"),
    "timesroman": ("times", "liberationserif", "nimbusromanno9", "dejavuserif"),
    "cambria": ("cambria", "liberationserif", "dejavuserif"),
    "georgia": ("georgia", "liberationserif", "dejavuserif"),
    "garamond": ("garamond", "liberationserif", "dejavuserif"),
    "courier": ("courier", "liberationmono", "dejavusansmono"),
    "consolas": ("consolas", "liberationmono", "dejavusansmono"),
}


@lru_cache(maxsize=1)
def _system_font_paths() -> tuple[Path, ...]:
    roots = [FONT_DIR]
    if os.name == "nt":
        roots.append(Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts")
    else:
        roots.extend(
            [
                Path("/usr/share/fonts"),
                Path("/usr/local/share/fonts"),
                Path.home() / ".fonts",
            ]
        )
    seen: set[str] = set()
    paths: list[Path] = []
    for root in roots:
        if not root.exists():
            continue
        candidates = list(root.glob("*.[ot]tf")) + list(root.glob("**/*.[ot]tf"))
        for path in candidates:
            key = str(path).lower()
            if key not in seen and path.is_file():
                seen.add(key)
                paths.append(path)
    return tuple(paths)


def _resolve_system_font(run: Run, text: str) -> ResolvedFont | None:
    # Para Base14 el aliasing nativo es más fiel que cualquier fuente del sistema.
    if _is_base14_name(run.font):
        return None
    want_bold = _is_bold(run.font, run.flags)
    want_italic = _is_italic(run.font, run.flags)
    want_family = _font_family(run.font)
    aliases = _FAMILY_ALIASES.get(want_family, (want_family,))
    original = run.text.rstrip()
    best: tuple[float, str, Path, pymupdf.Font] | None = None

    for path in _system_font_paths():
        try:
            font = pymupdf.Font(fontfile=str(path))
            name = font.name or path.stem
        except Exception:
            continue
        family = _font_family(name)
        if family not in aliases:
            continue
        if _is_bold(name, 0) != want_bold or _is_italic(name, 0) != want_italic:
            continue
        if not _covers(font, text):
            continue
        width = _text_width(font, original, run.size)
        if width is None:
            continue
        width_score = abs(width - run.ink_bbox.width) / max(run.ink_bbox.width, 0.1)
        if width_score > 0.25:
            continue
        name_score = 0.0 if family == want_family else 0.05
        score = width_score + name_score
        if best is None or score < best[0]:
            best = (score, name, path, font)

    if best is None:
        return None
    _score, name, path, _font = best
    digest = hashlib.md5(str(path).encode("utf-8")).hexdigest()[:10]
    return ResolvedFont(
        kind="system",
        alias=f"RPS{digest}",
        fontname=None,
        fontfile=str(path),
        width_factor=1.0,
        exact=True,
    )


def _color_hex(color: Any) -> str:
    try:
        if isinstance(color, (tuple, list)) and len(color) >= 3:
            r, g, b = (max(0.0, min(1.0, float(c))) for c in color[:3])
            return "#{:02x}{:02x}{:02x}".format(round(r * 255), round(g * 255), round(b * 255))
    except (TypeError, ValueError):
        pass
    return "#000000"


def _as_rgb(color: Any) -> tuple[float, float, float]:
    if isinstance(color, (tuple, list)) and len(color) >= 3:
        try:
            return tuple(max(0.0, min(1.0, float(c))) for c in color[:3])  # type: ignore[return-value]
        except (TypeError, ValueError):
            pass
    return (0.0, 0.0, 0.0)


def _union(rects: Iterable[pymupdf.Rect]) -> pymupdf.Rect:
    out = pymupdf.Rect()
    first = True
    for r in rects:
        if first:
            out = pymupdf.Rect(r)
            first = False
        else:
            out |= r
    return out


# ---------------------------------------------------------------------------
# Extracción de texto
# ---------------------------------------------------------------------------


@dataclass
class Run:
    ids: list[int]
    text: str
    bbox: pymupdf.Rect
    ink_bbox: pymupdf.Rect
    origin: pymupdf.Point
    size: float
    font: str
    flags: int
    color: Any
    opacity: float
    dir: tuple[float, float]
    wmode: int
    type: int

    def to_json(self, page: pymupdf.Page) -> dict[str, Any]:
        mat = page.rotation_matrix
        bbox = self.bbox * mat
        origin = self.origin * mat
        return {
            "ids": self.ids,
            "text": self.text,
            "bbox": [round(bbox.x0, 2), round(bbox.y0, 2), round(bbox.x1, 2), round(bbox.y1, 2)],
            "origin": [round(origin.x, 2), round(origin.y, 2)],
            "size": round(self.size, 2),
            "font": self.font,
            "flags": self.flags,
            "color": _color_hex(self.color),
            "bold": _is_bold(self.font, self.flags),
            "italic": _is_italic(self.font, self.flags),
            "serif": _is_serif(self.font, self.flags),
            "mono": _is_mono(self.font, self.flags),
            "editable": self.is_editable(),
            "angle": round(math.degrees(math.atan2(self.dir[1], self.dir[0])), 1),
        }

    def is_editable(self) -> bool:
        if self.wmode != 0 or self.type not in (0, 1):
            return False
        # Solo texto horizontal de izquierda a derecha (el 99 % de los PDF).
        return abs(self.dir[0] - 1.0) < 0.02 and abs(self.dir[1]) < 0.02


def _chars_to_text(chars: tuple, spacewidth: float, size: float) -> str:
    """Reconstruye espacios: muchos PDF (LaTeX, InDesign) no guardan el glifo
    de espacio y separan palabras solo con desplazamientos del texto."""
    # "spacewidth" no siempre es el ancho real del espacio (algunos generadores
    # guardan ahí el avance medio). Si el valor es absurdo, estimamos 0.27 em.
    sane = 0.16 * size <= (spacewidth or 0) <= 0.45 * size
    space = spacewidth if sane else size * 0.27
    threshold = max(space * 0.55, 0.45)
    parts: list[str] = []
    prev: pymupdf.Rect | None = None
    prev_space = False
    for ch in chars:
        code = ch[0]
        char = chr(code)
        rect = pymupdf.Rect(ch[3])
        is_space = char.isspace()
        if (
            prev is not None
            and not is_space
            and not prev_space
            and rect.x0 - prev.x1 > threshold
        ):
            parts.append(" ")
        parts.append(char)
        prev = rect
        prev_space = is_space
    return "".join(parts)


def _trace_runs(page: pymupdf.Page) -> list[Run]:
    trace = page.get_texttrace()
    runs: list[Run] = []
    current: Run | None = None

    for index, span in enumerate(trace):
        if span.get("type") not in (0, 1):
            continue
        chars = span.get("chars") or ()
        if not chars:
            continue
        text = _chars_to_text(chars, float(span.get("spacewidth") or 0), float(span.get("size") or 0))
        if not text:
            continue
        char_rects = [pymupdf.Rect(c[3]) for c in chars]
        bbox = _union(char_rects)
        ink_rects = [
            pymupdf.Rect(c[3]) for c in chars if chr(c[0]).strip()
        ] or char_rects
        ink = _union(ink_rects)
        size = float(span.get("size") or 0)
        if size <= 0.1:
            continue
        dir_tuple = tuple(span.get("dir") or (1.0, 0.0))
        run = Run(
            ids=[index],
            text=text,
            bbox=bbox,
            ink_bbox=ink,
            origin=pymupdf.Point(chars[0][2]),
            size=size,
            font=str(span.get("font") or ""),
            flags=int(span.get("flags") or 0),
            color=span.get("color"),
            opacity=float(span.get("opacity") or 1.0),
            dir=(float(dir_tuple[0]), float(dir_tuple[1])),
            wmode=int(span.get("wmode") or 0),
            type=int(span.get("type") or 0),
        )

        if current is not None and _can_join(current, run):
            current.ids.append(index)
            current.text += text
            current.bbox |= bbox
            current.ink_bbox |= ink
        else:
            runs.append(run)
            current = run

    return runs


def _can_join(a: Run, b: Run) -> bool:
    if a.wmode != 0 or b.wmode != 0:
        return False
    if a.type != b.type:
        return False
    if abs(a.size - b.size) > 0.15:
        return False
    if abs(a.dir[0] - b.dir[0]) > 0.01 or abs(a.dir[1] - b.dir[1]) > 0.01:
        return False
    if _norm_font(a.font) != _norm_font(b.font):
        return False
    if abs(a.origin.y - b.origin.y) > max(0.8, a.size * 0.12):
        return False
    gap = b.bbox.x0 - a.bbox.x1
    if gap < -1.5 or gap > max(2.5, a.size * 0.34):
        return False
    return True


def page_spans(page: pymupdf.Page) -> list[dict[str, Any]]:
    return [run.to_json(page) for run in _trace_runs(page) if run.text.strip()]


def page_background(page: pymupdf.Page) -> str:
    try:
        pix = page.get_pixmap(matrix=pymupdf.Matrix(0.08, 0.08), colorspace=pymupdf.csRGB, alpha=False)
        samples = pix.samples
        step = max(1, pix.n)
        counts: dict[tuple[int, int, int], int] = {}
        for i in range(0, len(samples) - step + 1, step * 7):
            key = (samples[i], samples[i + 1], samples[i + 2])
            counts[key] = counts.get(key, 0) + 1
        if not counts:
            return "#ffffff"
        (r, g, b), _ = max(counts.items(), key=lambda kv: kv[1])
        return f"#{r:02x}{g:02x}{b:02x}"
    except Exception:
        return "#ffffff"


def page_info(doc: pymupdf.Document) -> list[dict[str, Any]]:
    out = []
    for i, page in enumerate(doc):
        out.append(
            {
                "index": i,
                "width": round(page.rect.width, 2),
                "height": round(page.rect.height, 2),
                "rotation": int(page.rotation),
                "label": page.get_label() or str(i + 1),
            }
        )
    return out


# ---------------------------------------------------------------------------
# Resolución de fuentes
# ---------------------------------------------------------------------------


@dataclass
class ResolvedFont:
    kind: str  # "embedded" | "system" | "base14" | "dejavu"
    alias: str
    fontname: str | None
    fontfile: str | None
    width_factor: float
    exact: bool


def _embedded_candidates(
    doc: pymupdf.Document, page: pymupdf.Page, cache: dict[int, tuple[str, bytes, str]]
) -> list[tuple[str, bytes, str, int]]:
    out = []
    for entry in page.get_fonts(full=True):
        xref = int(entry[0])
        basefont = str(entry[3] or "")
        if xref in cache:
            name, buf, ext = cache[xref]
            if buf:
                out.append((basefont, buf, ext, xref))
            continue
        try:
            name, ext, _subtype, buf = doc.extract_font(xref)
        except Exception:
            continue
        cache[xref] = (name or basefont, buf or b"", ext or "ttf")
        if buf:
            out.append((basefont or name or "", buf, ext or "ttf", xref))
    return out


def _font_file_for_buffer(buf: bytes, ext: str) -> str:
    digest = hashlib.md5(buf).hexdigest()
    ext = (ext or "ttf").lower()
    if ext in ("n/a", "none", ""):
        ext = "ttf"
    path = FONT_CACHE / f"{digest}.{ext}"
    if not path.exists():
        path.write_bytes(buf)
    return str(path)


def _is_base14_name(name: str) -> bool:
    n = _norm_font(name)
    return n in {
        "helv", "hebo", "heit", "hebi",
        "tiro", "tibo", "tiit", "tibi",
        "cour", "cobo", "coit", "cobi",
    } or any(
        token in n
        for token in ("helvetica", "times", "courier", "symbol", "zapfdingbats")
    )


def _covers(font: pymupdf.Font, text: str) -> bool:
    try:
        for ch in set(text):
            if ch in "\r\n\t":
                continue
            if not font.has_glyph(ord(ch)):
                return False
        return True
    except Exception:
        return False


def _text_width(font: pymupdf.Font, text: str, size: float) -> float | None:
    try:
        return float(font.text_length(text, fontsize=size))
    except Exception:
        return None


def resolve_font(
    doc: pymupdf.Document,
    page: pymupdf.Page,
    run: Run,
    text: str,
    cache: dict[int, tuple[str, bytes, str]],
) -> ResolvedFont:
    """Elige la fuente que mejor reproduce el original y cubre el texto nuevo."""

    candidates = _embedded_candidates(doc, page, cache)
    target_width = run.ink_bbox.width
    original = run.text.rstrip()
    want_bold = _is_bold(run.font, run.flags)
    want_italic = _is_italic(run.font, run.flags)
    want_family = _font_family(run.font)

    scored: list[tuple[float, str, bytes, str]] = []
    for basefont, buf, ext, _xref in candidates:
        clean_name = _SUBSET_RE.sub("", basefont or "")
        if _is_bold(clean_name, 0) != want_bold or _is_italic(clean_name, 0) != want_italic:
            continue
        family = _font_family(clean_name)
        if family != want_family and family not in want_family and want_family not in family:
            continue
        try:
            font = pymupdf.Font(fontbuffer=buf)
        except Exception:
            continue
        if not _covers(font, text):
            continue
        width = _text_width(font, original, run.size)
        if width is None:
            continue
        width_score = abs(width - target_width) / max(target_width, 0.1)
        if width_score < 0.12:
            name_penalty = 0.0 if family == want_family else 0.25
            scored.append((width_score + name_penalty, basefont, buf, ext))

    if scored:
        scored.sort(key=lambda item: item[0])
        _score, basefont, buf, ext = scored[0]
        path = _font_file_for_buffer(buf, ext)
        digest = hashlib.md5(buf).hexdigest()[:10]
        return ResolvedFont(
            kind="embedded",
            alias=f"RPF{digest}",
            fontname=None,
            fontfile=path,
            width_factor=1.0,
            exact=True,
        )

    # El subconjunto embebido puede no contener los caracteres nuevos.
    system = _resolve_system_font(run, text)
    if system is not None:
        return system

    base14 = _base14(run.font, run.flags)
    try:
        b14_font = pymupdf.Font(base14)
        b14_ok = _covers(b14_font, text) and _text_width(b14_font, original, run.size) is not None
    except Exception:
        b14_ok = False

    if b14_ok:
        return ResolvedFont("base14", base14, base14, None, 1.0, False)

    dejavu = _dejavu(run.font, run.flags)
    if dejavu:
        try:
            dv_font = pymupdf.Font(fontfile=dejavu)
            if _covers(dv_font, text):
                return ResolvedFont("dejavu", "RPDV", None, dejavu, 1.0, False)
        except Exception:
            pass

    return ResolvedFont("base14", base14, base14, None, 1.0, False)


# ---------------------------------------------------------------------------
# Edición
# ---------------------------------------------------------------------------


def apply_text_edits(
    doc: pymupdf.Document,
    page_number: int,
    edits: list[dict[str, Any]],
) -> dict[str, Any]:
    if page_number < 0 or page_number >= doc.page_count:
        raise PdfError("Página fuera de rango", 404)
    page = doc[page_number]
    runs = _trace_runs(page)
    by_ids = {tuple(run.ids): run for run in runs}

    prepared: list[tuple[Run, dict[str, Any]]] = []
    warnings: list[str] = []
    seen: set[tuple[int, ...]] = set()

    for edit in edits:
        ids = tuple(int(i) for i in (edit.get("ids") or []))
        if not ids or ids in seen:
            continue
        seen.add(ids)
        run = by_ids.get(ids)
        if run is None:
            raise SpanMismatch(
                "El texto seleccionado ya no coincide con el PDF. Recarga la página e inténtalo de nuevo."
            )
        expected = str(edit.get("expected_text") or "")
        if _WS_RE.sub(" ", expected).strip() != _WS_RE.sub(" ", run.text).strip():
            raise SpanMismatch(
                "El contenido del PDF cambió desde que se abrió. Recarga antes de guardar."
            )
        prepared.append((run, edit))

    if not prepared:
        return {"edited": 0, "warnings": ["No había cambios que aplicar."]}

    # 1) Redactar solo los glifos seleccionados (sin tocar imágenes ni vectores).
    for run, _edit in prepared:
        rect = pymupdf.Rect(run.ink_bbox)
        if rect.width > 2 and rect.height > 2:
            rect = pymupdf.Rect(rect.x0 + 0.15, rect.y0, rect.x1 - 0.15, rect.y1)
        page.add_redact_annot(rect, fill=None, cross_out=False)
    page.apply_redactions(
        images=_REDACT_IMAGES, graphics=_REDACT_GRAPHICS, text=_REDACT_TEXT
    )

    # 2) Reinsertar en la misma línea base con la fuente/tamaño/color originales.
    font_cache: dict[int, tuple[str, bytes, str]] = {}
    inserted_fonts: set[str] = set()
    prepared.sort(key=lambda item: (round(item[0].origin.y, 2), item[0].origin.x))

    edited = 0
    for run, edit in prepared:
        new_text = str(edit.get("text") or "").replace("\r", "").replace("\n", " ")
        if not new_text.strip():
            edited += 1
            continue

        resolved = resolve_font(doc, page, run, new_text, font_cache)
        if resolved.kind == "embedded" and resolved.fontfile:
            if resolved.alias not in inserted_fonts:
                try:
                    page.insert_font(fontname=resolved.alias, fontfile=resolved.fontfile)
                    inserted_fonts.add(resolved.alias)
                except Exception:
                    resolved = ResolvedFont(
                        "base14", _base14(run.font, run.flags), _base14(run.font, run.flags), None, 1.0, False
                    )
        simple_font = resolved.kind in ("dejavu", "system") and bool(resolved.fontfile)
        if simple_font and resolved.fontfile:
            if resolved.alias not in inserted_fonts:
                try:
                    page.insert_font(
                        fontname=resolved.alias,
                        fontfile=resolved.fontfile,
                        set_simple=1,
                    )
                    inserted_fonts.add(resolved.alias)
                except Exception:
                    resolved = ResolvedFont(
                        "base14", _base14(run.font, run.flags), _base14(run.font, run.flags), None, 1.0, False
                    )

        if not resolved.exact:
            warnings.append(
                f"«{run.text.strip()[:40]}»: se usó una fuente equivalente ({resolved.alias})."
            )

        size = run.size
        try:
            font_obj = (
                pymupdf.Font(fontfile=resolved.fontfile)
                if resolved.fontfile
                else pymupdf.Font(resolved.fontname or "helv")
            )
            width = _text_width(font_obj, new_text, size)
        except Exception:
            width = None
        if width is None:
            width = len(new_text) * size * 0.5

        fit = str(edit.get("fit") or "shrink")
        align = str(edit.get("align") or "left")
        original_width = run.ink_bbox.width
        sx = 1.0
        morph = None

        if width > original_width * 1.01 and original_width > 0:
            ratio = original_width / width
            if fit == "condense":
                sx = max(0.45, ratio)
                if sx < 0.999:
                    morph = (pymupdf.Point(run.origin), pymupdf.Matrix(sx, 0, 0, 1, 0, 0))
                if sx <= 0.451 and ratio < 0.45:
                    size *= max(0.55, ratio / 0.45)
                    morph = None
            elif fit == "shrink":
                size *= max(0.5, ratio)
            # fit == "none": se respeta el tamaño y el texto puede extenderse.

        origin = pymupdf.Point(run.origin)
        if align in ("center", "right"):
            new_width = (width * (sx if morph else 1.0)) * (size / run.size)
            if align == "center":
                origin.x = run.ink_bbox.x0 + (original_width - new_width) / 2
            else:
                origin.x = run.ink_bbox.x1 - new_width

        color = _as_rgb(run.color)
        kwargs: dict[str, Any] = {
            "fontname": resolved.alias,
            "fontsize": size,
            "color": color,
            "render_mode": 1 if run.type == 1 else 0,
        }
        if simple_font:
            kwargs["set_simple"] = 1
        if run.opacity < 0.999:
            kwargs["fill_opacity"] = run.opacity
        if morph is not None:
            kwargs["morph"] = morph

        try:
            page.insert_text(origin, new_text, **kwargs)
        except Exception as exc:  # último recurso: Base14
            fallback = _base14(run.font, run.flags)
            try:
                page.insert_text(
                    origin,
                    new_text,
                    fontname=fallback,
                    fontsize=size,
                    color=color,
                    render_mode=1 if run.type == 1 else 0,
                )
                warnings.append(f"«{run.text.strip()[:40]}»: fuente de respaldo ({fallback}).")
            except Exception:
                raise PdfError(f"No se pudo escribir el texto editado: {exc}", 500) from exc
        edited += 1

    return {"edited": edited, "warnings": warnings}


# ---------------------------------------------------------------------------
# Operaciones de página y documentos
# ---------------------------------------------------------------------------


def rotate_page(doc: pymupdf.Document, page_number: int, delta: int) -> None:
    if not 0 <= page_number < doc.page_count:
        raise PdfError("Página fuera de rango", 404)
    page = doc[page_number]
    page.set_rotation((int(page.rotation) + int(delta)) % 360)


def delete_page(doc: pymupdf.Document, page_number: int) -> None:
    if doc.page_count <= 1:
        raise PdfError("No se puede eliminar la única página del documento.")
    if not 0 <= page_number < doc.page_count:
        raise PdfError("Página fuera de rango", 404)
    doc.delete_page(page_number)


def move_page(doc: pymupdf.Document, from_page: int, to_page: int) -> None:
    if not 0 <= from_page < doc.page_count or not 0 <= to_page < doc.page_count:
        raise PdfError("Página fuera de rango", 404)
    doc.move_page(from_page, to_page)


def extract_pages(doc: pymupdf.Document, pages: list[int]) -> pymupdf.Document:
    pages = sorted({int(p) for p in pages if 0 <= int(p) < doc.page_count})
    if not pages:
        raise PdfError("Selecciona al menos una página.")
    out = pymupdf.open()
    out.insert_pdf(doc, from_page=pages[0], to_page=pages[-1])
    if len(pages) > 1:
        keep = [p - pages[0] for p in pages]
        out.select(keep)
    return out


def merge_documents(paths: list[Path]) -> pymupdf.Document:
    out = pymupdf.open()
    for path in paths:
        with pymupdf.open(path) as src:
            out.insert_pdf(src)
    if out.page_count == 0:
        raise PdfError("No hay páginas para combinar.")
    return out


def save_document(doc: pymupdf.Document, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    doc.save(
        str(path),
        garbage=3,
        deflate=True,
        deflate_images=False,
        deflate_fonts=False,
        clean=False,
    )


def open_document(path: Path) -> pymupdf.Document:
    try:
        return pymupdf.open(path)
    except Exception as exc:
        raise PdfError("El archivo no es un PDF válido o está dañado.", 422) from exc


def document_has_text(doc: pymupdf.Document, max_pages: int = 5) -> bool:
    for i in range(min(doc.page_count, max_pages)):
        if doc[i].get_text("text").strip():
            return True
    return False
