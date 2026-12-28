# The light maps at half their width, for phones: bake/x.webp -> bake/xS.webp.   python3 tools/small.py bake     (needs numpy, brew install webp)
import numpy as np, subprocess, sys, os, re, struct, zlib
d = sys.argv[1]
def read(f):   # dwebp's PAM: a few lines of text, then the bytes; nothing is multiplied by alpha
    b = subprocess.run(['dwebp', '-quiet', '-pam', f, '-o', '-'], check=True, capture_output=True).stdout; i = b.index(b'ENDHDR\n') + 7; g = lambda k: int(re.search(k + rb' (\d+)', b[:i])[1]); return np.frombuffer(b, np.uint8, offset=i).reshape(g(b'HEIGHT'), g(b'WIDTH'), g(b'DEPTH'))
for n in ('sky', 'sky10', 'moon', 'neonA', 'neonB', 'direct'):
    a = read(f'{d}/{n}.webp'); ch = 4 if n == 'direct' else 3 if a.shape[2] == 4 and a[..., 3].min() == 255 else a.shape[2]; a = a[..., :ch].astype(np.float32) ** 2   # kept as square roots, so they are averaged as light
    h, w = a.shape[0] // 2, a.shape[1] // 2; o = (np.sqrt(a.reshape(h, 2, w, 2, ch).mean((1, 3))) + .5).astype(np.uint8); t = f'{d}/{n}S.png'
    raw = b''.join(b'\0' + o[y].tobytes() for y in range(h)); c = lambda k, v: struct.pack('>I', len(v)) + k + v + struct.pack('>I', zlib.crc32(k + v))
    open(t, 'wb').write(b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6 if ch == 4 else 2, 0, 0, 0)) + c(b'IDAT', zlib.compress(raw, 1)) + c(b'IEND', b''))
    subprocess.run(['cwebp', '-quiet', '-lossless', '-exact', '-m', '4', '-q', '75', t, '-o', f'{d}/{n}S.webp'], check=True); os.remove(t); print(n + 'S', w, ch, os.path.getsize(f'{d}/{n}S.webp'))
