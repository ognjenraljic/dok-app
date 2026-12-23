"""Rubni ulazi za provjeru: polozen, naopako, faks (TIFF, 2 strane), prazan, pokvaren. /usr/bin/python3 scripts/make-edge.py <izlaz>"""
import sys
from PIL import Image
o = sys.argv[1]; a = Image.open('test/skenovi/ugovor-lat.jpg').convert('RGB'); print(a.size)
a.rotate(90, expand=True).save(o + '/polozen.jpg', quality=80, dpi=(200, 200)); a.rotate(180).save(o + '/naopako.jpg', quality=80, dpi=(200, 200))
g = a.convert('1'); g.save(o + '/faks.tiff', compression='group4', save_all=True, append_images=[g.rotate(180)], dpi=(200, 200))
Image.new('RGB', (1654, 2339), 'white').save(o + '/prazan.png')
with open(o + '/pokvaren.pdf', 'wb') as f: f.write(b'%PDF-1.4\nnije pdf')
