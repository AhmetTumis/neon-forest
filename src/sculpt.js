// Worker: wood as one implicit volume. Limbs are melted together where they meet, then the
// surface is skinned with naive surface nets, so every fork and root is one continuous skin.
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  lerp = (a, b, t) => a + (b - a) * t,
  ss = (a, b, x) => {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
const P = new Uint8Array(512);
{
  let s = 7;
  for (let i = 0; i < 256; i++) P[i] = i;
  for (let i = 255; i > 0; i--) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const j = s % (i + 1),
      t = P[i];
    P[i] = P[j];
    P[j] = t;
  }
  for (let i = 0; i < 256; i++) P[256 + i] = P[i];
}
const G = (h, x, y, z) => {
  h &= 15;
  const u = h < 8 ? x : y,
    v = h < 4 ? y : h === 12 || h === 14 ? x : z;
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
};
export function noise3(x, y, z) {
  const X = Math.floor(x),
    Y = Math.floor(y),
    Z = Math.floor(z);
  x -= X;
  y -= Y;
  z -= Z;
  const f = (t) => t * t * t * (t * (t * 6 - 15) + 10),
    u = f(x),
    v = f(y),
    w = f(z),
    a = P[X & 255] + (Y & 255),
    aa = P[a & 255] + (Z & 255),
    ab = P[(a + 1) & 255] + (Z & 255),
    b = P[(X + 1) & 255] + (Y & 255),
    ba = P[b & 255] + (Z & 255),
    bb = P[(b + 1) & 255] + (Z & 255);
  return lerp(
    lerp(
      lerp(G(P[aa], x, y, z), G(P[ba], x - 1, y, z), u),
      lerp(G(P[ab], x, y - 1, z), G(P[bb], x - 1, y - 1, z), u),
      v,
    ),
    lerp(
      lerp(G(P[aa + 1], x, y, z - 1), G(P[ba + 1], x - 1, y, z - 1), u),
      lerp(G(P[ab + 1], x, y - 1, z - 1), G(P[bb + 1], x - 1, y - 1, z - 1), u),
      v,
    ),
    w,
  );
}

