// The land, shaped by water. Rain falls on every square metre, finds its way down to the sea and takes a little soil along;
// after enough of it there are valleys, and the largest of them has a stream. Everything else asks the land where it belongs:
// the clearing lies where it is most level, the path goes where walking is easiest, pools and the cave where the shore is hard rock.
// No coordinates are written down here, only what each thing likes.
export function carve({ rng, noise2, raw, shoreZ, clamp, lerp, sstep }, seed) {
  const G = 480,
    H = 240,
    r = rng(seed),
    n = G * G,
    inl = (x, z) => z - shoreZ(x),
    px = (i) => i + 0.5 - H;
  const h = new Float64Array(n),
    u = new Float32Array(n),
    r0 = new Float32Array(n);
  for (let j = 0; j < G; j++)
    for (let i = 0; i < G; i++) {
      const k = j * G + i,
        x = px(i),
        z = px(j);
      u[k] = inl(x, z);
      r0[k] = raw(x, z);
      h[k] =
        r0[k] +
        0.02 * Math.min(110, Math.max(0, u[k] - 14)) +
        noise2(x * 0.021 + 60, z * 0.021) * 1.5 * sstep(14, 40, u[k]) +
        noise2(x * 0.01 + 20, z * 0.01 + 7) * 2.6 * sstep(50, 120, u[k]);
    }
  // ---- water always finds a way down: cells are visited from the sea upwards, each remembers whom it drains to ----
  const to = new Int32Array(n),
    ord = new Int32Array(n),
    acc = new Float32Array(n),
    hf = new Float64Array(n),
    seen = new Uint8Array(n),
    hq = new Int32Array(n + 8);
  let N = 0;
  const flow = () => {
    let m = 0;
    N = 0;
    seen.fill(0);
    const push = (k) => {
        let c = m++;
        while (c) {
          const p = (c - 1) >> 1;
          if (hf[hq[p]] <= hf[k]) break;
          hq[c] = hq[p];
          c = p;
        }
        hq[c] = k;
      },
      pop = () => {
        const o = hq[0],
          k = hq[--m];
        let c = 0;
        for (;;) {
          let q = c * 2 + 1;
          if (q >= m) break;
          if (q + 1 < m && hf[hq[q + 1]] < hf[hq[q]]) q++;
          if (hf[hq[q]] >= hf[k]) break;
          hq[c] = hq[q];
          c = q;
        }
        hq[c] = k;
        return o;
      };
    for (let k = 0; k < n; k++)
      if (u[k] > 2 && u[k] <= 3.6) {
        hf[k] = h[k];
        to[k] = -1;
        seen[k] = 1;
        push(k);
      }
    while (m) {
      const k = pop(),
        i = k % G,
        j = (k / G) | 0;
      ord[N++] = k;
      for (let b = -1; b < 2; b++)
        for (let a = -1; a < 2; a++) {
          const I = i + a,
            J = j + b,
            q = J * G + I;
          if (I < 0 || J < 0 || I >= G || J >= G || seen[q] || u[q] < 3) continue;
          seen[q] = 1;
          hf[q] = Math.max(h[q], hf[k] + 2e-4 * (a && b ? 1.4 : 1));
          to[q] = k;
          push(q);
        }
    }
    for (let i = 0; i < N; i++) acc[ord[i]] = 1;
    for (let i = N - 1; i >= 0; i--) {
      const k = ord[i];
      if (to[k] >= 0) acc[to[k]] += acc[k];
    }
  };
  for (let it = 0; it < 12; it++) {
    flow();
    for (let i = 0; i < N; i++) {
      const k = ord[i],
        t = to[k];
      if (t < 0) continue;
      h[k] += (hf[k] - h[k]) * 0.35;
      const F = 0.0065 * Math.sqrt(Math.min(acc[k], 4000)) * sstep(4, 12, u[k]);
      if (h[k] > h[t]) h[k] = (h[k] + F * h[t]) / (1 + F);
    }
    for (let j = 1; j < G - 1; j++)
      for (let i = 1; i < G - 1; i++) {
        const k = j * G + i;
        if (u[k] > 6) h[k] += ((h[k - 1] + h[k + 1] + h[k - G] + h[k + G]) * 0.25 - h[k]) * 0.1;
      } // soil creeps
  }
  flow();
  const at = (A, x, z) => {
    const i = clamp(x + H - 0.5, 0, G - 1.001),
      j = clamp(z + H - 0.5, 0, G - 1.001),
      a = i | 0,
      b = j | 0,
      f = i - a,
      g = j - b,
      k = b * G + a;
    return lerp(lerp(A[k], A[k + 1], f), lerp(A[k + G], A[k + G + 1], f), g);
  };

  // ---- the stream: the largest water that reaches the shore within walking distance, followed back to its spring ----
  // the first is the one you meet; the others are the largest waters further along the coast
  const mouths = [];
  for (let q = 0; q < 3; q++) {
    let mouth = -1,
      best = 0;
    for (let k = 0; k < n; k++)
      if (to[k] === -1 && seen[k]) {
        const X = px(k % G),
          x = Math.abs(X),
          w =
            acc[k] *
            (q
              ? (1 - sstep(150, 175, x)) * (mouths.every((m) => Math.abs(px(m % G) - X) > 75) ? 1 : 0)
              : sstep(8, 16, x) * (1 - 0.9 * sstep(18, 40, x)) * (1 - sstep(45, 68, x)));
        if (w > best) {
          best = w;
          mouth = k;
        }
      }
    if (mouth >= 0) mouths.push(mouth);
  }
  const kids = new Map();
  for (let i = 0; i < N; i++) {
    const k = ord[i],
      t = to[k];
    if (t >= 0 && acc[k] > (acc[kids.get(t)] || 0)) kids.set(t, k);
  }
  const soft = (L) => {
    const o = [L[0]];
    for (let i = 0; i < L.length - 1; i++) {
      const a = L[i],
        b = L[i + 1];
      o.push(
        a.map((v, k) => lerp(v, b[k], 0.25)),
        a.map((v, k) => lerp(v, b[k], 0.75)),
      );
    }
    o.push(L[L.length - 1]);
    return o;
  };
  const even = (L, d) => {
    const o = [L[0]];
    let q = L[0].slice(),
      i = 1;
    while (i < L.length) {
      const l = Math.hypot(L[i][0] - q[0], L[i][1] - q[1]);
      if (l < d) {
        i++;
        continue;
      }
      q = q.map((v, k) => lerp(v, L[i][k], d / l));
      o.push(q);
    }
    return o;
  };
  const trace = (mouth) => {
    let P = [];
    for (let k = mouth; k !== undefined && acc[k] > 170 && P.length < 230; k = kids.get(k))
      P.push([px(k % G), px((k / G) | 0), acc[k]]);
    if (P.length < 24) return null;
    {
      const m = P[0];
      P.unshift([m[0], shoreZ(m[0]) - 0.5, m[2]]);
    }
    P = P.filter((p, i) => i % 3 === 0 || i === P.length - 1);
    P = even(soft(soft(soft(P))), 0.6);
    P = P.map((p, i) => {
      const a = P[Math.max(0, i - 1)],
        b = P[Math.min(P.length - 1, i + 1)],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        s = noise2(i * 0.085, 31) * 1.5 * sstep(4, 14, i);
      return [p[0] - ((b[1] - a[1]) / l) * s, p[1] + ((b[0] - a[0]) / l) * s, p[2]];
    });
    // riffles and pools take turns; the surface never rises on its way to the sea
    let wl = P.map((p) => {
      let m = 1e9;
      for (let a = 0; a < 6.28; a += 0.785) m = Math.min(m, at(h, p[0] + Math.cos(a), p[1] + Math.sin(a)));
      return Math.min(m, at(h, p[0], p[1])) - 0.12;
    });
    for (let i = wl.length - 2; i >= 0; i--) wl[i] = Math.min(wl[i], wl[i + 1]);
    for (let q = 0; q < 14; q++)
      wl = wl.map((v, i) => (wl[Math.max(0, i - 1)] + v * 2 + wl[Math.min(wl.length - 1, i + 1)]) / 4);
    const stream = P.map((p, i) => {
      const U = inl(p[0], p[1]),
        beach = 1 - sstep(4, 12, U),
        pool = sstep(0.02, 0.42, noise2(i * 0.062 + 9, 4)) * (1 - beach),
        end = sstep(0, 9, P.length - 1 - i),
        w = clamp(0.24 + 0.0125 * Math.sqrt(p[2]), 0.38, 1.0) * (0.35 + 0.65 * end) * (1 + 0.55 * pool + 0.5 * beach);
      const sand = raw(p[0], p[1]) - 0.035;
      return {
        x: p[0],
        z: p[1],
        w,
        d: lerp(0.13 + 0.24 * pool, 0.06, beach),
        y: lerp(wl[i], sand, beach),
        pool,
        s: i * 0.6,
        a: p[2],
      };
    });
    for (let i = 1; i < stream.length; i++) stream[i].y = Math.max(stream[i].y, stream[i - 1].y + 5e-4);
    stream.forEach((p, i) => {
      const a = stream[Math.max(0, i - 2)],
        b = stream[Math.min(stream.length - 1, i + 2)];
      p.fall = (b.y - a.y) / Math.max(0.6, b.s - a.s);
    });
    return stream;
  };
  const streams = mouths.map(trace).filter(Boolean),
    stream = streams.flat();

  // ---- what is carved is kept as a difference to the plain land, on half-metre squares ----
  const M = 960,
    D = new Float32Array(M * M),
    SD = new Float32Array(M * M).fill(30),
    SY = new Float32Array(M * M),
    qx = (i) => (i + 0.5) * 0.5 - H;
  for (let j = 0; j < M; j++)
    for (let i = 0; i < M; i++) {
      const x = qx(i),
        z = qx(j),
        U = inl(x, z);
      D[j * M + i] = U < 3 ? 0 : (at(h, x, z) - at(r0, x, z)) * sstep(3, 9, U);
    }
  const now = (x, z) => {
    const i = clamp((x + H) * 2 - 0.5, 0, M - 1.001),
      j = clamp((z + H) * 2 - 0.5, 0, M - 1.001),
      a = i | 0,
      b = j | 0,
      f = i - a,
      g = j - b,
      k = b * M + a;
    return raw(x, z) + lerp(lerp(D[k], D[k + 1], f), lerp(D[k + M], D[k + M + 1], f), g);
  };
  const each = (x, z, R, f) => {
    for (let j = Math.max(0, Math.floor((z - R + H) * 2)); j <= Math.min(M - 1, (z + R + H) * 2); j++)
      for (let i = Math.max(0, Math.floor((x - R + H) * 2)); i <= Math.min(M - 1, (x + R + H) * 2); i++) {
        const X = qx(i),
          Z = qx(j),
          d = Math.hypot(X - x, Z - z);
        if (d < R) f(j * M + i, d, X, Z);
      }
  };

  // ---- hard rock comes to the surface in places along the shore; the hardest of them makes a headland, and the sea has hollowed it ----
  const off = (x) => Math.min(...streams.map((s) => Math.abs(x - s[0].x))),
    hard = (x) =>
      sstep(-0.1, 0.42, noise2(x * 0.043 + 70, 3.3) + 0.25 * noise2(x * 0.13, 9)) *
      sstep(5, 12, off(x)) *
      sstep(3.5, 9, Math.abs(x));
  let cave = null;
  {
    let b = -1;
    for (let x = -66; x <= 66; x += 0.5) {
      const v =
        (hard(x) + 0.22 * r()) * sstep(18, 26, Math.abs(x)) * (1 - sstep(50, 64, Math.abs(x))) * sstep(12, 20, off(x));
      if (v > b) {
        b = v;
        cave = { x, z: shoreZ(x) + 6.2 };
      }
    }
  }
  {
    const e = 0.5,
      t = (shoreZ(cave.x + e) - shoreZ(cave.x - e)) / (2 * e);
    cave.yaw = Math.atan2(-t, 1) + (r() - 0.5) * 0.5;
    const fx = Math.sin(cave.yaw),
      fz = Math.cos(cave.yaw);
    each(cave.x + fx * 3.4, cave.z + fz * 3.4, 9, (k, d, X, Z) => {
      const back = (X - cave.x) * fx + (Z - cave.z) * fz,
        side = Math.abs((X - cave.x) * fz - (Z - cave.z) * fx);
      D[k] +=
        2.5 *
        Math.pow(1 - sstep(0, 9, d), 1.2) *
        Math.max(sstep(3.9, 5.8, back), 0.8 * sstep(2.1, 3.6, side) * sstep(-0.8, 1.8, back));
    });
  }

  // ---- the clearing: level, dry enough to sit, a short walk inland ----
  const circle = { x: 0, z: 0 };
  {
    let b = 1e9;
    for (let i = 0; i < 1500; i++) {
      const a = (r() - 0.5) * 2.4,
        d = 17 + r() * 18,
        x = Math.sin(a) * d,
        z = Math.cos(a) * d;
      if (stream.some((p) => Math.hypot(p.x - x, p.z - z) < 9.5) || inl(x, z) < 24) continue;
      let lo = 1e9,
        hi = -1e9;
      for (let q = 0; q < 12; q++) {
        const v = now(x + Math.cos(q * 0.524) * 6, z + Math.sin(q * 0.524) * 6);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      const c = hi - lo + Math.abs(d - 26) * 0.03 + r() * 0.1;
      if (c < b) {
        b = c;
        circle.x = x;
        circle.z = z;
      }
    }
    let m = 0;
    for (let q = 0; q < 16; q++)
      m += now(circle.x + Math.cos(q * 0.3927) * 5, circle.z + Math.sin(q * 0.3927) * 5) / 16;
    each(circle.x, circle.z, 11.2, (k, d, X, Z) => {
      D[k] += (m - now(X, Z)) * 0.88 * (1 - sstep(6.2, 11.2, d));
    });
  }

  // ---- places to rest, far apart: level ground deep in the wood. Paths will find them ----
  const rests = [];
  for (let q = 0; q < 7; q++) {
    let b = 1e9,
      s = null;
    for (let i = 0; i < 1600; i++) {
      const a = r() * 6.28318,
        d = 60 + r() * 118,
        x = Math.cos(a) * d,
        z = 4 + Math.sin(a) * d;
      if (
        inl(x, z) < 26 ||
        Math.hypot(x - circle.x, z - circle.z) < 55 ||
        rests.some((p) => Math.hypot(p.x - x, p.z - z) < 58) ||
        stream.some((p) => Math.hypot(p.x - x, p.z - z) < 8.5)
      )
        continue;
      let lo = 1e9,
        hi = -1e9;
      for (let k = 0; k < 8; k++) {
        const v = now(x + Math.cos(k * 0.785) * 5, z + Math.sin(k * 0.785) * 5);
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      const c = hi - lo + r() * 0.25;
      if (c < b) {
        b = c;
        s = { x, z, r: 4.6 + r() * 1.6 };
      }
    }
    if (s) {
      rests.push(s);
      const m = now(s.x, s.z);
      each(s.x, s.z, 9, (k, d, X, Z) => {
        D[k] += (m - now(X, Z)) * 0.7 * (1 - sstep(4, 9, d));
      });
    }
  }

  // ---- the streams' beds and banks ----
  for (const S of streams) {
    const hi = S.length - 1,
      B = new Int32Array(M * M).fill(-1),
      Q = new Float32Array(M * M).fill(30);
    S.forEach((p, i) =>
      each(p.x, p.z, p.w + 4, (k, d) => {
        if (d < Q[k] || B[k] < 0) {
          Q[k] = d;
          B[k] = i;
        }
      }),
    );
    for (let k = 0; k < M * M; k++) {
      if (B[k] < 0) continue;
      const i = B[k],
        X = qx(k % M),
        Z = qx((k / M) | 0),
        a = S[Math.max(0, i - 1)],
        b = S[Math.min(hi, i + 1)],
        l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2 || 1,
        t = clamp(((X - a.x) * (b.x - a.x) + (Z - a.z) * (b.z - a.z)) / l2, 0, 1),
        d = Math.hypot(X - lerp(a.x, b.x, t), Z - lerp(a.z, b.z, t)),
        w = lerp(a.w, b.w, t),
        y = lerp(a.y, b.y, t),
        dp = lerp(a.d, b.d, t);
      if (d - w < SD[k]) {
        SD[k] = d - w;
        SY[k] = y;
      }
      const U = inl(X, Z);
      if (U < 1) continue;
      const land = raw(X, Z) + D[k],
        q = d / w,
        bed = q < 1 ? y - dp * (1 - q * q) : y + (d - w) * 0.35;
      let v = lerp(bed, land, sstep(w * 0.9, w + 2.4, d));
      if (d > w && d < w + 3) v = Math.max(v, y + 0.1 * sstep(w, w + 0.7, d));
      D[k] = v - raw(X, Z);
    }
  }

  // ---- the path: the easiest walk from the sea to the clearing ----
  const cost = new Float32Array(n);
  const sd = (x, z) => SD[clamp(Math.floor((z + H) * 2), 0, M - 1) * M + clamp(Math.floor((x + H) * 2), 0, M - 1)];
  const path = [],
    paths = [path];
  {
    const K = (x, z) => clamp(Math.floor(z + H), 0, G - 1) * G + clamp(Math.floor(x + H), 0, G - 1);
    for (let j = 1; j < G - 1; j++)
      for (let i = 1; i < G - 1; i++) {
        const x = px(i),
          z = px(j),
          s = Math.hypot(now(x + 1, z) - now(x - 1, z), now(x, z + 1) - now(x, z - 1)) / 2;
        cost[j * G + i] =
          1 +
          s * s * 45 +
          (noise2(x * 0.13 + 5, z * 0.13) + 0.5) * 1.3 +
          (sd(x, z) < 0.5 ? 5 : 0) +
          (inl(x, z) < 9 ? 6 : 0);
      }
    // the cheapest way from any of these cells to the goal
    const route = (from, goal) => {
      const dist = new Float32Array(n).fill(1e9),
        prev = new Int32Array(n).fill(-1),
        hq = [];
      const push = (d, k) => {
          let c = hq.push([d, k]) - 1;
          while (c) {
            const p = (c - 1) >> 1;
            if (hq[p][0] <= hq[c][0]) break;
            [hq[p], hq[c]] = [hq[c], hq[p]];
            c = p;
          }
        },
        pop = () => {
          const o = hq[0],
            e = hq.pop();
          if (hq.length) {
            hq[0] = e;
            let c = 0;
            for (;;) {
              let q = c * 2 + 1;
              if (q >= hq.length) break;
              if (q + 1 < hq.length && hq[q + 1][0] < hq[q][0]) q++;
              if (hq[q][0] >= hq[c][0]) break;
              [hq[q], hq[c]] = [hq[c], hq[q]];
              c = q;
            }
          }
          return o;
        };
      for (const k of from) {
        dist[k] = 0;
        push(0, k);
      }
      while (hq.length) {
        const [m, k] = pop();
        if (m > dist[k]) continue;
        if (k === goal) break;
        for (let b = -1; b < 2; b++)
          for (let a = -1; a < 2; a++) {
            if (!a && !b) continue;
            const q = k + b * G + a;
            if (!cost[q]) continue;
            const e = Math.fround(m + (cost[k] + cost[q]) * 0.5 * (a && b ? 1.414 : 1));
            if (e < dist[q]) {
              dist[q] = e;
              prev[q] = k;
              push(e, q);
            }
          }
      }
      const L = [];
      for (let k = goal; k >= 0; k = prev[k]) L.push([px(k % G), px((k / G) | 0)]);
      return L.reverse();
    };
    const ease = (L) => even(soft(soft(L.filter((p, i) => i % 3 === 0 || i === L.length - 1))), 0.5);
    {
      const L = route([K(0, 1)], K(circle.x, circle.z));
      L[0] = [0, 1];
      L[L.length - 1] = [circle.x, circle.z];
      path.push(...ease(L));
    }
    // from there others branch off to the places to rest, each leaving the ways that are already there where it is easiest
    const trodden = new Set(path.filter((p) => Math.hypot(p[0], p[1]) > 9).map((p) => K(p[0], p[1])));
    for (const s of [...rests].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))) {
      const L = route(trodden, K(s.x, s.z));
      if (L.length < 6) continue;
      L[L.length - 1] = [s.x, s.z];
      const E = ease(L);
      paths.push(E);
      for (const p of E) trodden.add(K(p[0], p[1]));
    }
  }
  const PD = new Float32Array(M * M).fill(99);
  for (const p of paths.flat())
    if (Math.hypot(p[0] - circle.x, p[1] - circle.z) > 1)
      each(p[0], p[1], 7, (k, d) => {
        if (d < PD[k]) PD[k] = d;
      });

  // ---- tide pools: basins in the hard rock, between the waves ----
  const pools = [];
  for (let i = 0; i < 8000 && pools.length < 30; i++) {
    const x = (r() - 0.5) * 390,
      U = 1.3 + r() * 3.0,
      z = shoreZ(x) + U,
      R = 0.42 + r() * r() * 0.75;
    if (
      r() > hard(x) * 0.8 ||
      Math.hypot(x - cave.x, z - cave.z) < 5 ||
      pools.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + R + 0.7)
    )
      continue;
    const y = raw(x, z) - 0.015,
      dp = 0.14 + R * 0.2;
    pools.push({ x, z, r: R, y, d: dp, seed: r() });
    each(x, z, R + 1.2, (k, d, X, Z) => {
      const e = d / R + noise2(X * 1.7 + x, Z * 1.7) * 0.22,
        v =
          e < 1 ? y - dp * (1 - e * e * e) : Math.max(raw(X, Z) + D[k], y + 0.055 * (1 - sstep(R + 0.25, R + 1.1, d)));
      D[k] = v - raw(X, Z);
    });
  }

  // smooth between the squares: a quadratic B-spline, so slopes have no creases
  const bs = (A, x, z) => {
    const X = clamp((x + H) * 2 - 0.5, 1, M - 2.001),
      Z = clamp((z + H) * 2 - 0.5, 1, M - 2.001),
      i = Math.round(X),
      j = Math.round(Z),
      f = X - i,
      g = Z - j,
      a0 = 0.5 * (0.5 - f) ** 2,
      a1 = 0.75 - f * f,
      a2 = 0.5 * (0.5 + f) ** 2,
      b0 = 0.5 * (0.5 - g) ** 2,
      b1 = 0.75 - g * g,
      b2 = 0.5 * (0.5 + g) ** 2,
      k = j * M + i;
    return (
      b0 * (a0 * A[k - M - 1] + a1 * A[k - M] + a2 * A[k - M + 1]) +
      b1 * (a0 * A[k - 1] + a1 * A[k] + a2 * A[k + 1]) +
      b2 * (a0 * A[k + M - 1] + a1 * A[k + M] + a2 * A[k + M + 1])
    );
  };
  const near = (A, x, z) => A[clamp(Math.floor((z + H) * 2), 0, M - 1) * M + clamp(Math.floor((x + H) * 2), 0, M - 1)];
  return {
    D: (x, z) => bs(D, x, z),
    bank: (x, z) => near(SD, x, z),
    level: (x, z) => near(SY, x, z),
    onPath: (x, z) => near(PD, x, z),
    drain: (x, z) => at(acc, x, z),
    hard,
    stream,
    streams,
    cave,
    circle,
    rests,
    path,
    paths,
    pools,
  };
}
