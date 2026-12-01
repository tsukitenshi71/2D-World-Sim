"""Pack SpriteKiln renders (art/sk/**/out/<name>/<name>.png+json) into game atlases.

characters -> public/assets/characters.png/json, creatures -> public/assets/creatures.png/json
Frame names: <name>_<anim>_<dir>_<i>. Only s,se,e,ne,n are stored; the game mirrors sw,w,nw.
Each atlas JSON also gets "anims": {name: {anim: {n, ms:[...], loop}}}.
"""
import json, os, sys, glob
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from px import Canvas, Atlas

OUT = sys.argv[1] if len(sys.argv) > 1 else 'public/assets'
ROOT = os.path.join(os.path.dirname(__file__), 'sk')

def export(kind, atlas_name):
    at = Atlas(2048)
    anims = {}
    for spec in sorted(glob.glob(f'{ROOT}/{kind}/*/*.yaml')):
        name = os.path.splitext(os.path.basename(spec))[0]
        d = os.path.join(os.path.dirname(spec), 'out', name)
        jp = os.path.join(d, f'{name}.json')
        if not os.path.exists(jp):
            print('  (not rendered)', name); continue
        meta = json.load(open(jp))
        img = np.array(Image.open(os.path.join(d, f'{name}.png')).convert('RGBA'))
        piv = meta['spritekiln']['pivot']
        info = {}
        for fname, f in meta['frames'].items():
            r = f['frame']
            cv = Canvas(r['w'], r['h'])
            cv.a = img[r['y']:r['y'] + r['h'], r['x']:r['x'] + r['w']].copy()
            at.add(f'{name}_{fname}', cv, round(piv['x']), round(piv['y']))
            anim, dr, i = fname.rsplit('_', 2)
            a = info.setdefault(anim, {'n': 0, 'ms': [], 'loop': True})
            if dr == 's':
                a['n'] += 1; a['ms'].append(f['duration'])
        for a, v in meta['spritekiln'].get('animations', {}).items():
            if a in info:
                info[a]['loop'] = v.get('loop', True)
                ev = v.get('events')
                if ev:
                    info[a]['events'] = ev
        anims[name] = info
        print(f'  {name}: ' + ', '.join(f'{k}({v["n"]})' for k, v in info.items()))
    n, H = at.save(f'{OUT}/{atlas_name}.png', f'{OUT}/{atlas_name}.json')
    j = json.load(open(f'{OUT}/{atlas_name}.json'))
    j['anims'] = anims
    json.dump(j, open(f'{OUT}/{atlas_name}.json', 'w'), separators=(',', ':'))
    print(f'{atlas_name}: {n} frames, 2048x{H}')

if __name__ == '__main__':
    export('characters', 'characters')
    export('creatures', 'creatures')
