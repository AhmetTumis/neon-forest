// node perf.mjs        the last visits, how smooth they were, and where it was slow
// node perf.mjs all    every visit
// node perf.mjs bench  the versions measured with ?bench=1, one under the other (bench all: also older runs of the same version)
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = join(dirname(fileURLToPath(import.meta.url)), 'logs');
if (process.argv[2] === 'bench') {
  let runs = [];
  try {
    runs = readFileSync(join(dir, 'bench.jsonl'), 'utf8')
      .split('\n')
      .flatMap((l) => {
        try {
          return l ? [JSON.parse(l)] : [];
        } catch {
          return [];
        }
      })
      .filter((r) => !r.brief);
  } catch {}
  if (!runs.length) {
    console.log('Nothing measured yet. Run node serve.mjs and open http://localhost:8080/?bench=1');
    process.exit();
  }
  // only runs with the same chip, browser and picture size can be compared; and of each version the newest run counts
  const same = (r) => [r.gpu, r.browser, r.width, r.height].join('|'),
    now = runs.at(-1);
  runs = runs.filter((r) => same(r) === same(now));
  if (process.argv[3] !== 'all')
    runs = runs.filter((r, i) => !runs.slice(i + 1).some((o) => o.code === r.code && o.flags === r.flags));
  const mean = (r, f) => r.views.reduce((s, v) => s + f(v), 0) / r.views.length,
    ms = (r) => mean(r, (v) => v.ms),
    noise = (r) => mean(r, (v) => v.noise),
    name = (r) =>
      r.commit ? `${r.commit}${r.edited ? '+' + r.code : ''} ${r.subject}`.slice(0, 40) : 'code ' + r.code,
    // a difference smaller than the runs' own unrest, or than 2 %, is no difference
    than = (r, o) => {
      if (!o || o === r) return '';
      const d = ms(r) - ms(o);
      if (Math.abs(d) < Math.max(noise(r) + noise(o), ms(o) * 0.02)) return 'same';
      return `${d > 0 ? '+' : ''}${((100 * d) / ms(o)).toFixed(0)} %`;
    };
  console.log(`${now.gpu}, ${now.browser}, ${now.width} x ${now.height}`);
  console.log('ms for one frame, without waiting for the screen: less is better');
  console.table(
    runs.map((r, i) => ({
      version: name(r),
      flags: r.flags,
      average: +ms(r).toFixed(2),
      '+-': +noise(r).toFixed(2),
      'to last': than(r, runs[i - 1]),
      'to first': than(r, runs[0]),
      ...Object.fromEntries(r.views.map((v) => [v.name, v.ms])),
      'code ms': +mean(r, (v) => v.cpu).toFixed(2),
      'gpu MB': r.memory.tex + r.memory.geo + r.memory.buffers,
      'load s': r.load,
    })),
  );
  console.log('What each kind of thing costs, in ms (average of all places):');
  console.table(
    runs.slice(-6).map((r) => ({
      version: name(r),
      flags: r.flags,
      ...Object.fromEntries(Object.keys(r.views[0].parts).map((k) => [k, +mean(r, (v) => v.parts[k] || 0).toFixed(2)])),
    })),
  );
  process.exit();
}
let files = [];
try {
  files = readdirSync(dir)
    .filter((f) => /^perf-.*\.jsonl$/.test(f))
    .sort();
} catch {}
// node perf.mjs test   what each part of the picture costs (from ?test=1)
const all = files.flatMap((f) =>
  readFileSync(join(dir, f), 'utf8')
    .split('\n')
    .flatMap((l) => {
      try {
        return l ? [JSON.parse(l)] : [];
      } catch {
        return [];
      }
    }),
);
const rows = all.filter((r) => !r.test),
  tests = all.filter((r) => r.test);
if (process.argv[2] === 'test') {
  if (!tests.length) {
    console.log('No test yet. Open the page with ?test=1 in the headset and enter VR.');
    process.exit();
  }
  const { TRIALS, OLD } = await import('./src/trial.names.mjs'),
    id = Math.max(...tests.map((r) => r.visit)),
    T = tests.filter((r) => r.visit === id),
    at = (t, p) => T.find((r) => r.test === t && r.place === p);
  console.log(
    'Test of ' +
      new Date(id).toLocaleString() +
      '. ms for one frame (72 fps needs 13.9); saves: how much less than the lite surfaces (average of both runs; under about 10 ms is within the noise)',
  );
  console.table(
    [...TRIALS, ...Object.entries(OLD).map(([k, n]) => [+k, n])]
      .filter(([t]) => at(t, 1) || at(t, 2))
      .map(([t, name]) => {
        const o = { what: name };
        for (const [p, n] of [
          [1, 'shore'],
          [2, 'wood'],
        ]) {
          const r = at(t, p),
            b = at(2, p);
          if (r) {
            o[n + ' ms'] = r.ms;
            o[n + ' fps'] = r.fps;
            o[n + ' code'] = r.cpu;
            if (b) o[n + ' saves'] = +((b.ms + (at(13, p) || b).ms) / 2 - r.ms).toFixed(1);
            o[n + ' k tri'] = r.ktri;
          }
        }
        return o;
      }),
  );
  process.exit();
}
if (!rows.length) {
  console.log('Nothing logged yet. Restart serve.mjs, reload the page in the headset, enter VR and walk around.');
  process.exit();
}
const V = new Map();
for (const r of rows) (V.get(r.visit) || V.set(r.visit, []).get(r.visit)).push(r);
const avg = (a, k) => a.reduce((s, r) => s + (r[k] || 0), 0) / a.length,
  top = (a, k) => Math.max(...a.map((r) => r[k] || 0)),
  low = (a, k) => Math.min(...a.map((r) => r[k] ?? Infinity));
const out = [...V.values()].sort((a, b) => a[0].visit - b[0].visit).slice(process.argv[2] === 'all' ? 0 : -8);
console.table(
  out.map((a) => ({
    when: new Date(a[0].visit).toLocaleString(),
    mode: a[0].vr ? 'VR' : 'desktop',
    minutes: +(top(a, 't') / 60).toFixed(1),
    'goal fps': a.at(-1).goal,
    'avg fps': +avg(a, 'fps').toFixed(1),
    'lowest 5 s': low(a, 'fps'),
    'late frames %': +avg(a, 'late').toFixed(1),
    'code ms': +avg(a, 'cpu').toFixed(1),
    sharp: a[0].sharp,
    'lowest detail': low(a, 'detail'),
    'max k tri': top(a, 'ktri'),
    'max calls': top(a, 'calls'),
  })),
);
const last = out.at(-1),
  bad = last
    .filter((r) => r.late > 2 || r.fps < r.goal * 0.95)
    .sort((a, b) => a.fps - b.fps)
    .slice(0, 5);
console.log(bad.length ? 'Slowest moments of the last visit:' : 'Last visit: held its goal all the way.');
if (bad.length)
  console.table(
    bad.map((r) => ({
      second: r.t,
      fps: r.fps,
      'late %': r.late,
      'worst ms': r.worst,
      'code ms': r.cpu,
      detail: r.detail,
      'k tri': r.ktri,
      calls: r.calls,
      x: r.x,
      z: r.z,
    })),
  );
