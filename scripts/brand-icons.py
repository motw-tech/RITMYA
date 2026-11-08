"""
Genera src/app/favicon.ico (16, 32 y 48 px) a partir del icono de la marca (src/lib/brand-icon.ts).
La geometría es la misma que la del SVG (viewBox 64): si cambias una, cambia la otra y vuelve a ejecutar:
    python3 scripts/brand-icons.py
Necesita Pillow. Dibuja a 1024 px y reduce, para que los bordes salgan suaves.
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BRAND, NIGHT = (0xFF, 0x5A, 0x36), (0x14, 0x21, 0x3D)
S = 1024
k = S / 64  # unidades del viewBox → píxeles


def base() -> Image.Image:
    # Degradado diagonal: color de marca → marca al 82 % sobre azul noche (igual que el SVG), en esquinas redondeadas.
    grad = Image.new("RGB", (S, S))
    px = grad.load()
    for y in range(S):
        for x in range(S):
            t = (x + y) / (2 * (S - 1))
            a = 1 - 0.18 * t
            px[x, y] = tuple(round(BRAND[i] * a + NIGHT[i] * (1 - a)) for i in range(3))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, S - 1, S - 1), radius=14 * k, fill=255)
    out = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    out.paste(grad, (0, 0), mask)
    return out


def r_layer(dx: float, alpha: int) -> Image.Image:
    # «r»: asta (15,47)→(15,30), arco de radio 10 con centro (25,30) hasta (25,20), tramo recto hasta (28,20). Trazo 8.
    layer = Image.new("L", (S, S), 0)
    d = ImageDraw.Draw(layer)
    w, h = 8 * k, 4 * k
    p = lambda x, y: ((x + dx) * k, (y - 1.5) * k)
    d.line([p(15, 47), p(15, 30)], fill=255, width=round(w))
    cx, cy = p(25, 30)
    r = 10 * k
    d.arc((cx - r - h, cy - r - h, cx + r + h, cy + r + h), 180, 270, fill=255, width=round(w))
    d.line([p(25, 20), p(28, 20)], fill=255, width=round(w))
    for x, y in ((15, 47), (15, 30), (25, 20), (28, 20)):
        X, Y = p(x, y)
        d.ellipse((X - h, Y - h, X + h, Y + h), fill=255)
    white = Image.new("RGBA", (S, S), (255, 255, 255, 0))
    white.putalpha(layer.point(lambda v: v * alpha // 255))
    return white


img = base()
for dx, alpha in ((20, round(0.28 * 255)), (10, round(0.55 * 255)), (0, 255)):
    img = Image.alpha_composite(img, r_layer(dx, alpha))

img.resize((256, 256), Image.LANCZOS).save(ROOT / "src/app/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("favicon.ico generado")
