# Turns the baked arrays into the pictures the page loads.   python3 pack.py work bake     (values are kept as square roots, 8 bits)
import numpy as np, sys, json, zlib, struct, hashlib, subprocess, os
src, out = sys.argv[1:3]; MAX = {}
def png(name, a):
    h, w, ch = a.shape; raw = b''.join(b'\0' + a[y].tobytes() for y in range(h)); c = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    open(f'{out}/{name}.png', 'wb').write(b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6 if ch == 4 else 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(raw, 9)) + c(b'IEND', b''))
    subprocess.run(['cwebp', '-quiet', '-lossless', '-exact', '-m', '4', '-q', '75', f'{out}/{name}.png', '-o', f'{out}/{name}.webp'], check=True); os.remove(f'{out}/{name}.png')   # the same picture to the last bit, a third smaller (brew install webp)
def smooth(a, s):   # what is left of the path tracer's grain
    if s <= 0: return a
    r = int(s * 3 + 1); k = np.exp(-.5 * (np.arange(-r, r + 1) / s) ** 2); k /= k.sum()
    for ax in (0, 1): p = np.pad(a, [(r, r) if i == ax else (0, 0) for i in range(3)], 'edge'); a = sum(w * np.take(p, np.arange(a.shape[ax]) + i, ax) for i, w in enumerate(k))
    return a
for group, names, s in (('sky', ('sky', 'sky10'), .7), ('moon', ('moon',), 1.0), ('neon', ('neonA', 'neonB'), .8)):
    A = {n: smooth(np.load(f'{src}/{n}.npy').astype(np.float64), s) for n in names}; m = 1. if group == 'sky' else float(max(np.percentile(a.max(2), 99.99) for a in A.values())); MAX[group] = round(m, 5)
    for n, a in A.items(): png(n, (np.sqrt(np.clip(a / m, 0, 1)) * 255 + .5).astype(np.uint8)); print(n, 'max', m)
d = smooth(np.load(f'{src}/direct.npy').astype(np.float64), .6); png('direct', (np.sqrt(np.clip(d, 0, 1)) * 255 + .5).astype(np.uint8)); print('direct', d.mean((0, 1)))
info = json.load(open(f'{src}/world.json'))['info']; info['max'] = MAX; info['id'] = hashlib.md5(json.dumps(info).encode()).hexdigest()[:8]; json.dump(info, open(f'{out}/info.json', 'w'), separators=(',', ':'))
