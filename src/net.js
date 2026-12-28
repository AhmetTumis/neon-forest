// The mycelium as a living net. Every grown tree and every rotting log is a place it feeds; it runs from each to those neighbours
// that have nobody standing between them, bending towards the damp. Where such a thread crosses wet, shaded ground, mushrooms come up.
import { rng, clamp, WALK, Grid } from './world.js';
export function weave(trees, logs, eco, seed = 404) {
  const r = rng(seed),
    N = [...trees.filter((t) => t.scale > 0.62).map((t) => [t.pos.x, t.pos.z]), ...logs.map((w) => [w.x, w.z])].filter(
      (p) => Math.hypot(p[0], p[1]) < WALK + 6,
    ),
    D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]),
    paths = [],
    knots = [],
    NG = new Grid(6);
  N.forEach((p, i) => NG.add(p[0], p[1], i));
  for (let i = 0; i < N.length; i++) {
    const by = NG.near(N[i][0], N[i][1], 12).sort((a, b) => a - b);
    for (const j of by) {
      if (j <= i) continue;
      const d = D(N[i], N[j]);
      if (d > 12 || by.some((k) => k !== i && k !== j && D(N[k], N[i]) < d && D(N[k], N[j]) < d)) continue;
      const [ax, az] = N[i],
        [bx, bz] = N[j],
        nx = -(bz - az) / d,
        nz = (bx - ax) / d;
      let o = 0,
        w = -1;
      for (let e = -3; e <= 3; e++) {
        const q = e * d * 0.09,
          v = eco.wet((ax + bx) / 2 + nx * q, (az + bz) / 2 + nz * q) - Math.abs(e) * 0.02;
        if (v > w) {
          w = v;
          o = q;
        }
      }
      const mx = (ax + bx) / 2 + nx * o,
        mz = (az + bz) / 2 + nz * o;
      paths.push([ax, az, mx, mz], [mx, mz, bx, bz]);
      const L = eco.light(mx, mz),
        p = clamp((w - 0.35) * 1.6, 0, 1) * (1 - 0.6 * L) * (0.75 + eco.moss(mx, mz));
      if (r() < p * 0.62) knots.push([mx, mz, w]);
    }
  }
  return { paths, knots };
}
// who feels it when one is touched: the closest first, fading as it goes
export function neighbours(m, mush) {
  const o = [];
  for (const q of mush) {
    if (q === m || !q.top) continue;
    const d = Math.hypot(q.pos.x - m.pos.x, q.pos.z - m.pos.z);
    if (d > 0.25 && d < 8.5) o.push([d, q]);
  }
  return o.sort((a, b) => a[0] - b[0]).slice(0, 26);
}
