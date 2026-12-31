"""Takes the playable characters out of Boundless's own skins.bin (its Trainer look) for Poke Studio.
Writes b2/looks.png (a row each: walk 12 + run 12 frames of 32x32, the order people.png uses), b2/look_pics.png (80x80, 11 a row)
and b2/looks.json (names, art credits, Boundless's small font). Read only on Boundless's side.   python export_looks.py"""
import json, os, re, struct
import numpy as np
from PIL import Image

OUT = os.environ['STUDIO_LOOKS_OUT']
KEYS = (('name', 32), ('trainer', 16), ('outfit', 16), ('region', 16), ('credit', 48))


def picture(raw, w):
    p = np.frombuffer(raw, '<u2').reshape(-1, w).astype(int)
    five = lambda v: (v & 31) << 3 | (v & 31) >> 2
    return Image.fromarray(np.dstack([five(p), five(p >> 5), five(p >> 10), (p >> 15) * 255]).astype(np.uint8), 'RGBA')


d = open(os.environ['STUDIO_SKINS'], 'rb').read()
version, count, frames, meta = struct.unpack_from('<4H', d, 4)
size = meta + frames * 2048 + 12800
assert d[:4] == b'B2SK' and version == 2 and meta == 128 and len(d) == 12 + count * size, 'skins.bin has a new format'
sheet, pics, looks = Image.new('RGBA', (24 * 32, count * 32)), Image.new('RGBA', (11 * 80, -(-count // 11) * 80)), []
for i in range(count):
    a = 12 + i * size
    at, one = a, {}
    for k, n in KEYS:
        one[k] = d[at:at + n].split(b'\0')[0].decode()
        at += n
    looks.append(one)
    for f in range(24):
        sheet.paste(picture(d[at + f * 2048:at + f * 2048 + 2048], 32), (f * 32, i * 32))
    pics.paste(picture(d[a + size - 12800:a + size], 80), (i % 11 * 80, i // 11 * 80))
font = json.load(open(os.environ['STUDIO_LOOKS_FONT'], encoding='utf8'))
sheet.save(os.path.join(OUT, 'looks.png'), optimize=True)
pics.save(os.path.join(OUT, 'look_pics.png'), optimize=True)
json.dump({'looks': looks, 'font': font}, open(os.path.join(OUT, 'looks.json'), 'w', encoding='utf8'), separators=(',', ':'))
print(count, 'looks,', len(font), 'letters:', ', '.join(x['name'] for x in looks))
