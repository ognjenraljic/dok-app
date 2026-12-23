"""Digitalni PDF -> realan "sken" (samo slika): nagib, sjenka, sum, zamucenje, JPEG. /usr/bin/python3 scripts/degrade.py <pdf> <izlaz.pdf|png|jpg> [nagib] [jacina]"""
import sys, subprocess, tempfile, os
import numpy as np
from PIL import Image, ImageFilter
src, out = sys.argv[1], sys.argv[2]
ang = float(sys.argv[3]) if len(sys.argv) > 3 else 1.3
k = float(sys.argv[4]) if len(sys.argv) > 4 else 1.0
rng = np.random.default_rng(7); pages = []
with tempfile.TemporaryDirectory() as t:
    subprocess.run(["/opt/homebrew/bin/pdftoppm", "-r", "200", "-png", src, os.path.join(t, "p")], check=True)
    for f in sorted(os.listdir(t)):
        im = Image.open(os.path.join(t, f)).convert("RGB")
        im = im.rotate(ang, resample=Image.BICUBIC, fillcolor=(250, 249, 245)).filter(ImageFilter.GaussianBlur(0.55 * k))
        a = np.asarray(im).astype(np.float32); h, w, _ = a.shape
        yy, xx = np.mgrid[0:h, 0:w]
        shade = 1 - 0.16 * k * (xx / w) ** 3 - 0.08 * k * (yy / h) ** 2
        a = a * 0.86 + 24; a *= shade[..., None]; a += rng.normal(0, 6 * k, (h, w, 1))
        speck = rng.random((h, w)) < 0.00006 * k; a[speck] = 60
        pages.append(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)))
if out.endswith(".pdf"): pages[0].save(out, save_all=True, append_images=pages[1:], resolution=200, quality=72)
else: pages[0].save(out, quality=78, dpi=(200, 200))
