"""Genera los iconos PNG de ReplicaPDF a partir de primitivas (sin depender de librerías SVG)."""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)


def gradient(size: int, top=(99, 102, 241), bottom=(67, 56, 202)) -> Image.Image:
    image = Image.new("RGB", (size, size), top)
    draw = ImageDraw.Draw(image)
    for y in range(size):
        t = y / max(1, size - 1)
        color = tuple(round(top[i] * (1 - t) + bottom[i] * t) for i in range(3))
        draw.line([(0, y), (size, y)], fill=color)
    return image


def draw_mark(image: Image.Image, size: int, scale: float = 1.0) -> None:
    draw = ImageDraw.Draw(image)
    s = size * scale
    ox = (size - s) / 2
    oy = (size - s) / 2

    def box(x0, y0, x1, y1):
        return (ox + x0 * s, oy + y0 * s, ox + x1 * s, oy + y1 * s)

    # Hoja de papel con esquina doblada.
    page = [(0.27, 0.17), (0.66, 0.17), (0.77, 0.28), (0.77, 0.84), (0.27, 0.84)]
    draw.polygon([(ox + x * s, oy + y * s) for x, y in page], fill="white")
    draw.polygon(
        [(ox + 0.66 * s, oy + 0.17 * s), (ox + 0.77 * s, oy + 0.28 * s), (ox + 0.66 * s, oy + 0.28 * s)],
        fill=(199, 210, 254),
    )
    # Líneas de texto.
    for y, width in ((0.39, 0.30), (0.51, 0.24), (0.63, 0.26)):
        draw.rounded_rectangle(box(0.34, y, 0.34 + width, y + 0.05), radius=0.025 * s, fill=(79, 70, 229))
    # Sello de "cambio exacto".
    cx, cy, r = ox + 0.68 * s, oy + 0.70 * s, 0.13 * s
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(22, 163, 74))
    draw.line(
        [
            (cx - r * 0.45, cy),
            (cx - r * 0.1, cy + r * 0.35),
            (cx + r * 0.5, cy - r * 0.4),
        ],
        fill="white",
        width=max(2, round(0.035 * s)),
        joint="curve",
    )


def make(size: int, name: str, maskable: bool = False) -> None:
    image = gradient(size)
    draw_mark(image, size, scale=0.76 if maskable else 0.92)
    image.save(OUT / name, optimize=True)


make(192, "icon-192.png")
make(512, "icon-512.png")
make(512, "icon-maskable-512.png", maskable=True)
print(f"Iconos generados en {OUT}")
