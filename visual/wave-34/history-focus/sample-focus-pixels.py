import json
import math
import re
import sys
from collections import Counter
from pathlib import Path
from PIL import Image

def luminance(rgb):
    srgb = [c / 255 for c in rgb]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return sum(c * w for c, w in zip(linear, (0.2126, 0.7152, 0.0722)))

def ratio(a, b):
    low, high = sorted([luminance(a), luminance(b)])
    return round((high + 0.05) / (low + 0.05), 3)

def rgba_css(style):
    return tuple(map(int, re.findall(r'[0-9]+', style)[:3]))

def palette(image, crop):
    return Counter(image.crop(crop).get_flattened_data())

def sample(path, obs, is_final):
    image = Image.open(path).convert('RGB')
    x, y, w, h = (obs['bounds'][k] for k in ('x', 'y', 'width', 'height'))
    # Use the central area where the before-image keyboard pulse actually covers the text.
    control = palette(image, (math.ceil(x+w*.25), math.ceil(y+11), math.floor(x+w*.75), math.floor(y+h-11)))
    foreground = rgba_css(obs['foreground'])
    background = control.most_common(1)[0][0]
    # Sample over the straight top edge, not the antialiased rounded corners.
    ring_x = (math.ceil(x+w*.3), math.floor(x+w*.7))
    measured_ring = palette(image, (ring_x[0], math.floor(y-3), ring_x[1], math.ceil(y-2)))
    outside = palette(image, (ring_x[0], math.floor(y-8), ring_x[1], math.ceil(y-5))).most_common(1)[0][0]
    ring_color = rgba_css(obs['outlineColor'])
    result = {'ink': foreground, 'paintedInkPixels': control[foreground], 'paintedButtonBackground': background,
      'textContrast': ratio(foreground, background), 'outlinePixelColor': ring_color if measured_ring[ring_color] else None,
      'outlineColorPixelCount': measured_ring[ring_color], 'adjacentPanelBackground': outside,
      'outlineContrast': ratio(ring_color, outside) if measured_ring[ring_color] else None}
    if is_final:
        assert result['paintedInkPixels'] and result['textContrast'] >= 4.5, result
        assert result['outlineColorPixelCount'] > 20 and result['outlineContrast'] >= 3, result
    return result

folder = Path(sys.argv[1])
out = {}
for path in sorted(folder.glob('*-focus-observation.json')):
    obs = json.loads(path.read_text())
    key = path.name.removesuffix('-focus-observation.json')
    out[key] = {
        'olderFocus': sample(folder / f'{key}-before-keyboard.png', obs, False),
        'fixedFocus': sample(folder / f'{key}-after-keyboard.png', obs, True),
    }
assert len(out) == 4, out
print(json.dumps(out, indent=2))
