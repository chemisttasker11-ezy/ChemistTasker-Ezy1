import json
import math
import re
import sys
from collections import Counter
from pathlib import Path
from PIL import Image

def palette(image, crop):
    return Counter(image.crop(crop).get_flattened_data())

def rgb(color):
    return tuple(map(int, re.findall(r'[0-9]+', color)[:3]))

def luminance(color):
    srgb = [value / 255 for value in color]
    return sum(w * (c / 12.92 if c <= .04045 else ((c + .055) / 1.055)**2.4) for c, w in zip(srgb, (.2126, .7152, .0722)))

def contrast(a, b):
    low, high = sorted([luminance(a), luminance(b)])
    return round((high + .05) / (low + .05), 3)

result = {}
for proof in sorted(Path(sys.argv[1]).glob('after-*-outage-keyboard.json')):
    focus = json.loads(proof.read_text())['focus']
    x, y, w, h = (focus['bounds'][key] for key in ('x', 'y', 'width', 'height'))
    img = Image.open(proof.with_suffix('.png')).convert('RGB')
    whole = palette(img, (math.ceil(x+w*.25), math.ceil(y+11), math.floor(x+w*.75), math.floor(y+h-11)))
    ink, bg = rgb(focus['foreground']), whole.most_common(1)[0][0]
    rx = (math.ceil(x+w*.3), math.floor(x+w*.7))
    ring = palette(img, (rx[0], math.floor(y-3), rx[1], math.ceil(y-2)))
    ring_ink = rgb(focus['outlineColor'])
    adjacent_bg = palette(img, (rx[0], math.floor(y-8), rx[1], math.ceil(y-5))).most_common(1)[0][0]
    assert whole[ink] > 0 and contrast(ink, bg) >= 4.5
    assert ring[ring_ink] > 20 and contrast(ring_ink, adjacent_bg) >= 3
    result[proof.stem] = {'textRgb': ink, 'buttonBackgroundRgb': bg, 'visibleTextPixels': whole[ink],
       'textContrast': contrast(ink, bg), 'ringRgb': ring_ink, 'visibleRingPixels': ring[ring_ink],
       'adjacentBackgroundRgb': adjacent_bg, 'ringContrast': contrast(ring_ink, adjacent_bg)}
assert len(result) == 4, result
print(json.dumps(result, indent=2))
