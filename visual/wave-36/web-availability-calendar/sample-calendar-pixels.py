"""Replay caption/focus contrast using actually painted pixel colors, not only DOM styles."""
from collections import Counter
import json
import math
from pathlib import Path
import re
import sys
from PIL import Image

def color(style):
    return tuple(int(c) for c in re.findall(r'\d+', style)[:3])

def luminance(rgb):
    pre = [value/255 for value in rgb]
    return sum(w * (c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4) for w,c in zip((.2126,.7152,.0722),pre))

def contrast(a,b):
    low,high=sorted([luminance(a), luminance(b)])
    return round((high+.05)/(low+.05),3)

def palette(im, rect):
    return Counter(im.crop(tuple(map(round,rect))).get_flattened_data())

def focused_ring(im, rect, background, fixed):
    x,y,w,h = (rect[k] for k in ('x','y','w','h'))
    band=Counter()
    for bounds in [(x+w*.34,y-3,x+w*.66,y), (x-3,y+h*.35,x,y+h*.65), (x+w,y+h*.35,x+w+3,y+h*.65)]:
        band.update(palette(im,bounds))
    ink=color(rect['outline'])
    n=band[ink]
    if fixed:
        assert n>5 and contrast(ink, background)>=3, (ink,n,background,rect,band.most_common(4))
    return {'paintedRing': list(ink) if n else None, 'observedPixels': n, 'ringContrast': contrast(ink,background) if n else None}

def measured(im, rect, role, fixed, state):
    x,y,w,h = (rect[k] for k in ('x','y','w','h'))
    if role=='nav':
        crop=(x+w/2-9,y+h/2-9,x+w/2+9,y+h/2+9)
    elif role in ('header','weekday'):
        crop=(x+1,y+1,x+w-1,y+h-1)
    else:
        inset_x=3
        crop=(x+inset_x,y+h*.18,x+w-inset_x,y+h*.82)
    samples=palette(im,crop)
    bg=samples.most_common(1)[0][0]
    nominal=color(rect['ink'])
    expected=tuple(round(c*float(rect['opacity'])+b*(1-float(rect['opacity']))) for c,b in zip(nominal,bg))
    exact=samples[expected]
    rgb=expected if exact else min(samples, key=lambda rgb:sum((c-b)**2 for c,b in zip(rgb,expected)))
    n=samples[rgb]
    if fixed:
        assert exact>0 and contrast(rgb,bg)>=(3 if role=='nav' else 4.5), (state,role,rgb,bg,n,rect,samples.most_common(8))
    result={'background':bg,'observedInk':rgb,'nominalCompositeInk':expected,'inkPixels':n,'contrast':contrast(rgb,bg),'width':rect['w'],'height':rect['h']}
    if role=='normal' and state=='selected-focus' and fixed:
        result['focus']=focused_ring(im, rect, bg, True)
    return result

folder=Path(sys.argv[1])
out={}
for p in sorted(folder.glob('*.json')):
    if not (p.name.startswith('after-') or p.name.startswith('before-')) or p.stem.endswith('facts'):
        continue
    if p.stem.endswith('selected-focus'):
        state='selected-focus'; names=['normal','selected']
    elif p.stem.endswith('recurring'):
        state='recurring';names=['preview']
    elif p.stem.endswith('base'):
        state='base';names=['header','weekday','nav','normal','previous','next','saved']
    else: continue
    layout=json.loads(p.read_text())['layout']
    img=Image.open(p.with_suffix('.png')).convert('RGB')
    out[p.stem]={role:measured(img,layout[role],role,p.name.startswith('after-'),state) for role in names}
assert len(out)==30, len(out)
print(json.dumps(out,indent=2))
