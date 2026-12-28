// ?test=1 : finds out what each part of the picture costs on the headset. Stand still and look ahead; it takes about two minutes.
// Everything is drawn as usual, then with one thing changed, in two places. The numbers go into logs/ like the others (node perf.mjs test).
import { dress } from './glsl.js';
import { TRIALS } from './trial.names.mjs';
const L = { LITE: '' };
const HOLD = 4600,
  SETTLE = 1300;
export class Trial {
  // w: what the test may touch
  constructor(w) {
    this.w = w;
    this.i = -1;
    this.done = false;
    this.rows = [];
  }
  // both sets of programs are made before you put the headset on, so making them is not measured
  async warm(say) {
    const D = [...new Map(TRIALS.map((t) => [JSON.stringify(t[2]), t[2]])).values(), L];
    for (let i = 0; i < D.length; i++) {
      say(`Preparing the test: ${i + 1} of ${D.length}`);
      dress(D[i]);
      for (const o of this.w.fields) for (const m of o.meshes) m.visible = true;
      await this.w.renderer.compileAsync(this.w.scene, this.w.camera);
    }
  }
  begin() {
    this.i = -1;
    this.t = performance.now() + 4000;
    this.n = TRIALS.length * this.w.places.length;
    this.w.tell('Stand still, look ahead', 'The test starts now');
  }
  setup() {
    const k = this.i % TRIALS.length,
      [, , d, off] = TRIALS[k];
    this.w.place((this.i / TRIALS.length) | 0);
    dress(d);
    this.w.hide(off);
    this.ms = [];
    this.cpu = 0;
    this.t0 = performance.now();
    const left = Math.ceil(((this.n - this.i) * HOLD) / 60000);
    this.w.tell('Stand still, look ahead', left > 1 ? `about ${left} minutes left` : 'less than a minute left');
  }
  frame(raw, cpu, look) {
    if (this.done) return;
    const now = performance.now();
    if (this.i < 0) {
      if (now > this.t) {
        this.i = 0;
        this.setup();
      }
      return;
    }
    const at = now - this.t0;
    if (at > SETTLE && raw < 1000) {
      this.ms.push(raw);
      this.cpu += cpu;
    }
    if (at < HOLD) return;
    const f = this.ms.sort((a, b) => a - b),
      n = f.length,
      mid = f[n >> 1] || 0,
      avg = f.reduce((a, b) => a + b, 0) / Math.max(1, n);
    if (n < 12) return this.setup(); // headset off or menu open: do this one again
    this.rows.push({
      visit: this.id,
      t: 0,
      vr: 1,
      sharp: this.sharp,
      cpu: +(this.cpu / n).toFixed(1),
      test: TRIALS[this.i % TRIALS.length][0],
      place: ((this.i / TRIALS.length) | 0) + 1,
      frames: n,
      fps: +(1000 / avg).toFixed(1),
      ms: +mid.toFixed(2),
      p95: +f[Math.floor(n * 0.95)].toFixed(1),
      worst: +f[n - 1].toFixed(1),
      ...look(),
    });
    this.send(this.rows.slice(-1));
    if (++this.i < this.n) return this.setup();
    this.done = true;
    dress(L);
    this.w.hide(null);
    this.w.tell('Done, thank you', 'You can take the headset off');
  }
  start(id, sharp) {
    this.id = id;
    this.sharp = sharp;
    this.begin();
  }
  send(r) {
    fetch('/perf', {
      method: 'POST',
      keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(r),
    }).catch(() => {});
  }
}
