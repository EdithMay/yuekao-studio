from pathlib import Path
import fitz
from PIL import Image, ImageDraw

root = Path.cwd()
doc = fitz.open(next(root.glob("*.pdf")))
print("PAGES", len(doc))
lines = []
for i, p in enumerate(doc):
    t = p.get_text("text", sort=True)
    lines.append(f"\n--- PAGE {i + 1} ---\n" + t)
    print(i + 1, len(t), t[:150].replace("\n", " | "))
(root / "tmp/pdfs/source-text.txt").write_text("".join(lines), encoding="utf-8")
for i in [0, 1, 4, len(doc) - 1]:
    doc[i].get_pixmap(matrix=fitz.Matrix(1.2, 1.2)).save(
        root / f"tmp/pdfs/page-{i + 1}.png"
    )
files = list((root / "机考系统截图").glob("*.png"))
canvas = Image.new("RGB", (1500, ((len(files) + 2) // 3) * 360), "#eee")
draw = ImageDraw.Draw(canvas)
for i, f in enumerate(files):
    im = Image.open(f)
    im.thumbnail((490, 330))
    x = (i % 3) * 500
    y = (i // 3) * 360
    canvas.paste(im, (x, y + 25))
    draw.text((x + 5, y + 5), f"{i + 1}: {f.stem[:12]}", fill="black")
canvas.save(root / "tmp/pdfs/references.jpg")
