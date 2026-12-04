"""Read actual screenshot pixels rather than assuming the DOM's palette paints as declared."""
from collections import Counter
import json
import math
from pathlib import Path
import re
import sys
from PIL import Image

def rgb(style):
    return tuple(int(c) for c in re.findall(r'\d+', style)[:3])

def luminance(color):
    linear = [v/255 for v in color]
    return sum(w * (v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4) for w,v in zip((.2126,.7152,.0722),linear))

def ratio(a,b):
    low,high=sorted([luminance(a),luminance(b)])
    return round((high+.05)/(low+.05),3)

def palette(img, rect):
    return Counter(img.crop(tuple(map(round,rect))).get_flattened_data())

report={}
for receipt in sorted(Path(sys.argv[1]).glob('candidate-*.json')):
    if receipt.stem.endswith('focused'):
        action=True
    elif receipt.stem.endswith('pending'):
        action=False
    else: continue
    focus=json.loads(receipt.read_text())['focus']
    bounds=focus['rect']
    x,y,w,h=(bounds[k] for k in ('x','y','width','height'))
    img=Image.open(receipt.with_suffix('.png')).convert('RGB')
    ring=rgb(focus['outlineColor'])
    if action:
        label=palette(img,(x+w*.18,y+10,x+w*.82,y+h-10))
        bg=label.most_common(1)[0][0]
        text=rgb(focus['foreground'])
        assert label[text]>10 and ratio(text,bg)>=4.5, (receipt, label[text], text, bg)
    outer=palette(img,(x+w*.35,y-9,x+w*.65,y-5)).most_common(1)[0][0]
    ringBand=palette(img,(x+w*.35,y-4,x+w*.65,y-1))
    # The surface is composited over the branded background. Allow channel drift from raster blending, then measure the actually painted value.
    matches = [(n,c) for c,n in ringBand.items() if max(abs(a-b) for a,b in zip(c,ring)) <= 3]
    assert matches, (receipt, ring, ringBand)
    ring = max(matches)[1]
    assert ringBand[ring]>10 and ratio(ring,outer)>=3, (receipt,ring,outer,ringBand)
    if action:
        leftOuter=palette(img,(x-8,y+h*.35,x-5,y+h*.65)).most_common(1)[0][0]
        left=palette(img,(x-4,y+h*.35,x-1,y+h*.65))
        leftColor = max((n,c) for c,n in left.items() if max(abs(a-b) for a,b in zip(c,ring)) <= 3)[1]
        assert left[leftColor]>10 and ratio(leftColor,leftOuter)>=3, (receipt, ring, leftOuter, left)
    info={'paintedRing':ring,'ringPixels':ringBand[ring],'adjacentSurface':outer,'ringContrast':ratio(ring,outer)}
    if action: info.update({'leftRingContrast':ratio(leftColor,leftOuter),'leftRingPixels':left[leftColor],'paintedText':text,'background':bg,'textPixels':label[text],'textContrast':ratio(text,bg)})
    report[receipt.stem]=info
assert len(report)==8
print(json.dumps(report,indent=2))