// caps: 16 floats each  a.xyz ra  b.xyz rb  sa sb  nA.xyz nB.xyz ; chain: id per cap ; blend: melt radius per chain
export function sculpt({ caps, chain, blend, h, lump }) {
  const n = chain.length,
    B = Math.max(0.12, h * 2.5),
    lo = [1e9, 1e9, 1e9],
    hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++)
    for (const o of [0, 4])
      for (let k = 0; k < 3; k++) {
        const c = caps[i * 16 + o + k],
          r = caps[i * 16 + o + 3] + B + h * 2;
        lo[k] = Math.min(lo[k], c - r);
        hi[k] = Math.max(hi[k], c + r);
      }
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1,
    ny = Math.ceil((hi[1] - lo[1]) / h) + 1,
    nz = Math.ceil((hi[2] - lo[2]) / h) + 1,
    N = nx * ny * nz,
    D = new Float32Array(N).fill(B),
    E = new Float32Array(N),
    M = new Int32Array(N).fill(-1);
  let touched = [];
  const fold = (c) => {
    const k = blend[c];
    for (const q of touched) {
      const a = D[q],
        b = E[q],
        m = Math.max(k - Math.abs(a - b), 0) / k;
      D[q] = Math.min(a, b) - (m * m * m * k) / 6;
    }
    touched = [];
  };
  for (let i = 0; i < n; i++) {
    const o = i * 16,
      ax = caps[o],
      ay = caps[o + 1],
      az = caps[o + 2],
      ra = caps[o + 3],
      bx = caps[o + 4],
      by = caps[o + 5],
      bz = caps[o + 6],
      rb = caps[o + 7],
      dx = bx - ax,
      dy = by - ay,
      dz = bz - az,
      L = dx * dx + dy * dy + dz * dz || 1e-9,
      R = Math.max(ra, rb) + B,
      c = chain[i];
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - R - lo[0]) / h)),
      x1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + R - lo[0]) / h)),
      y0 = Math.max(0, Math.floor((Math.min(ay, by) - R - lo[1]) / h)),
      y1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + R - lo[1]) / h)),
      z0 = Math.max(0, Math.floor((Math.min(az, bz) - R - lo[2]) / h)),
      z1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz) + R - lo[2]) / h));
    for (let z = z0; z <= z1; z++)
      for (let y = y0; y <= y1; y++) {
        let q = (z * ny + y) * nx + x0;
        const py = lo[1] + y * h - ay,
          pz = lo[2] + z * h - az;
        for (let x = x0; x <= x1; x++, q++) {
          const px = lo[0] + x * h - ax,
            t = clamp((px * dx + py * dy + pz * dz) / L, 0, 1),
            ex = px - dx * t,
            ey = py - dy * t,
            ez = pz - dz * t,
            r = ra + (rb - ra) * t,
            e2 = ex * ex + ey * ey + ez * ez;
          if (e2 > (r + B) * (r + B)) continue;
          const d = Math.sqrt(e2) - r;
          if (M[q] !== c) {
            M[q] = c;
            E[q] = d;
            touched.push(q);
          } else if (d < E[q]) E[q] = d;
        }
      }
    if (i === n - 1 || chain[i + 1] !== c) fold(c);
  }
  // surface nets
  const id = M.fill(-1),
    pos = [],
    idx = [],
    sy = nx,
    sz = nx * ny,
    C = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1],
    ED = [
      [0, 1],
      [2, 3],
      [4, 5],
      [6, 7],
      [0, 2],
      [1, 3],
      [4, 6],
      [5, 7],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ];
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++) {
      let q = (z * ny + y) * nx;
      for (let x = 0; x < nx - 1; x++, q++) {
        let m = 0;
        for (let k = 0; k < 8; k++) if (D[q + C[k]] < 0) m |= 1 << k;
        if (m === 0 || m === 255) continue;
        let X = 0,
          Y = 0,
          Z = 0,
          c = 0;
        for (const [a, b] of ED) {
          if (((m >> a) & 1) === ((m >> b) & 1)) continue;
          const da = D[q + C[a]],
            db = D[q + C[b]],
            t = da / (da - db);
          X += lerp(a & 1, b & 1, t);
          Y += lerp((a >> 1) & 1, (b >> 1) & 1, t);
          Z += lerp(a >> 2, b >> 2, t);
          c++;
        }
        id[q] = pos.length / 3;
        pos.push(lo[0] + (x + X / c) * h, lo[1] + (y + Y / c) * h, lo[2] + (z + Z / c) * h);
      }
    }
  const quad = (a, b, c, d, f) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    f ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c);
  };
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const q = (z * ny + y) * nx + x,
          s = D[q] < 0;
        if (s !== D[q + 1] < 0) quad(id[q - sy - sz], id[q - sz], id[q], id[q - sy], s);
        if (s !== D[q + sy] < 0) quad(id[q - 1 - sz], id[q - 1], id[q], id[q - sz], s);
        if (s !== D[q + sz] < 0) quad(id[q - 1 - sy], id[q - sy], id[q], id[q - 1], s);
      }
  const V = pos.length / 3,
    p = new Float32Array(pos),
    nor = new Float32Array(V * 3),
    aA = new Float32Array(V * 4),
    ao = new Float32Array(V);
  const at = (x, y, z) => {
    const X = clamp((x - lo[0]) / h, 0, nx - 1.001),
      Y = clamp((y - lo[1]) / h, 0, ny - 1.001),
      Z = clamp((z - lo[2]) / h, 0, nz - 1.001),
      i = X | 0,
      j = Y | 0,
      k = Z | 0,
      u = X - i,
      v = Y - j,
      w = Z - k,
      q = (k * ny + j) * nx + i;
    return lerp(
      lerp(lerp(D[q], D[q + 1], u), lerp(D[q + sy], D[q + sy + 1], u), v),
      lerp(lerp(D[q + sz], D[q + sz + 1], u), lerp(D[q + sz + sy], D[q + sz + sy + 1], u), v),
      w,
    );
  };
  // bucket the capsules so each vertex only asks its neighbours
  const cell = 0.5,
    bk = new Map(),
    key = (x, y, z) => ((x + 64) * 128 + y + 64) * 128 + z + 64;
  for (let i = 0; i < n; i++) {
    const o = i * 16,
      R = Math.max(caps[o + 3], caps[o + 7]) + 0.25,
      r = (k) => [
        Math.floor((Math.min(caps[o + k], caps[o + 4 + k]) - R) / cell),
        Math.floor((Math.max(caps[o + k], caps[o + 4 + k]) + R) / cell),
      ],
      [a, b] = r(0),
      [c, d] = r(1),
      [e, f] = r(2);
    for (let x = a; x <= b; x++)
      for (let y = c; y <= d; y++)
        for (let z = e; z <= f; z++) {
          const K = key(x, y, z);
          let l = bk.get(K);
          if (!l) bk.set(K, (l = []));
          l.push(i);
        }
  }
  for (let v = 0; v < V; v++) {
    const x = p[v * 3],
      y = p[v * 3 + 1],
      z = p[v * 3 + 2],
      e = h * 0.6;
    let gx = at(x + e, y, z) - at(x - e, y, z),
      gy = at(x, y + e, z) - at(x, y - e, z),
      gz = at(x, y, z + e) - at(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    gx /= l;
    gy /= l;
    gz /= l;
    let o1 = 0;
    for (const [s, w] of [
      [0.045, 0.5],
      [0.1, 0.5],
    ])
      o1 += w * clamp((s - at(x + gx * s, y + gy * s, z + gz * s)) / s, 0, 1);
    ao[v] = clamp(1 - o1 * 1.15, 0.12, 1);
    let d1 = 1e9,
      d2 = 1e9,
      c1 = -1,
      bi = 0,
      bt = 0;
    const lst = bk.get(key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell))) || [];
    for (const i of lst) {
      const o = i * 16,
        dx = caps[o + 4] - caps[o],
        dy = caps[o + 5] - caps[o + 1],
        dz = caps[o + 6] - caps[o + 2],
        px = x - caps[o],
        py = y - caps[o + 1],
        pz = z - caps[o + 2],
        t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1e-9), 0, 1),
        d = Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - lerp(caps[o + 3], caps[o + 7], t);
      if (d < d1) {
        if (chain[i] !== c1) d2 = d1;
        d1 = d;
        c1 = chain[i];
        bi = i;
        bt = t;
      } else if (chain[i] !== c1 && d < d2) d2 = d;
    }
    // rest coordinates: where this skin would be if the limb were straightened, so bark always runs along the wood
    const o = bi * 16,
      r = lerp(caps[o + 3], caps[o + 7], bt);
    let dx = caps[o + 4] - caps[o],
      dy = caps[o + 5] - caps[o + 1],
      dz = caps[o + 6] - caps[o + 2];
    const dl = Math.hypot(dx, dy, dz) || 1;
    dx /= dl;
    dy /= dl;
    dz /= dl;
    const ex = x - lerp(caps[o], caps[o + 4], bt),
      ey = y - lerp(caps[o + 1], caps[o + 5], bt),
      ez = z - lerp(caps[o + 2], caps[o + 6], bt),
      q = [0, 1, 2].map((k) => lerp(caps[o + 10 + k], caps[o + 13 + k], bt)),
      bx = dy * q[2] - dz * q[1],
      by = dz * q[0] - dx * q[2],
      bz = dx * q[1] - dy * q[0],
      cu = ex * q[0] + ey * q[1] + ez * q[2],
      cv = ex * bx + ey * by + ez * bz,
      cl = Math.hypot(cu, cv) || 1;
    aA[v * 4] = lerp(caps[o + 8], caps[o + 9], bt) + clamp(ex * dx + ey * dy + ez * dz, -0.2, 0.2);
    aA[v * 4 + 1] = (cu / cl) * r;
    aA[v * 4 + 2] = (cv / cl) * r;
    aA[v * 4 + 3] = -(1 - ss(0, 0.035 + r * 0.22, d2 - d1));
    // slow growth forms: flutes, burls, swellings
    const m =
      lump *
      Math.min(r, 0.26) *
      (0.55 * noise3(x * 3.1, y * 1.1, z * 3.1) +
        0.45 * noise3(x * 6.3 + 9, y * 2.6, z * 6.3) +
        0.55 * Math.pow(Math.max(0, noise3(x * 2.1 + 40, y * 2.1, z * 2.1)), 2) * 2 +
        0.16 * noise3(x * 15, y * 7, z * 15));
    p[v * 3] += gx * m;
    p[v * 3 + 1] += gy * m;
    p[v * 3 + 2] += gz * m;
  }
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3,
      b = idx[i + 1] * 3,
      c = idx[i + 2] * 3,
      ux = p[b] - p[a],
      uy = p[b + 1] - p[a + 1],
      uz = p[b + 2] - p[a + 2],
      vx = p[c] - p[a],
      vy = p[c + 1] - p[a + 1],
      vz = p[c + 2] - p[a + 2],
      X = uy * vz - uz * vy,
      Y = uz * vx - ux * vz,
      Z = ux * vy - uy * vx;
    for (const k of [a, b, c]) {
      nor[k] += X;
      nor[k + 1] += Y;
      nor[k + 2] += Z;
    }
  }
  for (let v = 0; v < V; v++) {
    const k = v * 3,
      l = Math.hypot(nor[k], nor[k + 1], nor[k + 2]) || 1;
    nor[k] /= l;
    nor[k + 1] /= l;
    nor[k + 2] /= l;
  }
  return { pos: p, nor, aA, ao, idx: new Uint32Array(idx) };
}
if (typeof WorkerGlobalScope !== 'undefined')
  onmessage = (e) => {
    try {
      const m = sculpt(e.data.job);
      postMessage({ id: e.data.id, m }, [m.pos.buffer, m.nor.buffer, m.aA.buffer, m.ao.buffer, m.idx.buffer]);
    } catch (err) {
      postMessage({ id: e.data.id, err: String(err) });
    }
  };
